import test from "node:test";
import assert from "node:assert/strict";
import { evaluateFirFrequencyResponse, inspectSymmetricFirGroupDelay } from "../../src/metrology/frequency-response.js";

test("identity FIR has unity gain and zero phase at evaluated frequencies", () => {
  const result = evaluateFirFrequencyResponse([1], 500, [0, 10, 100, 250]);
  for (const point of result.response) {
    assert.equal(point.magnitude, 1);
    assert.equal(point.magnitude_db, 0);
    assert.equal(point.phase_radians, 0);
  }
});

test("two-tap moving average has unity DC gain and a Nyquist zero", () => {
  const result = evaluateFirFrequencyResponse([0.5, 0.5], 500, [0, 250]);
  assert.equal(result.response[0].magnitude, 1);
  assert.equal(result.response[1].magnitude, 0);
  assert.equal(result.response[1].magnitude_db, null);
  assert.equal(result.response[1].zero_response, true);
});

test("FIR response rejects out-of-band frequencies and invalid coefficients", () => {
  assert.throws(() => evaluateFirFrequencyResponse([1], 500, [251]), /between 0 and 250/);
  assert.throws(() => evaluateFirFrequencyResponse([1, Number.NaN], 500, [10]), /coefficients\[1\]/);
});

test("symmetric FIR group delay is derived from coefficient symmetry", () => {
  const result = inspectSymmetricFirGroupDelay([0.25, 0.5, 0.25], 500);
  assert.equal(result.symmetric, true);
  assert.equal(result.group_delay_samples, 1);
  assert.equal(result.group_delay_seconds, 0.002);
});

test("asymmetric FIR does not receive an invented linear-phase group delay", () => {
  const result = inspectSymmetricFirGroupDelay([0.1, 0.2, 0.7], 500);
  assert.equal(result.symmetric, false);
  assert.equal(result.group_delay_samples, null);
});