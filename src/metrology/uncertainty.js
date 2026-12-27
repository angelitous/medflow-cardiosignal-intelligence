function requireFinite(value, name, { min = -Infinity, exclusiveMin = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`${name} must be finite`);
  if (exclusiveMin ? value <= min : value < min) throw new RangeError(`${name} must be ${exclusiveMin ? ">" : ">="} ${min}`);
}

/**
 * Root-sum-square combination for explicitly independent standard-uncertainty
 * contributions. Correlated inputs must not use this helper.
 */
export function combineIndependentStandardUncertainties(components) {
  if (!Array.isArray(components) || components.length === 0) {
    throw new TypeError("components must be a non-empty array");
  }
  const contributions = components.map((component, index) => {
    if (component === null || typeof component !== "object" || Array.isArray(component)) {
      throw new TypeError(`components[${index}] must be an object`);
    }
    if (typeof component.source !== "string" || component.source.trim() === "") {
      throw new TypeError(`components[${index}].source must be a non-empty string`);
    }
    requireFinite(component.standardUncertainty, `components[${index}].standardUncertainty`, { min: 0 });
    requireFinite(component.sensitivityCoefficient, `components[${index}].sensitivityCoefficient`);
    const contribution = component.standardUncertainty * component.sensitivityCoefficient;
    return Object.freeze({
      source: component.source,
      standard_uncertainty: component.standardUncertainty,
      sensitivity_coefficient: component.sensitivityCoefficient,
      signed_contribution: contribution,
      squared_contribution: contribution ** 2,
    });
  });
  const variance = contributions.reduce((sum, item) => sum + item.squared_contribution, 0);
  return Object.freeze({
    method: "root_sum_square_independent_components",
    assumption: "components_are_mutually_uncorrelated",
    component_count: contributions.length,
    combined_standard_uncertainty: Math.sqrt(variance),
    contributions,
  });
}

/** Apply an explicitly supplied coverage factor; no default k is assumed. */
export function expandStandardUncertainty(standardUncertainty, coverageFactor) {
  requireFinite(standardUncertainty, "standardUncertainty", { min: 0 });
  requireFinite(coverageFactor, "coverageFactor", { min: 0, exclusiveMin: true });
  return Object.freeze({
    standard_uncertainty: standardUncertainty,
    coverage_factor: coverageFactor,
    expanded_uncertainty: standardUncertainty * coverageFactor,
  });
}

/**
 * Compare one observed value with a reference value while carrying their
 * standard uncertainties and an explicitly supplied correlation coefficient.
 * This returns a numerical comparison only: it never returns pass/fail.
 */
export function compareMeasurementToReference({
  referenceValue,
  observedValue,
  referenceStandardUncertainty,
  observedStandardUncertainty,
  correlationCoefficient = 0,
  unit,
}) {
  requireFinite(referenceValue, "referenceValue");
  requireFinite(observedValue, "observedValue");
  requireFinite(referenceStandardUncertainty, "referenceStandardUncertainty", { min: 0 });
  requireFinite(observedStandardUncertainty, "observedStandardUncertainty", { min: 0 });
  requireFinite(correlationCoefficient, "correlationCoefficient", { min: -1 });
  if (correlationCoefficient > 1) throw new RangeError("correlationCoefficient must be between -1 and 1");
  if (typeof unit !== "string" || unit.trim() === "") throw new TypeError("unit must be a non-empty string");

  const error = observedValue - referenceValue;
  const combinedVariance = (referenceStandardUncertainty ** 2)
    + (observedStandardUncertainty ** 2)
    - (2 * correlationCoefficient * referenceStandardUncertainty * observedStandardUncertainty);
  const combinedStandardUncertainty = Math.sqrt(Math.max(0, combinedVariance));

  return Object.freeze({
    comparison_type: "observed_minus_reference",
    unit,
    reference_value: referenceValue,
    observed_value: observedValue,
    signed_error: error,
    absolute_error: Math.abs(error),
    relative_error_percent: referenceValue === 0 ? null : (error / Math.abs(referenceValue)) * 100,
    reference_standard_uncertainty: referenceStandardUncertainty,
    observed_standard_uncertainty: observedStandardUncertainty,
    correlation_coefficient: correlationCoefficient,
    combined_standard_uncertainty: combinedStandardUncertainty,
    normalized_error: combinedStandardUncertainty === 0 ? null : error / combinedStandardUncertainty,
    normalized_error_status: combinedStandardUncertainty === 0 ? "undefined_zero_combined_uncertainty" : "computed",
    decision: "not_assessed",
  });
}

/** Ideal uniform-quantizer estimate only; it does not characterize a physical ADC. */
export function calculateIdealQuantizationStep({ fullScaleSpan, bitDepth }) {
  requireFinite(fullScaleSpan, "fullScaleSpan", { min: 0, exclusiveMin: true });
  if (!Number.isSafeInteger(bitDepth) || bitDepth < 1 || bitDepth > 32) {
    throw new RangeError("bitDepth must be an integer from 1 through 32");
  }
  const codeLevels = 2 ** bitDepth;
  const leastSignificantBit = fullScaleSpan / codeLevels;
  return Object.freeze({
    model: "ideal_uniform_quantizer",
    full_scale_span: fullScaleSpan,
    bit_depth: bitDepth,
    code_levels: codeLevels,
    quantization_step: leastSignificantBit,
    ideal_rounding_error_bound: leastSignificantBit / 2,
    assumptions: ["uniform quantization", "full-scale span covers all code bins", "round-to-nearest quantization"],
    physical_adc_characterization: "not_established",
  });
}