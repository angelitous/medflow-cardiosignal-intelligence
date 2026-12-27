import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateIdealQuantizationStep,
  combineIndependentStandardUncertainties,
  compareMeasurementToReference,
  expandStandardUncertainty,
} from "../../src/metrology/uncertainty.js";

test("independent standard uncertainties combine by root-sum-square with sensitivity coefficients", () => {
  const result = combineIndependentStandardUncertainties([
    { source: "reference instrument", standardUncertainty: 3, sensitivityCoefficient: 1 },
    { source: "readout", standardUncertainty: 4, sensitivityCoefficient: 1 },
  ]);
  assert.equal(result.combined_standard_uncertainty, 5);
  assert.equal(result.assumption, "components_are_mutually_uncorrelated");
});

test("uncertainty budget rejects empty, negative, or underspecified components", () => {
  assert.throws(() => combineIndependentStandardUncertainties([]), /non-empty/);
  assert.throws(() => combineIndependentStandardUncertainties([{ source: "x", standardUncertainty: -1, sensitivityCoefficient: 1 }]), /must be >= 0/);
  assert.throws(() => combineIndependentStandardUncertainties([{ source: "x", standardUncertainty: 1 }]), /sensitivityCoefficient/);
});

test("expanded uncertainty requires an explicit positive coverage factor", () => {
  assert.equal(expandStandardUncertainty(2, 2.5).expanded_uncertainty, 5);
  assert.throws(() => expandStandardUncertainty(2, 0), /coverageFactor/);
});

test("measurement comparison reports error and combined uncertainty without a pass/fail decision", () => {
  const result = compareMeasurementToReference({
    referenceValue: 1,
    observedValue: 1.04,
    referenceStandardUncertainty: 0.03,
    observedStandardUncertainty: 0.02,
    unit: "mV",
  });
  assert.ok(Math.abs(result.signed_error - 0.04) < 1e-12);
  assert.ok(Math.abs(result.combined_standard_uncertainty - Math.sqrt(0.0013)) < 1e-12);
  assert.ok(Math.abs(result.relative_error_percent - 4) < 1e-12);
  assert.equal(result.decision, "not_assessed");
});

test("explicit correlation is included in the combined uncertainty", () => {
  const result = compareMeasurementToReference({
    referenceValue: 2,
    observedValue: 2,
    referenceStandardUncertainty: 0.1,
    observedStandardUncertainty: 0.1,
    correlationCoefficient: 1,
    unit: "mV",
  });
  assert.equal(result.combined_standard_uncertainty, 0);
  assert.equal(result.normalized_error, null);
  assert.equal(result.normalized_error_status, "undefined_zero_combined_uncertainty");
});

test("relative error is undefined when the reference value is zero", () => {
  const result = compareMeasurementToReference({
    referenceValue: 0,
    observedValue: 0.1,
    referenceStandardUncertainty: 0,
    observedStandardUncertainty: 0,
    unit: "mV",
  });
  assert.equal(result.relative_error_percent, null);
});

test("ideal quantization estimate states its assumptions and does not claim ADC characterization", () => {
  const result = calculateIdealQuantizationStep({ fullScaleSpan: 4, bitDepth: 12 });
  assert.equal(result.code_levels, 4096);
  assert.equal(result.quantization_step, 4 / 4096);
  assert.equal(result.ideal_rounding_error_bound, 2 / 4096);
  assert.equal(result.physical_adc_characterization, "not_established");
});