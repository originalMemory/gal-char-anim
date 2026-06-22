export async function loadCharacterFromDirectory(fileList) {
  const files = Array.from(fileList);
  if (files.length === 0) {
    throw new Error("请选择 FreeMote 输出目录。");
  }

  const motionFile = files.find((file) => {
    const path = getFilePath(file);
    return path.endsWith(".decompressed.json") && !path.endsWith(".decompressed.resx.json");
  });
  const resxFile = files.find((file) => getFilePath(file).endsWith(".decompressed.resx.json"));

  if (!motionFile) {
    throw new Error("目录中未找到 *.decompressed.json。");
  }
  if (!resxFile) {
    throw new Error("目录中未找到 *.decompressed.resx.json。");
  }

  const [data, resx] = await Promise.all([readJson(motionFile), readJson(resxFile)]);
  const resources = resolveResources(files, resx);
  const atlasEntries = await loadAtlasEntries(resources);
  const base = data.metadata?.base ?? {};
  const sourceRegions = buildSourceRegions(data.source ?? {});

  return {
    data,
    resx,
    baseChara: base.chara ?? firstKey(data.object) ?? "",
    baseMotion: base.motion ?? "",
    motions: buildTimelineList(data.metadata?.timelineControl ?? []),
    objectMotions: buildObjectMotionList(data.object ?? {}),
    expressions: buildExpressionList(data.metadata ?? {}, data.object ?? {}),
    sourceRegions,
    atlasEntries,
    warnings: resources.warnings,
  };
}

export function getFilePath(file) {
  return file.webkitRelativePath || file.name;
}

function readJson(file) {
  return file.text().then((text) => JSON.parse(text));
}

function resolveResources(files, resx) {
  const byPath = new Map();
  for (const file of files) {
    byPath.set(normalizePath(getFilePath(file)), file);
  }

  const entries = new Map();
  const warnings = [];
  const resources = resx.Resources ?? {};

  for (const [id, resourcePath] of Object.entries(resources)) {
    const normalized = normalizePath(resourcePath);
    const file = findFileBySuffix(byPath, normalized);
    if (!file) {
      warnings.push(`找不到资源 ${resourcePath}`);
      continue;
    }

    entries.set(id, {
      id,
      path: normalized,
      file,
    });
  }

  return { entries, warnings };
}

async function loadAtlasEntries(resources) {
  const entries = new Map();
  for (const resource of resources.entries.values()) {
    const url = URL.createObjectURL(resource.file);
    const image = await loadImage(url);
    entries.set(resource.id, {
      ...resource,
      image,
      url,
    });
  }
  return entries;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`图片加载失败：${url}`));
    image.src = url;
  });
}

function buildSourceRegions(source) {
  const regions = new Map();
  for (const [partName, part] of Object.entries(source)) {
    const icons = part?.icon ?? {};
    for (const [iconName, metadata] of Object.entries(icons)) {
      regions.set(`${partName}:${iconName}`, {
        part: partName,
        name: iconName,
        resourceId: String(metadata.resource ?? metadata.index ?? 0),
        left: number(metadata.left),
        top: number(metadata.top),
        width: number(metadata.width),
        height: number(metadata.height),
        originX: number(metadata.originX),
        originY: number(metadata.originY),
        zorder: number(metadata.metadata?.zorder),
        attr: number(metadata.attr),
      });
    }
  }
  return regions;
}

function buildTimelineList(timelines) {
  return timelines.map((timeline, index) => ({
    index,
    label: timeline.label ?? `timeline-${index}`,
    diff: number(timeline.diff),
    loopBegin: number(timeline.loopBegin),
    loopEnd: number(timeline.loopEnd),
    lastTime: number(timeline.lastTime),
    variableList: timeline.variableList ?? [],
  }));
}

function buildObjectMotionList(objects) {
  const result = [];
  for (const [chara, objectValue] of Object.entries(objects)) {
    for (const motionName of Object.keys(objectValue?.motion ?? {})) {
      result.push({ chara, label: motionName });
    }
  }
  return result;
}

function buildExpressionList(metadata, objects) {
  const fromVariables = (metadata.instantVariableList ?? [])
    .filter((label) => /^face_|mouth|eye|cheek|tear/.test(label))
    .map((label) => ({ type: "variable", label }));

  const fromMotions = [];
  for (const [chara, objectValue] of Object.entries(objects)) {
    for (const label of Object.keys(objectValue?.motion ?? {})) {
      if (/怒|笑|泣|照|通常|face|mouth|eye|cheek|tear/i.test(label)) {
        fromMotions.push({ type: "motion", chara, label });
      }
    }
  }

  return dedupeExpressions([...fromVariables, ...fromMotions]);
}

function dedupeExpressions(expressions) {
  const seen = new Set();
  return expressions.filter((expression) => {
    const key = `${expression.type}:${expression.chara ?? ""}:${expression.label}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function findFileBySuffix(byPath, suffix) {
  for (const [path, file] of byPath.entries()) {
    if (path === suffix || path.endsWith(`/${suffix}`)) {
      return file;
    }
  }
  return null;
}

function normalizePath(path) {
  return String(path).replaceAll("\\", "/").replace(/^\/+/, "");
}

function number(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function firstKey(object) {
  return Object.keys(object ?? {})[0];
}
