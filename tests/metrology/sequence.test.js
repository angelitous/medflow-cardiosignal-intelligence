import test from "node:test";
import assert from "node:assert/strict";
import { adcCountsToMillivolts } from "../../src/metrology/units.js";
import { measurePeakToPeak } from "../../src/metrology/measurements.js";
import { inspectSampleArray } from "../../src/signal-integrity/inspect.js";

test("numeric typed arrays are accepted by measurement and unit conversion", () => {
  assert.deepEqual(adcCountsToMillivolts(new Int16Array([10, 20]), { millivoltsPerCount: 0.1 }), [1, 2]);
  assert.deepEqual(measurePeakToPeak(new Float32Array([-1, 0, 2])), { minimum: -1, maximum: 2, peakToPeak: 3 });
});

test("DataView is rejected by numeric conversion and measurement", () => {
  const view = new DataView(new ArrayBuffer(8));
  assert.throws(() => adcCountsToMillivolts(view, { millivoltsPerCount: 0.1 }), /DataView is not supported/);
  assert.throws(() => measurePeakToPeak(view), /DataView is not supported/);
  assert.equal(inspectSampleArray(view).status, "invalid");
});

test("structural inspection reports BigInt typed array as non-finite input, not as valid signal", () => {
  const result = inspectSampleArray(new BigInt64Array([1n, 2n]));
  assert.equal(result.status, "invalid");
  assert.deepEqual(result.findings, ["non_finite_samples"]);
});