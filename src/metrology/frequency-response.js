function requireFinite(value, name, { min = -Infinity, max = Infinity } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`${name} must be finite`);
  if (value < min || value > max) throw new RangeError(`${name} must be between ${min} and ${max}`);
}

function requireCoefficientArray(coefficients) {
  if (!Array.isArray(coefficients) || coefficients.length === 0) {
    throw new TypeError("coefficients must be a non-empty array of finite real numbers");
  }
  coefficients.forEach((value, index) => requireFinite(value, `coefficients[${index}]`));
}

/**
 * Evaluate H(exp(jw)) for a supplied real FIR coefficient sequence.
 * This characterizes a digital FIR filter only; it does not infer a device's
 * unknown analog/digital filter response and does not filter any ECG samples.
 */
export function evaluateFirFrequencyResponse(coefficients, samplingFrequencyHz, frequenciesHz) {
  requireCoefficientArray(coefficients);
  requireFinite(samplingFrequencyHz, "samplingFrequencyHz", { min: Number.MIN_VALUE });
  if (!Array.isArray(frequenciesHz) || frequenciesHz.length === 0) {
    throw new TypeError("frequenciesHz must be a non-empty array");
  }
  const nyquistHz = samplingFrequencyHz / 2;
  const coefficientMagnitudeSum = coefficients.reduce((sum, value) => sum + Math.abs(value), 0);
  const points = frequenciesHz.map((frequencyHz, pointIndex) => {
    requireFinite(frequencyHz, `frequenciesHz[${pointIndex}]`, { min: 0, max: nyquistHz });
    const omega = (2 * Math.PI * frequencyHz) / samplingFrequencyHz;
    let real = 0;
    let imaginary = 0;
    coefficients.forEach((coefficient, index) => {
      real += coefficient * Math.cos(omega * index);
      imaginary -= coefficient * Math.sin(omega * index);
    });
    const rawMagnitude = Math.hypot(real, imaginary);
    const cancellationBound = Number.EPSILON * coefficientMagnitudeSum * 4;
    const magnitude = rawMagnitude <= cancellationBound ? 0 : rawMagnitude;
    return Object.freeze({
      frequency_hz: frequencyHz,
      magnitude,
      magnitude_db: magnitude === 0 ? null : 20 * Math.log10(magnitude),
      phase_radians: Math.atan2(imaginary, real),
      zero_response: magnitude === 0,
    });
  });
  return Object.freeze({
    method: "direct_fir_frequency_response",
    sampling_frequency_hz: samplingFrequencyHz,
    nyquist_frequency_hz: nyquistHz,
    coefficient_count: coefficients.length,
    response: points,
    source: "supplied_fir_coefficients",
    analog_device_response_established: false,
  });
}

/** Group delay for a verified symmetric linear-phase FIR sequence. */
export function inspectSymmetricFirGroupDelay(coefficients, samplingFrequencyHz, { absoluteTolerance = 1e-12 } = {}) {
  requireCoefficientArray(coefficients);
  requireFinite(samplingFrequencyHz, "samplingFrequencyHz", { min: Number.MIN_VALUE });
  requireFinite(absoluteTolerance, "absoluteTolerance", { min: 0 });
  let maximumSymmetryError = 0;
  for (let index = 0; index < Math.floor(coefficients.length / 2); index += 1) {
    maximumSymmetryError = Math.max(maximumSymmetryError, Math.abs(coefficients[index] - coefficients[coefficients.length - 1 - index]));
  }
  const symmetric = maximumSymmetryError <= absoluteTolerance;
  if (!symmetric) {
    return Object.freeze({
      symmetric: false,
      maximum_symmetry_error: maximumSymmetryError,
      absolute_tolerance: absoluteTolerance,
      group_delay_samples: null,
      group_delay_seconds: null,
      group_delay_status: "not_established_non_symmetric_coefficients",
    });
  }
  const groupDelaySamples = (coefficients.length - 1) / 2;
  return Object.freeze({
    symmetric: true,
    maximum_symmetry_error: maximumSymmetryError,
    absolute_tolerance: absoluteTolerance,
    group_delay_samples: groupDelaySamples,
    group_delay_seconds: groupDelaySamples / samplingFrequencyHz,
    group_delay_status: "linear_phase_group_delay_for_nonzero_response_frequencies",
  });
}