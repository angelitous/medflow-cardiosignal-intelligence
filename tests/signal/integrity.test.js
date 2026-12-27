import test from "node:test";
import assert from "node:assert/strict";
import { inspectSampleArray } from "../../src/signal-integrity/inspect.js";

test("structural inspection accepts finite varying values without asserting clinical quality", () => {
  const result = inspectSampleArray([0, 0.1, -0.1, 0.2]);
  assert.equal(result.status, "valid");
  assert.deepEqual(result.findings, []);
  assert.equal(result.rail_detection_performed, false);
  assert.equal(result.clipped_count, null);
});

test("structural inspection detects non-finite values", () => {
  const result = inspectSampleArray([0, Number.NaN, 1]);
  assert.equal(result.status, "invalid");
  assert.deepEqual(result.findings, ["non_finite_samples"]);
  assert.equal(result.non_finite_count, 1);
});

test("structural inspection detects a constant signal as a review finding", () => {
  const result = inspectSampleArray([2, 2, 2, 2]);
  assert.equal(result.status, "requires_review");
  assert.deepEqual(result.findings, ["constant_signal"]);
});

test("ADC rail contact is checked only when explicit ADC rails are provided", () => {
  const result = inspectSampleArray([-2048, 0, 2047], { adcMinimum: -2048, adcMaximum: 2047 });
  assert.equal(result.clipped_count, 2);
  assert.deepEqual(result.findings, ["adc_rail_contact"]);
});

test("rail configuration must be explicit and ordered", () => {
  assert.throws(() => inspectSampleArray([0, 1], { adcMinimum: 2, adcMaximum: 1 }), /ordered/);
});