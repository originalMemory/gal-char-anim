'use strict';

var DEFAULT_TIMELINE = '待機';

var player = null;
var controlsBound = false;
var debugTimer = null;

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
  setStatus('已加载 · ' + displayName + ' · ' + labels.length + ' 个主 timeline · 当前：' + player.mainTimelineLabel);
  setFileName(displayName);
  updateDebug();
  if (!debugTimer) debugTimer = setInterval(updateDebug, 500);
}

function updateDebug() {
  if (!player || !player.initialized) return;
  setDebug({
    animating: player.animating,
    mainTimelineLabel: player.mainTimelineLabel,
    body_UD: player.getVariable('body_UD'),
    move_UD: player.getVariable('move_UD'),
    playingTimelines: player.playingTimelineInfoList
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
  setStatus('请选择 .psb / .emtbytes 文件（需 ems 平台，可用 PsBuild port -p ems 转换）。');
}

window.addEventListener('load', start);
