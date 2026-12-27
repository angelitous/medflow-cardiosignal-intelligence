import { isNumericSequence } from "../metrology/sequence.js";

/** Structural signal checks only. They do not establish clinical quality. */
export function inspectSampleArray(samples, { adcMinimum, adcMaximum } = {}) {
  if (!isNumericSequence(samples)) {
    return Object.freeze({ status: "invalid", findings: ["samples_not_supported_array_like"], sample_count: null, non_finite_count: null, clipped_count: null });
  }
  if (samples.length === 0) {
    return Object.freeze({ status: "invalid", findings: ["empty_signal"], sample_count: 0, non_finite_count: 0, clipped_count: 0 });
  }
  const hasRails = adcMinimum !== undefined || adcMaximum !== undefined;
  if (hasRails && (typeof adcMinimum !== "number" || !Number.isFinite(adcMinimum) || typeof adcMaximum !== "number" || !Number.isFinite(adcMaximum) || adcMinimum >= adcMaximum)) {
    throw new RangeError("adcMinimum and adcMaximum must be finite ordered ADC rail values");
  }
  const findings = [];
  let nonFiniteCount = 0;
  let clippedCount = 0;
  let firstFiniteValue;
  let allFiniteValuesEqual = true;
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      nonFiniteCount += 1;
      continue;
    }
    if (firstFiniteValue === undefined) firstFiniteValue = value;
    else if (value !== firstFiniteValue) allFiniteValuesEqual = false;
    if (hasRails && (value <= adcMinimum || value >= adcMaximum)) clippedCount += 1;
  }
  if (nonFiniteCount > 0) findings.push("non_finite_samples");
  if (allFiniteValuesEqual && nonFiniteCount === 0) findings.push("constant_signal");
  if (clippedCount > 0) findings.push("adc_rail_contact");
  return Object.freeze({
    status: nonFiniteCount > 0 ? "invalid" : findings.length > 0 ? "requires_review" : "valid",
    findings,
    sample_count: samples.length,
    non_finite_count: nonFiniteCount,
    clipped_count: hasRails ? clippedCount : null,
    rail_detection_performed: hasRails,
  });
}