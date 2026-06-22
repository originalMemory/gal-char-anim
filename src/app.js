import { loadCharacterFromDirectory } from "./loader.js";
import { CharacterRenderer } from "./renderer.js";
import { sampleTimelineVariables } from "./motion.js";

const folderInput = document.querySelector("#folderInput");
const loadButton = document.querySelector("#loadButton");
const playButton = document.querySelector("#playButton");
const pauseButton = document.querySelector("#pauseButton");
const timeSlider = document.querySelector("#timeSlider");
const motionList = document.querySelector("#motionList");
const expressionList = document.querySelector("#expressionList");
const status = document.querySelector("#status");
const canvas = document.querySelector("#viewer");

const renderer = new CharacterRenderer(canvas);

let character = null;
let activeTimeline = null;
let animationId = 0;
let lastTick = 0;

const state = {
  chara: "",
  renderMotion: "",
  timelineTime: 0,
  layerTime: null,
  variables: {},
  playing: false,
  speed: 1,
  warnings: [],
  expressionMotions: [],
  expressionVariables: new Map(),
};

loadButton.addEventListener("click", loadSelectedDirectory);
playButton.addEventListener("click", play);
pauseButton.addEventListener("click", pause);
timeSlider.addEventListener("input", () => {
  state.timelineTime = Number(timeSlider.value);
  syncTimelineState();
  render();
});

async function loadSelectedDirectory() {
  pause();
  state.warnings = [];
  setStatus("正在加载目录...");

  try {
    character = await loadCharacterFromDirectory(folderInput.files);
    state.chara = character.baseChara;
    state.renderMotion = character.baseMotion;
    state.timelineTime = 0;
    state.layerTime = null;
    state.variables = {};
    state.expressionMotions = [];
    state.expressionVariables.clear();
    activeTimeline = character.motions[0] ?? null;

    buildMotionList();
    buildExpressionList();
    configureTimeline(activeTimeline);
    syncTimelineState();
    playButton.disabled = false;
    pauseButton.disabled = false;
    timeSlider.disabled = false;
    renderer.resetView();
    render();
  } catch (error) {
    renderer.clear();
    setStatus(`加载失败：${error.message}`);
  }
}

function buildMotionList() {
  motionList.innerHTML = "";
  motionList.classList.remove("empty");

  if (!character || (character.motions.length === 0 && character.objectMotions.length === 0)) {
    motionList.textContent = "没有可用 motion。";
    motionList.classList.add("empty");
    return;
  }

  appendGroupTitle(motionList, "Timeline");
  for (const motion of character.motions) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${motion.diff ? "Diff" : "Main"} · ${motion.label}`;
    button.title = motion.label;
    button.addEventListener("click", () => {
      activeTimeline = motion;
      configureTimeline(motion);
      state.timelineTime = 0;
      syncTimelineState();
      render();
      updateActiveButtons();
    });
    motionList.append(button);
  }

  appendGroupTitle(motionList, "Object Motion");
  for (const motion of character.objectMotions) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${motion.chara} / ${motion.label}`;
    button.title = `${motion.chara}/${motion.label}`;
    button.addEventListener("click", () => {
      state.chara = motion.chara;
      state.renderMotion = motion.label;
      state.timelineTime = 0;
      state.layerTime = null;
      configureMotionRange(motion);
      renderer.resetView();
      render();
      updateActiveButtons();
    });
    motionList.append(button);
  }

  updateActiveButtons();
}

function buildExpressionList() {
  expressionList.innerHTML = "";
  expressionList.classList.remove("empty");

  if (!character || character.expressions.length === 0) {
    expressionList.textContent = "没有识别到表情候选。";
    expressionList.classList.add("empty");
    return;
  }

  for (const expression of character.expressions) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = expression.type === "motion"
      ? `Motion · ${expression.label}`
      : `Var · ${expression.label}`;
    button.title = expression.label;
    button.addEventListener("click", () => toggleExpression(expression, button));
    expressionList.append(button);
  }
}

function toggleExpression(expression, button) {
  if (expression.type === "motion") {
    const index = state.expressionMotions.findIndex((item) => item.chara === expression.chara && item.label === expression.label);
    if (index >= 0) {
      state.expressionMotions.splice(index, 1);
      button.classList.remove("active");
    } else {
      state.expressionMotions.push(expression);
      button.classList.add("active");
    }
  } else {
    const enabled = !state.expressionVariables.get(expression.label);
    state.expressionVariables.set(expression.label, enabled ? 1 : 0);
    button.classList.toggle("active", enabled);
    state.warnings.push(`变量 ${expression.label} 已记录为 ${enabled ? 1 : 0}，一期尚未完整映射到 layer 参数。`);
  }
  render();
}

function configureTimeline(timeline) {
  if (!timeline) {
    timeSlider.max = "1";
    timeSlider.value = "0";
    return;
  }
  const end = timeline.loopEnd > 0
    ? timeline.loopEnd
    : timeline.lastTime > 0
      ? timeline.lastTime
      : maxVariableFrameTime(timeline);
  timeSlider.min = String(Math.max(0, timeline.loopBegin));
  timeSlider.max = String(Math.max(end, 1));
  timeSlider.step = "0.1";
  timeSlider.value = String(state.timelineTime);
}

function syncTimelineState() {
  state.variables = sampleTimelineVariables(activeTimeline, state.timelineTime);
}

function configureMotionRange(motion) {
  const motionValue = character?.data.object?.[motion.chara]?.motion?.[motion.label];
  const end = Number(motionValue?.lastTime ?? motionValue?.loopTime ?? 1);
  timeSlider.min = "0";
  timeSlider.max = String(Math.max(end, 1));
  timeSlider.step = "0.1";
  timeSlider.value = "0";
}

function play() {
  if (!character || state.playing) {
    return;
  }
  state.playing = true;
  lastTick = performance.now();
  animationId = requestAnimationFrame(tick);
}

function pause() {
  state.playing = false;
  if (animationId) {
    cancelAnimationFrame(animationId);
    animationId = 0;
  }
}

function tick(now) {
  if (!state.playing) {
    return;
  }

  const deltaSeconds = (now - lastTick) / 1000;
  lastTick = now;
  state.timelineTime += deltaSeconds * 60 * state.speed;
  applyLoop();
  syncTimelineState();
  render();
  animationId = requestAnimationFrame(tick);
}

function applyLoop() {
  const min = Number(timeSlider.min);
  const max = Number(timeSlider.max);
  if (state.timelineTime > max) {
    state.timelineTime = Number.isFinite(min) ? min : 0;
  }
}

function render() {
  if (!character) {
    return;
  }

  syncTimelineState();
  state.warnings = [...character.warnings];
  const result = renderer.render(character, state);
  timeSlider.value = String(clamp(state.timelineTime, Number(timeSlider.min), Number(timeSlider.max)));
  updateStatus(result);
}

function updateStatus(result) {
  const lines = [
    `角色：${state.chara || "-"}`,
    `渲染 motion：${state.renderMotion || "-"}`,
    `Timeline：${activeTimeline?.label ?? "-"}`,
    `Timeline 时间：${state.timelineTime.toFixed(2)}`,
    `Layer 时间：${(state.layerTime ?? "auto").toString()}`,
    `body_UD：${formatVariable("body_UD")}`,
    `body_LR：${formatVariable("body_LR")}`,
    `Atlas：${character?.atlasEntries.size ?? 0}`,
    `Drawable：${result.drawables.length}`,
  ];

  if (result.bounds) {
    lines.push(`Bounds：${Math.round(result.bounds.width)} x ${Math.round(result.bounds.height)}`);
  }

  if (state.expressionMotions.length > 0) {
    lines.push(`表情 motion：${state.expressionMotions.map((item) => item.label).join(", ")}`);
  }

  if (state.warnings.length > 0) {
    lines.push("");
    lines.push("Warnings:");
    lines.push(...state.warnings.slice(-12));
  }

  setStatus(lines.join("\n"));
}

function setStatus(text) {
  status.textContent = text;
}

function updateActiveButtons() {
  for (const button of motionList.querySelectorAll("button")) {
    button.classList.toggle("active", button.title === state.renderMotion || button.title === activeTimeline?.label);
  }
}

function formatVariable(label) {
  const value = state.variables[label];
  return value == null ? "-" : value.toFixed(2);
}

function appendGroupTitle(parent, text) {
  const title = document.createElement("p");
  title.className = "hint";
  title.textContent = text;
  parent.append(title);
}

function maxVariableFrameTime(timeline) {
  let max = 1;
  for (const variable of timeline.variableList ?? []) {
    for (const frame of variable.frameList ?? []) {
      max = Math.max(max, Number(frame.time ?? 0));
    }
  }
  return max;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
