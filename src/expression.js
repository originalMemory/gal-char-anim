import { sampleTimelineVariables } from "./motion.js";

const FACE_VARIABLE_PATTERN = /^face_|^mouth|^eye|^cheek|^tear|^arm_type|^hair_/i;

export function buildExpressionOptions(metadata, motions, objects) {
  const options = [];
  const seen = new Set();

  for (const timeline of motions) {
    if (!timeline.diff) {
      continue;
    }
    addExpressionOption(options, seen, {
      type: "timeline",
      label: timeline.label,
      timeline,
      source: "diff-timeline",
    });
  }

  for (const label of metadata?.instantVariableList ?? []) {
    if (!FACE_VARIABLE_PATTERN.test(label)) {
      continue;
    }
    addExpressionOption(options, seen, {
      type: "variable",
      label,
      source: "instant-variable",
    });
  }

  for (const [chara, objectValue] of Object.entries(objects ?? {})) {
    for (const label of Object.keys(objectValue?.motion ?? {})) {
      if (!/怒|笑|泣|照|通常|face|mouth|eye|cheek|tear/i.test(label)) {
        continue;
      }
      addExpressionOption(options, seen, {
        type: "motion",
        chara,
        label,
        source: "face-motion",
      });
    }
  }

  return options;
}

export function sampleExpressionTimeline(timeline, time = 0) {
  return sampleTimelineVariables(timeline, time);
}

export function buildExpressionVariableMap(activeExpressions) {
  const result = {};
  for (const expression of activeExpressions) {
    if (expression.type === "timeline") {
      Object.assign(result, sampleExpressionTimeline(expression.timeline, 0));
      continue;
    }
    if (expression.type === "variable" && expression.value != null) {
      result[expression.label] = expression.value;
    }
  }
  return result;
}

function addExpressionOption(options, seen, option) {
  const key = `${option.type}:${option.chara ?? ""}:${option.label}`;
  if (seen.has(key)) {
    return;
  }
  seen.add(key);
  options.push(option);
}
