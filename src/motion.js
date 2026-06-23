export function sampleTimelineVariables(timeline, time) {
  const result = {};
  if (!timeline) {
    return result;
  }

  for (const variable of timeline.variableList ?? []) {
    const label = variable.label;
    if (!label) {
      continue;
    }
    result[label] = sampleVariableFrames(variable.frameList ?? [], time);
  }

  return result;
}

export function mergeRuntimeVariables({
  timeline,
  timelineTime = 0,
  expressionVariables = {},
  manualVariables = {},
}) {
  return {
    ...sampleTimelineVariables(timeline, timelineTime),
    ...expressionVariables,
    ...manualVariables,
  };
}

export function mapVariableToLayerTime(parameter, value, frameList = null) {
  if (!parameter?.id) {
    return null;
  }

  const rangeBegin = number(parameter.rangeBegin);
  const rangeEnd = number(parameter.rangeEnd);
  if (Math.abs(rangeEnd - rangeBegin) < 0.0001) {
    return null;
  }

  let division = number(parameter.division);
  if (division <= 0 && frameList) {
    division = inferDivisionFromFrameList(frameList);
  }
  if (division <= 0) {
    return null;
  }

  const min = Math.min(rangeBegin, rangeEnd);
  const max = Math.max(rangeBegin, rangeEnd);
  const clamped = clamp(number(value), min, max);
  return (clamped - rangeBegin) * division / (rangeEnd - rangeBegin);
}

export function inferDivisionFromFrameList(frameList) {
  let max = 0;
  for (const frame of frameList ?? []) {
    if (number(frame?.type) === 0) {
      continue;
    }
    max = Math.max(max, number(frame?.time));
  }
  return max;
}

export function getDefaultMotionTime(motionValue) {
  const parameterList = motionValue?.parameter ?? [];
  for (const parameter of parameterList) {
    if (number(parameter?.enabled, 1) === 0) {
      continue;
    }

    const rangeBegin = number(parameter.rangeBegin);
    const rangeEnd = number(parameter.rangeEnd);
    let division = number(parameter.division);
    if (division <= 0) {
      continue;
    }
    if (Math.abs(rangeEnd - rangeBegin) < 0.0001) {
      continue;
    }
    if (rangeBegin <= 0 && rangeEnd >= 0) {
      return (0 - rangeBegin) * division / (rangeEnd - rangeBegin);
    }
  }

  return 0;
}

export function resolveMotionSampleTime(motionValue, variables = {}, fallback = 0) {
  if (!motionValue) {
    return fallback;
  }

  for (const parameter of motionValue.parameter ?? []) {
    if (number(parameter?.enabled, 1) === 0) {
      continue;
    }
    const id = parameter?.id;
    if (!id || variables[id] == null) {
      continue;
    }

    const mapped = mapVariableToLayerTime(parameter, variables[id]);
    if (mapped != null) {
      return mapped;
    }
  }

  const defaultTime = getDefaultMotionTime(motionValue);
  if (defaultTime > 0) {
    return defaultTime;
  }

  const lastTime = number(motionValue.lastTime);
  if (lastTime > 0) {
    return lastTime / 2;
  }

  const loopTime = number(motionValue.loopTime, -1);
  if (loopTime > 0) {
    return loopTime / 2;
  }

  return fallback;
}

function sampleVariableFrames(frameList, time) {
  if (frameList.length === 0) {
    return 0;
  }

  let previous = null;
  for (const frame of frameList) {
    const frameTime = number(frame.time);
    const frameType = number(frame.type);

    if (frameType === 0) {
      if (frameTime <= time) {
        return previous?.value ?? 0;
      }
      break;
    }

    const value = number(frame.content?.value);
    const current = { time: frameTime, value };

    if (frameTime > time) {
      if (!previous) {
        return value;
      }
      const span = frameTime - previous.time;
      if (span <= 0.0001) {
        return value;
      }
      const t = (time - previous.time) / span;
      return previous.value + (value - previous.value) * t;
    }

    previous = current;
    if (Math.abs(frameTime - time) <= 0.001) {
      return value;
    }
  }

  return previous?.value ?? 0;
}

function number(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
