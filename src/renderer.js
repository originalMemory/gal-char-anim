const FRAME_TYPE_NULL = 0;
const FRAME_TYPE_SINGLE = 1;
const FRAME_TYPE_CONTINUOUS = 2;
const FRAME_TYPE_TWEEN = 3;

import {
  inferDivisionFromFrameList,
  mapVariableToLayerTime,
} from "./motion.js";

const TRANSFORM_FLIP = 0;
const TRANSFORM_ANGLE = 1;
const TRANSFORM_ZOOM = 2;
const TRANSFORM_SLANT = 3;
const ENABLE_MESH_DEFORM = true;

export class CharacterRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.view = null;
  }

  render(character, state) {
    const drawables = collectDrawables(character, state);
    this.clear();

    if (drawables.length === 0) {
      return { drawables, bounds: null, deformDrawables: 0 };
    }

    const bounds = getBounds(drawables);
    const view = this.view ?? fitToCanvas(bounds, this.canvas);
    this.view = view;

    for (const drawable of drawables) {
      drawDrawable(this.ctx, character, drawable, view);
    }

    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    return {
      drawables,
      bounds,
      deformDrawables: drawables.filter((drawable) => hasEffectiveDeforms(drawable.deforms, drawable)).length,
    };
  }

  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  resetView() {
    this.view = null;
  }
}

export function collectDrawables(character, state) {
  const chara = state.chara || character.baseChara;
  const motion = state.renderMotion || character.baseMotion;
  const layerCollection = character.data.object?.[chara]?.motion?.[motion]?.layer;
  const drawables = [];
  const warnings = state.warnings ?? [];
  const layerTime = state.layerTime ?? 0;
  const rootContext = createContext();

  if (!layerCollection) {
    warnings.push(`找不到 motion layer：${chara}/${motion}`);
    return drawables;
  }

  travel(layerCollection, chara, motion, layerTime, rootContext, new Set());
  for (const expression of state.expressionMotions ?? []) {
    travelMotion(expression.chara || chara, expression.label, createContext(), new Set());
  }

  return drawables
    .filter((drawable) => drawable.visible && drawable.opacity > 0 && drawable.region.width > 0 && drawable.region.height > 0)
    .sort((a, b) => (a.z - b.z) || (a.region.zorder - b.region.zorder));

  function travel(collection, motionChara, motionName, time, parentContext, stack) {
    if (Array.isArray(collection)) {
      for (const item of collection) {
        travel(item, motionChara, motionName, time, parentContext, stack);
      }
      return;
    }

    if (!collection || typeof collection !== "object") {
      return;
    }

    if (Array.isArray(collection.frameList)) {
      const localTime = getLayerTime(character, state.variables, motionChara, motionName, collection, time);
      const frame = getCompleteFrameContent(collection.frameList, localTime);
      let currentContext = parentContext;

      if (frame) {
        currentContext = buildContext(collection, frame, parentContext);
        tryAddResource(collection, frame, motionChara, motionName, currentContext, stack);
      }

      if (isExportSelf(collection)) {
        travel(collection.children, motionChara, motionName, time, currentContext, stack);
        travel(collection.layer, motionChara, motionName, time, currentContext, stack);
      }
      return;
    }

    if (isExportSelf(collection)) {
      travel(collection.children, motionChara, motionName, time, parentContext, stack);
      travel(collection.layer, motionChara, motionName, time, parentContext, stack);
    }
  }

  function tryAddResource(layer, frame, motionChara, motionName, context, stack) {
    if (!frame.src || frame.src === "blank") {
      return;
    }

    if (frame.src.startsWith("motion/")) {
      const [, nestedChara, nestedMotion] = frame.src.split("/");
      if (nestedChara && nestedMotion) {
        travelMotion(nestedChara, nestedMotion, context, stack);
      }
      return;
    }

    const directRegion = resolveRegion(character, frame.src, frame.icon);
    if (directRegion) {
      drawables.push({
        label: layer.label ?? "",
        motionName,
        region: directRegion,
        x: context.x,
        y: context.y,
        z: context.z,
        matrix: context.matrix,
        originX: number(frame.ox) + directRegion.originX,
        originY: number(frame.oy) + directRegion.originY,
        opacity: context.opacity,
        visible: context.visible,
        mesh: frame.mesh,
        deforms: context.deforms,
      });
      return;
    }

    if (character.data.object?.[frame.src] && frame.icon) {
      travelMotion(frame.src, frame.icon, context, stack);
      return;
    }

    warnings.push(`无法解析资源：src=${frame.src}, icon=${frame.icon ?? ""}`);
  }

  function travelMotion(motionChara, motionName, context, stack) {
    const key = `${motionChara}/${motionName}`;
    if (stack.has(key)) {
      return;
    }
    stack.add(key);

    const motionValue = character.data.object?.[motionChara]?.motion?.[motionName];
    const nestedLayer = motionValue?.layer;
    if (nestedLayer) {
      const nestedTime = state.layerTime ?? getRepresentativeTime(character, motionChara, motionName);
      travel(nestedLayer, motionChara, motionName, nestedTime, context, stack);
    } else {
      warnings.push(`找不到嵌套 motion：${key}`);
    }

    stack.delete(key);
  }
}

function resolveRegion(character, part, icon) {
  if (!icon) {
    return null;
  }
  return character.sourceRegions.get(`${part}:${icon}`) ?? null;
}

function getCompleteFrameContent(frameList, time) {
  const { frame, nextFrame } = findFramePair(frameList, time);
  if (!frame) {
    return null;
  }

  const type = number(frame.type);
  if (type === FRAME_TYPE_NULL) {
    return null;
  }
  if (type === FRAME_TYPE_SINGLE && Math.abs(number(frame.time) - time) > 0.001) {
    return null;
  }
  if (type === FRAME_TYPE_CONTINUOUS || type === FRAME_TYPE_TWEEN || frame.content) {
    const content = readFrameContent(frame);
    if (type === FRAME_TYPE_TWEEN && nextFrame?.content) {
      return interpolateFrameContent(content, readFrameContent(nextFrame), time, number(frame.time), number(nextFrame.time));
    }
    return content;
  }
  return null;
}

function findFramePair(frameList, time) {
  let frame = null;
  let nextFrame = null;
  for (let index = 0; index < frameList.length; index++) {
    const current = frameList[index];
    if (number(current?.time) <= time) {
      frame = current;
      nextFrame = frameList[index + 1] ?? null;
    } else {
      nextFrame = current;
      break;
    }
  }
  return { frame, nextFrame };
}

function readFrameContent(frame) {
  const content = frame.content;
  if (!content || typeof content !== "object") {
    return null;
  }
  const coord = Array.isArray(content.coord) ? content.coord : [];
  return {
    src: typeof content.src === "string" ? content.src : "",
    icon: content.icon == null ? null : String(content.icon),
    ox: number(content.ox),
    oy: number(content.oy),
    coordX: number(coord[0]),
    coordY: number(coord[1]),
    coordZ: number(coord[2]),
    opacity: number(content.opa, 255),
    flipX: number(content.fx) !== 0,
    flipY: number(content.fy) !== 0,
    angle: number(content.angle),
    zoomX: number(content.zx, 1),
    zoomY: number(content.zy, 1),
    slantX: number(content.sx),
    slantY: number(content.sy),
    mesh: readMeshContent(content),
  };
}

function interpolateFrameContent(from, to, time, fromTime, toTime) {
  if (!from || !to || toTime <= fromTime) {
    return from;
  }

  const amount = clamp((time - fromTime) / (toTime - fromTime), 0, 1);
  return {
    ...from,
    ox: lerp(from.ox, to.ox, amount),
    oy: lerp(from.oy, to.oy, amount),
    coordX: lerp(from.coordX, to.coordX, amount),
    coordY: lerp(from.coordY, to.coordY, amount),
    coordZ: lerp(from.coordZ, to.coordZ, amount),
    opacity: lerp(from.opacity, to.opacity, amount),
    angle: lerp(from.angle, to.angle, amount),
    zoomX: lerp(from.zoomX, to.zoomX, amount),
    zoomY: lerp(from.zoomY, to.zoomY, amount),
    slantX: lerp(from.slantX, to.slantX, amount),
    slantY: lerp(from.slantY, to.slantY, amount),
    mesh: interpolateMesh(from.mesh, to.mesh, amount),
  };
}

function readMeshContent(content) {
  const bp = Array.isArray(content.mesh?.bp) ? content.mesh.bp.map((value) => number(value)) : null;
  const rect = parseMeshRect(content.icon);
  if (!bp && !rect) {
    return null;
  }

  return { bp, rect };
}

function interpolateMesh(from, to, amount) {
  if (!from && !to) {
    return null;
  }

  const rect = from?.rect ?? to?.rect ?? null;
  const fromBp = from?.bp ?? (to?.bp ? neutralMeshPoints(to.bp.length) : null);
  const toBp = to?.bp ?? (from?.bp ? neutralMeshPoints(from.bp.length) : null);
  if (!fromBp || !toBp || fromBp.length !== toBp.length) {
    return { bp: from?.bp ?? to?.bp ?? null, rect };
  }

  return {
    rect,
    bp: fromBp.map((value, index) => lerp(value, toBp[index], amount)),
  };
}

function buildContext(layer, frame, parent) {
  const local = calcAffineMatrix(getTransformOrder(layer), frame);
  const transformed = transformPoint(parent.matrix, frame.coordX, frame.coordY);
  const inheritsAll = inheritAllAffine(layer);
  const matrix = inheritsAll ? multiplyMatrix(parent.matrix, local) : local;
  const deforms = parent.deforms.slice();
  if (ENABLE_MESH_DEFORM && shouldApplyLayerDeform(layer, frame)) {
    deforms.push(resolveDeform(frame.mesh, layer, frame));
  }

  return {
    x: parent.x + transformed.x,
    y: parent.y + transformed.y,
    z: parent.z + frame.coordZ,
    visible: parent.visible,
    opacity: getBool(layer, "inheritOpacity", true)
      ? Math.round(parent.opacity * frame.opacity / 255)
      : frame.opacity,
    matrix,
    deforms,
  };
}

function shouldUseMeshDrawable(drawable) {
  if (!drawable.mesh?.bp?.length) {
    return false;
  }
  if (drawable.mesh.rect) {
    return true;
  }
  return !isNeutralMesh(drawable.mesh.bp);
}

function isNeutralMesh(bp) {
  const side = Math.sqrt(bp.length / 2);
  if (!Number.isInteger(side) || side < 2) {
    return true;
  }
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const index = (row * side + column) * 2;
      const expectedX = column / (side - 1);
      const expectedY = row / (side - 1);
      if (Math.abs(bp[index] - expectedX) > 0.001 || Math.abs(bp[index + 1] - expectedY) > 0.001) {
        return false;
      }
    }
  }
  return true;
}

function drawDrawable(ctx, character, drawable, view) {
  const atlas = character.atlasEntries.get(drawable.region.resourceId) ?? character.atlasEntries.values().next().value;
  if (!atlas) {
    return;
  }

  if (ENABLE_MESH_DEFORM && shouldUseMeshDrawable(drawable)) {
    drawMeshDrawable(ctx, atlas.image, drawable, view);
    return;
  }

  if (ENABLE_MESH_DEFORM && hasEffectiveDeforms(drawable.deforms, drawable)) {
    drawFlatWithDeforms(ctx, atlas.image, drawable, view);
    return;
  }

  drawFlatSprite(ctx, atlas.image, drawable, view);
}

function hasEffectiveDeforms(deforms, drawable) {
  if (!deforms?.length) {
    return false;
  }
  for (const deform of deforms) {
    if (!deform?.bp?.length || !deform.rect || isNeutralMesh(deform.bp)) {
      continue;
    }
    if (drawableIntersectsRect(drawable, deform.rect)) {
      return true;
    }
  }
  return false;
}

function drawableIntersectsRect(drawable, rect) {
  const { width, height } = drawable.region;
  const corners = [
    { x: -drawable.originX, y: -drawable.originY },
    { x: width - drawable.originX, y: -drawable.originY },
    { x: width - drawable.originX, y: height - drawable.originY },
    { x: -drawable.originX, y: height - drawable.originY },
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const corner of corners) {
    const world = transformPoint(drawable.matrix, corner.x, corner.y);
    const x = drawable.x + world.x;
    const y = drawable.y + world.y;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }

  return !(maxX < rect.x || minX > rect.x + rect.width || maxY < rect.y || minY > rect.y + rect.height);
}

function drawFlatSprite(ctx, image, drawable, view) {
  const matrix = drawable.matrix;
  ctx.save();
  ctx.globalAlpha = clamp(drawable.opacity / 255, 0, 1);
  ctx.setTransform(
    matrix.a * view.scale,
    matrix.b * view.scale,
    matrix.c * view.scale,
    matrix.d * view.scale,
    view.originX + (drawable.x + view.offsetX) * view.scale,
    view.originY + (drawable.y + view.offsetY) * view.scale,
  );
  ctx.drawImage(
    image,
    drawable.region.left,
    drawable.region.top,
    drawable.region.width,
    drawable.region.height,
    -drawable.originX,
    -drawable.originY,
    drawable.region.width,
    drawable.region.height,
  );
  ctx.restore();
}

function drawFlatWithDeforms(ctx, image, drawable, view) {
  const width = drawable.region.width;
  const height = drawable.region.height;
  const localCorners = [
    { x: -drawable.originX, y: -drawable.originY },
    { x: width - drawable.originX, y: -drawable.originY },
    { x: width - drawable.originX, y: height - drawable.originY },
    { x: -drawable.originX, y: height - drawable.originY },
  ];
  const screenCorners = localCorners.map((corner) => worldCorner(drawable, corner.x, corner.y, view));

  ctx.save();
  ctx.globalAlpha = clamp(drawable.opacity / 255, 0, 1);

  const sx = drawable.region.left;
  const sy = drawable.region.top;
  const sw = width;
  const sh = height;
  const [p0, p1, p2, p3] = screenCorners;

  drawTexturedTriangle(ctx, image, sx, sy, sw, sh, p0, p1, p2, [
    { x: 0, y: 0 },
    { x: sw, y: 0 },
    { x: 0, y: sh },
  ]);
  drawTexturedTriangle(ctx, image, sx, sy, sw, sh, p1, p3, p2, [
    { x: sw, y: 0 },
    { x: sw, y: sh },
    { x: 0, y: sh },
  ]);

  ctx.restore();
}

function worldCorner(drawable, localX, localY, view) {
  const world = transformPoint(drawable.matrix, localX, localY);
  const deformed = applyDeforms(drawable.deforms, {
    x: drawable.x + world.x,
    y: drawable.y + world.y,
  });
  return {
    x: view.originX + (deformed.x + view.offsetX) * view.scale,
    y: view.originY + (deformed.y + view.offsetY) * view.scale,
  };
}

function drawMeshDrawable(ctx, image, drawable, view) {
  const bp = drawable.mesh?.bp ?? neutralMeshPoints(32);
  const pointCount = bp.length / 2;
  const side = Math.sqrt(pointCount);
  if (!Number.isInteger(side) || side < 2) {
    drawDrawableWithoutMesh(ctx, image, drawable, view);
    return;
  }

  ctx.save();
  ctx.globalAlpha = clamp(drawable.opacity / 255, 0, 1);

  for (let row = 0; row < side - 1; row++) {
    for (let column = 0; column < side - 1; column++) {
      const a = meshPoint(drawable, bp, side, column, row, view);
      const b = meshPoint(drawable, bp, side, column + 1, row, view);
      const c = meshPoint(drawable, bp, side, column, row + 1, view);
      const d = meshPoint(drawable, bp, side, column + 1, row + 1, view);

      const sx = drawable.region.left + drawable.region.width * column / (side - 1);
      const sy = drawable.region.top + drawable.region.height * row / (side - 1);
      const sw = drawable.region.width / (side - 1);
      const sh = drawable.region.height / (side - 1);

      drawTexturedTriangle(ctx, image, sx, sy, sw, sh, a, b, c, [
        { x: 0, y: 0 },
        { x: sw, y: 0 },
        { x: 0, y: sh },
      ]);
      drawTexturedTriangle(ctx, image, sx, sy, sw, sh, b, d, c, [
        { x: sw, y: 0 },
        { x: sw, y: sh },
        { x: 0, y: sh },
      ]);
    }
  }

  ctx.restore();
}

function drawDrawableWithoutMesh(ctx, image, drawable, view) {
  if (hasEffectiveDeforms(drawable.deforms, drawable)) {
    drawFlatWithDeforms(ctx, image, drawable, view);
    return;
  }
  drawFlatSprite(ctx, image, drawable, view);
}

function meshPoint(drawable, bp, side, column, row, view) {
  const index = (row * side + column) * 2;
  const localX = bp[index] * drawable.region.width - drawable.originX;
  const localY = bp[index + 1] * drawable.region.height - drawable.originY;
  const world = transformPoint(drawable.matrix, localX, localY);
  const deformed = applyDeforms(drawable.deforms, {
    x: drawable.x + world.x,
    y: drawable.y + world.y,
  });
  return {
    x: view.originX + (deformed.x + view.offsetX) * view.scale,
    y: view.originY + (deformed.y + view.offsetY) * view.scale,
  };
}

function applyDeforms(deforms = [], point) {
  let current = point;
  for (const deform of deforms) {
    current = applyDeform(deform, current);
  }
  return current;
}

function applyDeform(deform, point) {
  if (!deform?.bp || !deform.rect) {
    return point;
  }
  if (isNeutralMesh(deform.bp)) {
    return point;
  }

  const rect = deform.rect;
  const side = Math.sqrt(deform.bp.length / 2);
  if (!Number.isInteger(side) || side < 2 || rect.width <= 0 || rect.height <= 0) {
    return point;
  }

  const nx = (point.x - rect.x) / rect.width;
  const ny = (point.y - rect.y) / rect.height;
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) {
    return point;
  }

  const gx = nx * (side - 1);
  const gy = ny * (side - 1);
  const x0 = Math.min(side - 2, Math.floor(gx));
  const y0 = Math.min(side - 2, Math.floor(gy));
  const tx = gx - x0;
  const ty = gy - y0;

  const p00 = normalizedMeshPoint(deform.bp, side, x0, y0);
  const p10 = normalizedMeshPoint(deform.bp, side, x0 + 1, y0);
  const p01 = normalizedMeshPoint(deform.bp, side, x0, y0 + 1);
  const p11 = normalizedMeshPoint(deform.bp, side, x0 + 1, y0 + 1);
  const top = { x: lerp(p00.x, p10.x, tx), y: lerp(p00.y, p10.y, tx) };
  const bottom = { x: lerp(p01.x, p11.x, tx), y: lerp(p01.y, p11.y, tx) };

  return {
    x: rect.x + lerp(top.x, bottom.x, ty) * rect.width,
    y: rect.y + lerp(top.y, bottom.y, ty) * rect.height,
  };
}

function normalizedMeshPoint(bp, side, column, row) {
  const index = (row * side + column) * 2;
  return { x: bp[index], y: bp[index + 1] };
}

function drawTexturedTriangle(ctx, image, sx, sy, sw, sh, p0, p1, p2, sourcePoints) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.closePath();
  ctx.clip();

  const transform = triangleTransform(sourcePoints[0], sourcePoints[1], sourcePoints[2], p0, p1, p2);
  ctx.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f);
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
  ctx.restore();
}

function triangleTransform(s0, s1, s2, d0, d1, d2) {
  const den = s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y);
  if (Math.abs(den) < 0.0001) {
    return { a: 1, b: 0, c: 0, d: 1, e: d0.x, f: d0.y };
  }

  const a = (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) / den;
  const c = (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) / den;
  const e = (d0.x * (s1.x * s2.y - s2.x * s1.y) + d1.x * (s2.x * s0.y - s0.x * s2.y) + d2.x * (s0.x * s1.y - s1.x * s0.y)) / den;
  const b = (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) / den;
  const d = (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) / den;
  const f = (d0.y * (s1.x * s2.y - s2.x * s1.y) + d1.y * (s2.x * s0.y - s0.x * s2.y) + d2.y * (s0.x * s1.y - s1.x * s0.y)) / den;
  return { a, b, c, d, e, f };
}

function getBounds(drawables) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const drawable of drawables) {
    for (const point of getCorners(drawable)) {
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
  }

  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function getCorners(drawable) {
  const { width, height } = drawable.region;
  return [
    transformDrawablePoint(drawable, 0, 0),
    transformDrawablePoint(drawable, width, 0),
    transformDrawablePoint(drawable, width, height),
    transformDrawablePoint(drawable, 0, height),
  ];
}

function transformDrawablePoint(drawable, x, y) {
  const point = transformPoint(drawable.matrix, x - drawable.originX, y - drawable.originY);
  return {
    x: drawable.x + point.x,
    y: drawable.y + point.y,
  };
}

function fitToCanvas(bounds, canvas) {
  const padding = 36;
  const scale = Math.min(
    (canvas.width - padding * 2) / Math.max(bounds.width, 1),
    (canvas.height - padding * 2) / Math.max(bounds.height, 1),
  );
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;

  return {
    scale: safeScale,
    offsetX: -bounds.left,
    offsetY: -bounds.top,
    originX: (canvas.width - bounds.width * safeScale) / 2,
    originY: (canvas.height - bounds.height * safeScale) / 2,
  };
}

function getRepresentativeTime(character, chara, motion) {
  const motionValue = character.data.object?.[chara]?.motion?.[motion];
  if (!motionValue) {
    return 0;
  }

  const lastTime = number(motionValue.lastTime);
  if (lastTime > 0) {
    return lastTime / 2;
  }

  const loopTime = number(motionValue.loopTime, -1);
  if (loopTime > 0) {
    return loopTime / 2;
  }

  return 0;
}

function getLayerTime(character, variables = {}, chara, motion, layer, fallbackTime) {
  const parameter = resolveLayerParameter(character, chara, motion, layer);
  if (!parameter?.id || variables[parameter.id] == null) {
    return fallbackTime;
  }

  const mapped = mapVariableToLayerTime(parameter, variables[parameter.id], layer.frameList);
  return mapped == null ? fallbackTime : mapped;
}

function resolveLayerParameter(character, chara, motion, layer) {
  const parameterize = layer?.parameterize;
  if (parameterize == null) {
    return null;
  }

  let parameter = null;
  const parameterList = character.data.object?.[chara]?.motion?.[motion]?.parameter;

  if (typeof parameterize === "object") {
    parameter = { ...parameterize };
  } else if (Array.isArray(parameterList)) {
    parameter = parameterList[number(parameterize, -1)] ?? null;
  }

  if (!parameter) {
    return null;
  }

  const id = typeof parameter.id === "string" ? parameter.id : String(parameter.id ?? "");
  const fromList = findMotionParameterById(parameterList, id);
  if (fromList) {
    parameter = { ...fromList, ...parameter, id };
  }

  if (number(parameter.division) <= 0 && Array.isArray(layer.frameList)) {
    parameter = { ...parameter, division: inferDivisionFromFrameList(layer.frameList) };
  }

  return parameter;
}

function findMotionParameterById(parameterList, id) {
  if (!Array.isArray(parameterList) || !id) {
    return null;
  }
  return parameterList.find((entry) => String(entry?.id ?? "") === id) ?? null;
}

function shouldApplyLayerDeform(layer, frame) {
  if (!frame.mesh?.bp?.length) {
    return false;
  }
  if (layer?.meshTransform != null && number(layer.meshTransform) === 0) {
    return false;
  }
  const deform = resolveDeform(frame.mesh, layer, frame);
  return Boolean(deform.rect && deform.bp?.length && !isNeutralMesh(deform.bp));
}

function resolveDeform(mesh, layer, frame = null) {
  const rect = mesh?.rect
    ?? parseMeshRect(layer?.markerRect)
    ?? inferMeshRectFromFrame(frame);
  return {
    bp: mesh?.bp ?? null,
    rect,
  };
}

function inferMeshRectFromFrame(frame) {
  if (!frame) {
    return null;
  }
  if (frame.mesh?.rect) {
    return frame.mesh.rect;
  }
  return null;
}

function createContext() {
  return {
    x: 0,
    y: 0,
    z: 0,
    opacity: 255,
    visible: true,
    matrix: identityMatrix(),
    deforms: [],
  };
}

function calcAffineMatrix(order, frame) {
  let matrix = identityMatrix();
  for (const transform of order) {
    if (transform === TRANSFORM_FLIP) {
      if (frame.flipX) {
        matrix.a = -matrix.a;
        matrix.b = -matrix.b;
      }
      if (frame.flipY) {
        matrix.c = -matrix.c;
        matrix.d = -matrix.d;
      }
    } else if (transform === TRANSFORM_ZOOM) {
      matrix.a *= frame.zoomX;
      matrix.b *= frame.zoomX;
      matrix.c *= frame.zoomY;
      matrix.d *= frame.zoomY;
    } else if (transform === TRANSFORM_ANGLE && Math.abs(frame.angle) > 0.0001) {
      const rad = frame.angle * Math.PI * 2 / 360;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      matrix = {
        a: cos * matrix.a + -sin * matrix.c,
        b: cos * matrix.b + -sin * matrix.d,
        c: sin * matrix.a + cos * matrix.c,
        d: sin * matrix.b + cos * matrix.d,
      };
    } else if (transform === TRANSFORM_SLANT && (Math.abs(frame.slantX) > 0.0001 || Math.abs(frame.slantY) > 0.0001)) {
      matrix = {
        a: matrix.a + frame.slantX * matrix.c,
        b: matrix.b + frame.slantX * matrix.d,
        c: frame.slantY * matrix.a + matrix.c,
        d: frame.slantY * matrix.b + matrix.d,
      };
    }
  }
  return matrix;
}

function multiplyMatrix(left, right) {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
  };
}

function transformPoint(matrix, x, y) {
  return {
    x: matrix.a * x + matrix.c * y,
    y: matrix.b * x + matrix.d * y,
  };
}

function identityMatrix() {
  return { a: 1, b: 0, c: 0, d: 1 };
}

function getTransformOrder(layer) {
  return Array.isArray(layer.transformOrder) && layer.transformOrder.length > 0
    ? layer.transformOrder.map((value) => number(value))
    : [TRANSFORM_FLIP, TRANSFORM_SLANT, TRANSFORM_ZOOM, TRANSFORM_ANGLE];
}

function inheritAllAffine(layer) {
  return getBool(layer, "inheritFlipX", true)
    && getBool(layer, "inheritFlipY", true)
    && getBool(layer, "inheritAngle", true)
    && getBool(layer, "inheritZoomX", true)
    && getBool(layer, "inheritZoomY", true)
    && getBool(layer, "inheritSlantX", true)
    && getBool(layer, "inheritSlantY", true);
}

function isExportSelf(layer) {
  return number(layer?.exportSelf, 1) !== 0;
}

function getBool(object, key, fallback) {
  return object?.[key] == null ? fallback : number(object[key]) !== 0;
}

function parseMeshRect(icon) {
  if (!isMeshRectIcon(icon)) {
    return null;
  }

  const [x, y, width, height] = String(icon).split(":").map((value) => number(value));
  return { x, y, width, height };
}

function isMeshRectIcon(icon) {
  return typeof icon === "string" && /^-?\d+(?:\.\d+)?:-?\d+(?:\.\d+)?:\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(icon);
}

function neutralMeshPoints(length) {
  const pointCount = length / 2;
  const side = Math.sqrt(pointCount);
  if (!Number.isInteger(side) || side < 2) {
    return Array.from({ length }, (_, index) => index % 2 === 0 ? 0 : 0);
  }

  const values = [];
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      values.push(column / (side - 1), row / (side - 1));
    }
  }
  return values;
}

function lerp(from, to, amount) {
  return from + (to - from) * amount;
}

function number(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
