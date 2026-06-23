'use strict';

var DEFAULT_TIMELINE = '待機';
var EXPRESSION_MS = 300;
var EXPRESSION_EASING = -1;
var FACE_VAR_PATTERN = /^face_|^arm_type$/;
var FADE_VAR_PATTERN = /^fade_/;

// stchit01vll 样本 metadata 中的追加パーツ说明（其它模型可忽略未使用的 slot）
var FADE_PART_HINTS = {
  fade_w: 'ぷくー頬膨らまし（鼓脸）',
  fade_x: '焦り・大照れ',
  fade_y: '頬5',
  fade_v: '白目キョトン・鼻隠し',
  fade_z: '顔影'
};

var player = null;
var controlsBound = false;
var debugTimer = null;
var dragBound = false;
var dragState = { active: false, lastX: 0, lastY: 0, skipFrame: false };
var expressionPresets = [];
var activePresetName = null;
var faceTrackingEnabled = true;
var faceTrackingBound = false;
var TRACK_MODULE = 'eyetrack';
var TRACK = {
  eyeMs: 500,
  headMs: 1000,
  bodyMs: 2000,
  headThreshold: 60,
  bodyThreshold: 120,
  easing: -1
};

function setStatus(text, isError) {
  var el = document.getElementById('status');
  el.textContent = text;
  el.className = isError ? 'error' : '';
}

function setFileName(text) {
  document.getElementById('fileName').textContent = text || '';
}

function setDebug(obj) {
  document.getElementById('debug').textContent = JSON.stringify(obj, null, 2);
}

function formatError(err) {
  if (err == null) return '未知错误';
  if (typeof err === 'number') return 'WASM 运行时异常（代码 ' + err + '）';
  if (typeof err === 'string') return err;
  if (err.message) return err.message;
  try {
    return JSON.stringify(err);
  } catch (e) {
    return String(err);
  }
}

function inspectPsbHeader(buffer) {
  if (!buffer || buffer.length < 8) {
    return { ok: false, reason: '文件过短，不是有效的 PSB' };
  }
  var magic = String.fromCharCode(buffer[0], buffer[1], buffer[2]);
  if (magic !== 'PSB') {
    return { ok: false, reason: '不是 PSB 文件（文件头：' + magic + '）' };
  }
  var version = buffer[4] | (buffer[5] << 8);
  return {
    ok: true,
    magic: magic,
    version: version,
    webSdkLikely: version <= 3
  };
}

function buildIncompatibleMessage(info) {
  return [
    '该文件为 PSB v' + info.version + '（FreeMote 反编译样本通常为 win 平台）。',
    'FreeMote Viewer 使用新版原生 EmotePlayer，支持 v2–v4；',
    '2018 E-mote WebGL SDK 的样本均为 PSB v3 + ems 平台，二者不兼容。',
    '',
    '请用 FreeMote 转成 WebGL 格式后再加载：',
    '  PsBuild port -p ems stchit01vll.decompressed.psb',
    '',
    '或在 PsBuild 从 JSON 重编译时指定 ems 平台。'
  ].join('\n');
}

function fillTimelineSelect(labels, selected) {
  var select = document.getElementById('timelineSelect');
  select.innerHTML = '';
  labels.forEach(function (label) {
    var opt = document.createElement('option');
    opt.value = label;
    opt.textContent = label;
    if (label === selected) opt.selected = true;
    select.appendChild(opt);
  });
  select.disabled = labels.length === 0;
}

function bindControlsOnce() {
  if (controlsBound) return;
  controlsBound = true;

  var select = document.getElementById('timelineSelect');
  var playBtn = document.getElementById('playBtn');
  var pauseBtn = document.getElementById('pauseBtn');
  var scaleRange = document.getElementById('scaleRange');
  var scaleVal = document.getElementById('scaleVal');
  var fileInput = document.getElementById('fileInput');

  select.addEventListener('change', function () {
    if (!player) return;
    player.mainTimelineLabel = select.value;
    updateDebug();
  });

  playBtn.addEventListener('click', function () {
    if (!player) return;
    player.playTimeline(select.value || DEFAULT_TIMELINE);
    updateDebug();
  });

  pauseBtn.addEventListener('click', function () {
    if (!player) return;
    player.stopTimeline();
    updateDebug();
  });

  scaleRange.addEventListener('input', function () {
    var v = parseFloat(scaleRange.value);
    scaleVal.textContent = String(v);
    if (player) player.scale = v;
  });

  fileInput.addEventListener('change', function () {
    if (!fileInput.files || fileInput.files.length === 0) return;
    loadFromFiles(fileInput.files);
  });

  playBtn.disabled = false;
  pauseBtn.disabled = false;
}

function bindCanvasDragOnce(canvas) {
  if (dragBound) return;
  dragBound = true;

  var resetPosBtn = document.getElementById('resetPosBtn');

  function endDrag() {
    if (!dragState.active) return;
    dragState.active = false;
    dragState.skipFrame = false;
    canvas.classList.remove('dragging');
  }

  function applyDrag(clientX, clientY) {
    if (!player || !player.initialized) return;
    if (dragState.skipFrame) {
      dragState.lastX = clientX;
      dragState.lastY = clientY;
      dragState.skipFrame = false;
      return;
    }
    var dx = clientX - dragState.lastX;
    var dy = clientY - dragState.lastY;
    if (dx === 0 && dy === 0) return;
    dragState.lastX = clientX;
    dragState.lastY = clientY;
    var c = player.coord;
    player.setCoord(c[0] + dx, c[1] + dy, 0, 0);
    updateDebug();
  }

  canvas.addEventListener('mousedown', function (e) {
    if (e.button !== 0 && e.button !== 1) return;
    if (!player || !player.initialized) return;
    dragState.active = true;
    dragState.skipFrame = true;
    dragState.lastX = e.clientX;
    dragState.lastY = e.clientY;
    canvas.classList.add('dragging');
    e.preventDefault();
  });

  window.addEventListener('mousemove', function (e) {
    if (!dragState.active) return;
    applyDrag(e.clientX, e.clientY);
  });

  window.addEventListener('mouseup', function (e) {
    if (!dragState.active) return;
    if (e.button !== 0 && e.button !== 1) return;
    endDrag();
  });

  canvas.addEventListener('touchstart', function (e) {
    if (!player || !player.initialized || e.touches.length !== 1) return;
    var t = e.touches[0];
    dragState.active = true;
    dragState.skipFrame = true;
    dragState.lastX = t.clientX;
    dragState.lastY = t.clientY;
    canvas.classList.add('dragging');
  }, { passive: false });

  canvas.addEventListener('touchmove', function (e) {
    if (!dragState.active || e.touches.length !== 1) return;
    applyDrag(e.touches[0].clientX, e.touches[0].clientY);
    e.preventDefault();
  }, { passive: false });

  canvas.addEventListener('touchend', function () {
    endDrag();
  });

  canvas.addEventListener('touchcancel', function () {
    endDrag();
  });

  resetPosBtn.addEventListener('click', function () {
    if (!player || !player.initialized) return;
    player.setCoord(0, 0, 0, 0);
    updateDebug();
  });
}

var TRACK_LABELS = [
  'face_eye_LR', 'face_eye_UD',
  'head_slant', 'head_LR', 'head_UD',
  'body_slant', 'body_LR', 'body_UD'
];

function clearFaceTracking(ms) {
  if (!player || !player.initialized) return;
  var duration = ms == null ? TRACK.eyeMs : ms;
  TRACK_LABELS.forEach(function (label) {
    player.setVariableDiff(TRACK_MODULE, label, 0, duration, TRACK.easing);
  });
}

function applyFaceTracking(clientX, clientY) {
  if (!faceTrackingEnabled || !player || !player.initialized || dragState.active) return;

  var eye = player.getMarkerPosition('eye');
  if (!eye) return;

  var dx = clientX - eye.clientX;
  var dy = clientY - eye.clientY;
  var len = Math.sqrt(dx * dx + dy * dy);
  var angle = Math.atan2(dy, dx);
  var c = Math.cos(angle);
  var s = Math.sin(angle);

  player.setVariableDiff(TRACK_MODULE, 'face_eye_LR', len / 3 * c, TRACK.eyeMs, TRACK.easing);
  player.setVariableDiff(TRACK_MODULE, 'face_eye_UD', len / 3 * s, TRACK.eyeMs, TRACK.easing);

  if (len > TRACK.headThreshold) {
    player.setVariableDiff(TRACK_MODULE, 'head_slant', len / 12 * c, TRACK.headMs, TRACK.easing);
    player.setVariableDiff(TRACK_MODULE, 'head_LR', len / 6 * c, TRACK.headMs, TRACK.easing);
    player.setVariableDiff(TRACK_MODULE, 'head_UD', len / 6 * s, TRACK.headMs, TRACK.easing);
  } else {
    player.setVariableDiff(TRACK_MODULE, 'head_slant', 0, TRACK.headMs, TRACK.easing);
    player.setVariableDiff(TRACK_MODULE, 'head_LR', 0, TRACK.headMs, TRACK.easing);
    player.setVariableDiff(TRACK_MODULE, 'head_UD', 0, TRACK.headMs, TRACK.easing);
  }

  if (len > TRACK.bodyThreshold) {
    player.setVariableDiff(TRACK_MODULE, 'body_slant', len / 18 * c, TRACK.bodyMs, TRACK.easing);
    player.setVariableDiff(TRACK_MODULE, 'body_LR', len / 9 * c, TRACK.bodyMs, TRACK.easing);
    player.setVariableDiff(TRACK_MODULE, 'body_UD', len / 9 * s, TRACK.bodyMs, TRACK.easing);
  } else {
    player.setVariableDiff(TRACK_MODULE, 'body_slant', 0, TRACK.bodyMs, TRACK.easing);
    player.setVariableDiff(TRACK_MODULE, 'body_LR', 0, TRACK.bodyMs, TRACK.easing);
    player.setVariableDiff(TRACK_MODULE, 'body_UD', 0, TRACK.bodyMs, TRACK.easing);
  }
}

function bindFaceTrackingOnce(canvas) {
  if (faceTrackingBound) return;
  faceTrackingBound = true;

  var toggle = document.getElementById('faceTrackingToggle');
  toggle.checked = faceTrackingEnabled;
  toggle.addEventListener('change', function () {
    faceTrackingEnabled = toggle.checked;
    if (!faceTrackingEnabled) clearFaceTracking();
  });

  canvas.addEventListener('mousemove', function (e) {
    applyFaceTracking(e.clientX, e.clientY);
  });

  canvas.addEventListener('mouseleave', function () {
    if (faceTrackingEnabled) clearFaceTracking();
  });
}

function setModelControlsEnabled(enabled) {
  document.getElementById('resetPosBtn').disabled = !enabled;
  document.getElementById('resetExpressionBtn').disabled = !enabled;
}

function isFaceVariable(label) {
  return FACE_VAR_PATTERN.test(label);
}

function isFadeVariable(label) {
  return FADE_VAR_PATTERN.test(label);
}

function getFadeHint(label) {
  return FADE_PART_HINTS[label] || '';
}

function findFrameByPresetName(frameList, presetName) {
  if (!frameList || !frameList.length) return null;
  var alias = {
    '通常': [/通常/, /^normal$/i],
    '怒': [/怒/],
    '笑': [/笑/],
    'びっくり': [/びっくり/, /驚/, /驚き/]
  };
  var patterns = alias[presetName] || [new RegExp(presetName)];
  for (var i = 0; i < patterns.length; i++) {
    var frame = frameList.find(function (f) { return patterns[i].test(f.label); });
    if (frame) return frame;
  }
  return null;
}

function collectExpressionPresets(variableList) {
  var presetNames = ['通常', '怒', '笑', 'びっくり'];
  var faceVars = variableList.filter(function (v) { return isFaceVariable(v.label); });
  var presets = [];

  presetNames.forEach(function (name) {
    var values = {};
    var matched = 0;
    faceVars.forEach(function (variable) {
      var frame = findFrameByPresetName(variable.frameList, name);
      if (frame) {
        values[variable.label] = frame.value;
        matched++;
      }
    });
    if (matched > 0) {
      presets.push({ name: name, values: values });
    }
  });
  return presets;
}

function applyVariableMap(values, ms, easing) {
  if (!player || !player.initialized) return;
  Object.keys(values).forEach(function (label) {
    player.setVariable(label, values[label], ms, easing);
  });
  updateDebug();
}

function getDefaultFaceValues(variableList) {
  var values = {};
  variableList.filter(function (v) { return isFaceVariable(v.label); }).forEach(function (variable) {
    var usual = findFrameByPresetName(variable.frameList, '通常');
    if (usual) {
      values[variable.label] = usual.value;
      return;
    }
    if (variable.frameList.length > 0) {
      values[variable.label] = variable.frameList[0].value;
    }
  });
  return values;
}

function getDefaultFadeValues(variableList) {
  var values = {};
  variableList.filter(function (v) { return isFadeVariable(v.label); }).forEach(function (variable) {
    var hidden = variable.frameList.find(function (f) { return /非表示/.test(f.label); });
    if (hidden) {
      values[variable.label] = hidden.value;
      return;
    }
    if (variable.frameList.length > 0) {
      values[variable.label] = variable.frameList[variable.frameList.length - 1].value;
    }
  });
  return values;
}

function highlightPresetButton(name) {
  activePresetName = name;
  var container = document.getElementById('expressionPresets');
  Array.prototype.forEach.call(container.querySelectorAll('button'), function (btn) {
    btn.classList.toggle('active', btn.dataset.preset === name);
  });
}

function renderFaceVariableFrames(variable) {
  var frameContainer = document.getElementById('faceVarFrames');
  frameContainer.innerHTML = '';
  if (!variable || !variable.frameList.length) return;

  variable.frameList.forEach(function (frame) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = frame.label || String(frame.value);
    btn.title = variable.label + ' = ' + frame.value;
    btn.addEventListener('click', function () {
      player.setVariable(variable.label, frame.value, EXPRESSION_MS, EXPRESSION_EASING);
      highlightPresetButton('');
      updateDebug();
    });
    frameContainer.appendChild(btn);
  });
}

function onFaceVariableSelectChange() {
  var select = document.getElementById('faceVarSelect');
  var variableList = player.variableList;
  var variable = variableList.find(function (v) { return v.label === select.value; });
  renderFaceVariableFrames(variable);
}

function buildFadePartRow(variable) {
  var row = document.createElement('div');
  row.className = 'fade-row';

  var label = document.createElement('span');
  label.className = 'fade-label';
  label.textContent = variable.label;
  row.appendChild(label);

  var hint = getFadeHint(variable.label);
  if (hint) {
    var desc = document.createElement('span');
    desc.className = 'fade-desc';
    desc.textContent = hint;
    row.appendChild(desc);
  }

  var btnGroup = document.createElement('div');
  btnGroup.className = 'btn-group';

  variable.frameList.forEach(function (frame) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = frame.label || String(frame.value);
    btn.title = variable.label + ' = ' + frame.value;
    btn.addEventListener('click', function () {
      player.setVariable(variable.label, frame.value, EXPRESSION_MS, EXPRESSION_EASING);
      if (row._slider) row._slider.value = String(frame.value);
      updateDebug();
    });
    btnGroup.appendChild(btn);
  });
  row.appendChild(btnGroup);

  var min = variable.minValue;
  var max = variable.maxValue;
  if (max - min <= 1.001 && max > min) {
    var slider = document.createElement('input');
    slider.type = 'range';
    slider.min = String(min);
    slider.max = String(max);
    slider.step = '0.05';
    slider.value = String(player.getVariable(variable.label));
    slider.title = variable.label + ' 混合 0–1';
    slider.addEventListener('input', function () {
      player.setVariable(variable.label, Number(slider.value), 0, 0);
      updateDebug();
    });
    row.appendChild(slider);
    row._slider = slider;
  }

  return row;
}

function buildFadePartsUI(variableList) {
  var section = document.getElementById('fadePartsSection');
  var list = document.getElementById('fadePartsList');
  var fadeVars = variableList.filter(function (v) { return isFadeVariable(v.label); });

  list.innerHTML = '';
  section.hidden = fadeVars.length === 0;
  fadeVars.forEach(function (variable) {
    list.appendChild(buildFadePartRow(variable));
  });
}

function setDiffTimelineSlot(slotIndex, label) {
  var prop = 'diffTimelineSlot' + slotIndex;
  player[prop] = label || '';
  updateDebug();
}

function buildExpressionUI() {
  var section = document.getElementById('expressionSection');
  var variableList = player.variableList.slice();
  var faceVars = variableList.filter(function (v) { return isFaceVariable(v.label); });
  var fadeVars = variableList.filter(function (v) { return isFadeVariable(v.label); });

  section.hidden = faceVars.length === 0 && fadeVars.length === 0 && player.diffTimelineLabels.length === 0;
  if (section.hidden) return;

  expressionPresets = collectExpressionPresets(variableList);
  var presetContainer = document.getElementById('expressionPresets');
  presetContainer.innerHTML = '';
  expressionPresets.forEach(function (preset) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = preset.name;
    btn.dataset.preset = preset.name;
    btn.addEventListener('click', function () {
      applyVariableMap(preset.values, EXPRESSION_MS, EXPRESSION_EASING);
      highlightPresetButton(preset.name);
    });
    presetContainer.appendChild(btn);
  });

  var faceSelect = document.getElementById('faceVarSelect');
  faceSelect.innerHTML = '';
  faceVars.forEach(function (variable) {
    var opt = document.createElement('option');
    opt.value = variable.label;
    opt.textContent = variable.label;
    faceSelect.appendChild(opt);
  });
  faceSelect.onchange = onFaceVariableSelectChange;
  if (faceVars.length > 0) {
    faceSelect.value = faceVars[0].label;
    onFaceVariableSelectChange();
  } else {
    document.getElementById('faceVarFrames').innerHTML = '';
  }

  buildFadePartsUI(variableList);

  var diffSection = document.getElementById('diffTimelineSection');
  var diffLabels = player.diffTimelineLabels.slice();
  diffSection.hidden = diffLabels.length === 0;
  if (!diffSection.hidden) {
    var diffSelect = document.getElementById('diffTimelineSelect');
    diffSelect.innerHTML = '';
    var empty = document.createElement('option');
    empty.value = '';
    empty.textContent = '（无）';
    diffSelect.appendChild(empty);
    diffLabels.forEach(function (label) {
      var opt = document.createElement('option');
      opt.value = label;
      opt.textContent = label;
      diffSelect.appendChild(opt);
    });
    diffSelect.onchange = function () {
      var slot = Number(document.getElementById('diffSlotSelect').value);
      setDiffTimelineSlot(slot, diffSelect.value);
    };
  }

  document.getElementById('resetExpressionBtn').onclick = resetExpression;
  document.getElementById('clearDiffBtn').onclick = function () {
    for (var slot = 1; slot <= 6; slot++) {
      setDiffTimelineSlot(slot, '');
    }
    document.getElementById('diffTimelineSelect').value = '';
    highlightPresetButton('');
  };
}

function resetExpression() {
  if (!player || !player.initialized) return;
  var variableList = player.variableList;
  applyVariableMap(
    Object.assign({}, getDefaultFaceValues(variableList), getDefaultFadeValues(variableList)),
    EXPRESSION_MS,
    EXPRESSION_EASING
  );
  for (var slot = 1; slot <= 6; slot++) {
    setDiffTimelineSlot(slot, '');
  }
  document.getElementById('diffTimelineSelect').value = '';
  highlightPresetButton('通常');
}

function clearExpressionUI() {
  document.getElementById('expressionSection').hidden = true;
  document.getElementById('expressionPresets').innerHTML = '';
  document.getElementById('faceVarSelect').innerHTML = '';
  document.getElementById('faceVarFrames').innerHTML = '';
  document.getElementById('fadePartsList').innerHTML = '';
  document.getElementById('fadePartsSection').hidden = true;
  document.getElementById('diffTimelineSection').hidden = true;
  expressionPresets = [];
  activePresetName = null;
}

function readFileAsUint8Array(file) {
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    reader.onload = function () {
      resolve(new Uint8Array(reader.result));
    };
    reader.onerror = function () {
      reject(reader.error || new Error('读取文件失败'));
    };
    reader.readAsArrayBuffer(file);
  });
}

function loadFromFiles(fileList) {
  var files = Array.prototype.slice.call(fileList);
  var names = files.map(function (f) { return f.name; }).join(', ');
  setStatus('正在读取 ' + names + ' …');
  setFileName(names);
  clearExpressionUI();

  var tasks = files.map(readFileAsUint8Array);
  Promise.all(tasks)
    .then(function (buffers) {
      return applyLoadedModel(buffers, names);
    })
    .catch(function (err) {
      console.error(err);
      setStatus(formatError(err), true);
    });
}

function applyLoadedModel(buffers, displayName) {
  var info = inspectPsbHeader(buffers[0]);
  if (!info.ok) {
    throw new Error(info.reason);
  }

  if (!info.webSdkLikely) {
    setStatus('检测到 PSB v' + info.version + '（WebGL SDK 通常需要 v3 + ems）。正在尝试…');
  }

  try {
    player.mainTimelineLabel = DEFAULT_TIMELINE;
    player.loadData.apply(player, buffers);
  } catch (err) {
    var msg = formatError(err);
    if (!info.webSdkLikely) {
      throw new Error(msg + '\n\n' + buildIncompatibleMessage(info));
    }
    throw new Error(msg);
  }

  if (!player.initialized) {
    throw new Error('EmotePlayer 初始化失败');
  }

  var labels = player.mainTimelineLabels.slice();
  if (labels.length === 0) {
    throw new Error(buildIncompatibleMessage(info));
  }

  return onModelReady(displayName);
}

function onModelReady(displayName) {
  var labels = player.mainTimelineLabels.slice();
  var pick = labels.indexOf(DEFAULT_TIMELINE) >= 0 ? DEFAULT_TIMELINE : (labels[0] || '');
  fillTimelineSelect(labels, pick);
  if (pick) player.mainTimelineLabel = pick;
  bindControlsOnce();
  setModelControlsEnabled(true);
  buildExpressionUI();
  setStatus('已加载 · ' + displayName + ' · ' + labels.length + ' 个主 timeline · 可拖动 / 脸部跟随 / 切换表情');
  setFileName(displayName);
  updateDebug();
  if (!debugTimer) debugTimer = setInterval(updateDebug, 500);
}

function updateDebug() {
  if (!player || !player.initialized) return;
  setDebug({
    animating: player.animating,
    coord: player.coord,
    scale: player.scale,
    mainTimelineLabel: player.mainTimelineLabel,
    diffSlots: [
      player.diffTimelineSlot1,
      player.diffTimelineSlot2,
      player.diffTimelineSlot3,
      player.diffTimelineSlot4,
      player.diffTimelineSlot5,
      player.diffTimelineSlot6
    ].filter(Boolean),
    face_eye_open: player.getVariable('face_eye_open'),
    face_eye_LR: player.getVariable('face_eye_LR'),
    face_eye_UD: player.getVariable('face_eye_UD'),
    head_LR: player.getVariable('head_LR'),
    face_mouth: player.getVariable('face_mouth'),
    face_cheek: player.getVariable('face_cheek'),
    fade_w: player.getVariable('fade_w'),
    fade_x: player.getVariable('fade_x'),
    fade_y: player.getVariable('fade_y'),
    body_UD: player.getVariable('body_UD'),
    move_UD: player.getVariable('move_UD')
  });
}

function start() {
  if (typeof EmotePlayer === 'undefined') {
    setStatus('EmotePlayer 未加载，请确认 vendor/emote-webgl/ 中存在 SDK 驱动文件。', true);
    return;
  }

  EmotePlayer.createRenderCanvas(960, 720);
  EmotePlayer.requireDevice();

  var canvas = document.getElementById('canvas');
  player = new EmotePlayer(canvas);
  player.scale = parseFloat(document.getElementById('scaleRange').value);
  player.mainTimelineLabel = DEFAULT_TIMELINE;

  bindControlsOnce();
  bindCanvasDragOnce(canvas);
  bindFaceTrackingOnce(canvas);
  setStatus('请选择 .psb / .emtbytes 文件（需 ems 平台，可用 PsBuild port -p ems 转换）。加载后可拖动 / 脸部跟随。');
}

window.addEventListener('load', start);
