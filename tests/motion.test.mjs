import assert from "node:assert/strict";
import test from "node:test";
import {
  inferDivisionFromFrameList,
  mapVariableToLayerTime,
  mergeRuntimeVariables,
  sampleTimelineVariables,
} from "../src/motion.js";

test("mapVariableToLayerTime maps body_UD across range", () => {
  const parameter = { id: "body_UD", rangeBegin: -20, rangeEnd: 20, division: 300 };
  assert.equal(mapVariableToLayerTime(parameter, -2, null), 135);
  assert.equal(mapVariableToLayerTime(parameter, -15, null), 37.5);
  assert.equal(mapVariableToLayerTime(parameter, 0, null), 150);
});

test("mapVariableToLayerTime infers division from frameList", () => {
  const parameter = { id: "body_UD", rangeBegin: -1, rangeEnd: 1 };
  const frameList = [{ type: 2, time: 0 }, { type: 2, time: 240 }];
  assert.equal(mapVariableToLayerTime(parameter, 0, frameList), 120);
});

test("inferDivisionFromFrameList ignores null frames", () => {
  const frameList = [{ type: 2, time: 10 }, { type: 0, time: 999 }];
  assert.equal(inferDivisionFromFrameList(frameList), 10);
});

test("mergeRuntimeVariables overlays expression values", () => {
  const timeline = {
    variableList: [{
      label: "body_UD",
      frameList: [{ type: 2, time: 0, content: { value: -2 } }],
    }],
  };
  const merged = mergeRuntimeVariables({
    timeline,
    timelineTime: 0,
    expressionVariables: { face_mouth: 3 },
  });
  assert.equal(merged.body_UD, -2);
  assert.equal(merged.face_mouth, 3);
});

test("sampleTimelineVariables interpolates tween values", () => {
  const timeline = {
    variableList: [{
      label: "body_UD",
      frameList: [
        { type: 2, time: 0, content: { value: -2 } },
        { type: 2, time: 100, content: { value: -15 } },
      ],
    }],
  };
  assert.equal(sampleTimelineVariables(timeline, 50).body_UD, -8.5);
});
