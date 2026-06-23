import { loadCharacterFromDirectory } from "./loader.js";
import { CharacterRenderer } from "./renderer.js";
import { buildExpressionVariableMap } from "./expression.js";
import { mapVariableToLayerTime, mergeRuntimeVariables } from "./motion.js";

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
  playTarget: "timeline",
  variables: {},
  playing: false,
  speed: 1,
  warnings: [],
  activeExpressions: [],
  expressionMotions: [],
};

loadButton.addEventListener("click", loadSelectedDirectory);
playButton.addEventListener("click", play);
pauseButton.addEventListener("click", pause);
timeSlider.addEventListener("input", () => {
  if (state.playTarget === "object") {
    state.layerTime = Number(timeSlider.value);
  } else {
    state.timelineTime = Number(timeSlider.value);
  }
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
    state.playTarget = "timeline";
    state.variables = {};
    state.activeExpressions = [];
    state.expressionMotions = [];
    activeTimeline = character.motions.find((motion) => !motion.diff) ?? character.motions[0] ?? null;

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
    button.dataset.kind = motion.diff ? "diff-timeline" : "main-timeline";
    button.addEventListener("click", () => {
      activeTimeline = motion;
      state.playTarget = "timeline";
      state.layerTime = null;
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
    button.dataset.kind = "object-motion";
    button.addEventListener("click", () => {
      state.chara = motion.chara;
      state.renderMotion = motion.label;
      state.playTarget = "object";
      state.timelineTime = 0;
      state.layerTime = 0;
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
    button.textContent = formatExpressionLabel(expression);
    button.title = expression.label;
    button.addEventListener("click", () => toggleExpression(expression, button));
    expressionList.append(button);
  }
}

function toggleExpression(expression, button) {
  const key = expressionKey(expression);
  const index = state.activeExpressions.findIndex((item) => expressionKey(item) === key);

  if (expression.type === "motion") {
    const motionIndex = state.expressionMotions.findIndex((item) => item.chara === expression.chara && item.label === expression.label);
    if (motionIndex >= 0) {
      state.expressionMotions.splice(motionIndex, 1);
      button.classList.remove("active");
    } else {
      state.expressionMotions.push(expression);
      button.classList.add("active");
    }
    render();
    return;
  }

  if (index >= 0) {
    state.activeExpressions.splice(index, 1);
    button.classList.remove("active");
  } else {
    state.activeExpressions.push({ ...expression, value: 1 });
    button.classList.add("active");
  }
  syncTimelineState();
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
  state.variables = mergeRuntimeVariables({
    timeline: activeTimeline,
    timelineTime: state.timelineTime,
    expressionVariables: buildExpressionVariableMap(state.activeExpressions),
  });
}

function configureMotionRange(motion) {
  const motionValue = character?.data.object?.[motion.chara]?.motion?.[motion.label];
  const end = Number(motionValue?.lastTime ?? motionValue?.loopTime ?? 1);
  timeSlider.min = "0";
  timeSlider.max = String(Math.max(end, 1));
  timeSlider.step = "0.1";
  timeSlider.value = String(state.layerTime ?? 0);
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
  const deltaFrames = deltaSeconds * 60 * state.speed;

  if (state.playTarget === "object") {
    state.layerTime = (state.layerTime ?? 0) + deltaFrames;
    applyObjectLoop();
  } else {
    state.timelineTime += deltaFrames;
    applyTimelineLoop();
  }

  syncTimelineState();
  render();
  animationId = requestAnimationFrame(tick);
}

function applyTimelineLoop() {
  const min = Number(timeSlider.min);
  const max = Number(timeSlider.max);
  if (state.timelineTime > max) {
    state.timelineTime = Number.isFinite(min) ? min : 0;
  }
}

function applyObjectLoop() {
  const min = Number(timeSlider.min);
  const max = Number(timeSlider.max);
  if ((state.layerTime ?? 0) > max) {
    state.layerTime = Number.isFinite(min) ? min : 0;
  }
}

function render() {
  if (!character) {
    return;
  }

  syncTimelineState();
  state.warnings = [...character.warnings];
  const result = renderer.render(character, state);
  const sliderValue = state.playTarget === "object"
    ? clamp(state.layerTime ?? 0, Number(timeSlider.min), Number(timeSlider.max))
    : clamp(state.timelineTime, Number(timeSlider.min), Number(timeSlider.max));
  timeSlider.value = String(sliderValue);
  updateStatus(result);
}

function updateStatus(result) {
  const bodyUdLayerTime = describeBodyUdLayerTime();
  const timelineVariables = describeTimelineVariables();
  const lines = [
    `角色：${state.chara || "-"}`,
    `渲染 motion：${state.renderMotion || "-"}`,
    `播放目标：${state.playTarget === "object" ? "Object Motion" : "Timeline"}`,
    `Timeline：${activeTimeline?.label ?? "-"}`,
    `Timeline 变量：${timelineVariables}`,
    `Timeline 时间：${state.timelineTime.toFixed(2)}`,
    `Layer 时间：${formatLayerTime()}`,
    `body_UD：${formatVariable("body_UD")}`,
    `body_UD layer 时间：${bodyUdLayerTime}`,
    `body_LR：${formatVariable("body_LR")}`,
    `head_UD：${formatVariable("head_UD")}`,
    `hair_UD：${formatVariable("hair_UD")}`,
    `Atlas：${character?.atlasEntries.size ?? 0}`,
    `Drawable：${result.drawables.length}`,
    `Deform 子层：${result.deformDrawables ?? 0}`,
  ];

  if (result.bounds) {
    lines.push(`Bounds：${Math.round(result.bounds.width)} x ${Math.round(result.bounds.height)}`);
  }

  if (state.activeExpressions.length > 0) {
    lines.push(`表情 timeline：${state.activeExpressions.map((item) => item.label).join(", ")}`);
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

function describeTimelineVariables() {
  const labels = (activeTimeline?.variableList ?? [])
    .map((variable) => variable.label)
    .filter(Boolean);
  return labels.length > 0 ? labels.join(", ") : "-";
}

function describeBodyUdLayerTime() {
  const chara = state.chara || character?.baseChara;
  const parameter = findParameterById(character, chara, "body_UD");
  if (!parameter || state.variables.body_UD == null) {
    return "-";
  }
  const mapped = mapVariableToLayerTime(parameter, state.variables.body_UD);
  return mapped == null ? "-" : mapped.toFixed(2);
}

function findParameterById(character, chara, id) {
  for (const motionValue of Object.values(character?.data.object?.[chara]?.motion ?? {})) {
    const parameter = motionValue?.parameter?.find((entry) => String(entry?.id ?? "") === id);
    if (parameter) {
      return parameter;
    }
  }
  return null;
}

function formatLayerTime() {
  if (state.playTarget === "object") {
    return (state.layerTime ?? 0).toFixed(2);
  }
  return state.layerTime == null ? "auto" : state.layerTime.toFixed(2);
}

function setStatus(text) {
  status.textContent = text;
}

function updateActiveButtons() {
  for (const button of motionList.querySelectorAll("button")) {
    const kind = button.dataset.kind;
    const active = kind === "object-motion"
      ? button.title === `${state.chara}/${state.renderMotion}` && state.playTarget === "object"
      : button.title === activeTimeline?.label && state.playTarget === "timeline";
    button.classList.toggle("active", active);
  }
}

function formatVariable(label) {
  const value = state.variables[label];
  return value == null ? "-" : value.toFixed(2);
}

function formatExpressionLabel(expression) {
  if (expression.type === "timeline") {
    return `Diff · ${expression.label}`;
  }
  if (expression.type === "motion") {
    return `Motion · ${expression.label}`;
  }
  return `Var · ${expression.label}`;
}

function expressionKey(expression) {
  return `${expression.type}:${expression.chara ?? ""}:${expression.label}`;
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
