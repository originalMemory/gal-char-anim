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
