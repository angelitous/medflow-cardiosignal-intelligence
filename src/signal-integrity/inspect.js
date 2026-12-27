/**
 * Structural signal checks only. No clinical quality threshold is applied.
 * Clipping is assessed only when ADC rails are explicitly supplied.
 */
export function inspectSampleArray(samples, { adcMinimum, adcMaximum } = {}) {
  if (!Array.isArray(samples) && !ArrayBuffer.isView(samples)) {
    return Object.freeze({ status: "invalid", findings: ["samples_not_array_like"], sample_count: null, non_finite_count: null, clipped_count: null });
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
  let firstValue;
  let allEqual = true;
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      nonFiniteCount += 1;
      continue;
    }
    if (index === 0) firstValue = value;
    else if (value !== firstValue) allEqual = false;
    if (hasRails && (value <= adcMinimum || value >= adcMaximum)) clippedCount += 1;
  }
  if (nonFiniteCount > 0) findings.push("non_finite_samples");
  if (allEqual && nonFiniteCount === 0) findings.push("constant_signal");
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