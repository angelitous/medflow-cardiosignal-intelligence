function validateSamplingFrequency(samplingFrequencyHz) {
  if (typeof samplingFrequencyHz !== "number" || !Number.isFinite(samplingFrequencyHz) || samplingFrequencyHz <= 0) {
    throw new RangeError("samplingFrequencyHz must be a known positive finite number");
  }
}

export function sampleIndexToSeconds(sampleIndex, samplingFrequencyHz, startTimeSeconds = 0) {
  validateSamplingFrequency(samplingFrequencyHz);
  if (!Number.isSafeInteger(sampleIndex) || sampleIndex < 0) throw new RangeError("sampleIndex must be a non-negative safe integer");
  if (typeof startTimeSeconds !== "number" || !Number.isFinite(startTimeSeconds)) throw new TypeError("startTimeSeconds must be finite");
  return startTimeSeconds + sampleIndex / samplingFrequencyHz;
}

export function createTimeAxis(sampleCount, samplingFrequencyHz, startTimeSeconds = 0) {
  validateSamplingFrequency(samplingFrequencyHz);
  if (!Number.isSafeInteger(sampleCount) || sampleCount < 1) throw new RangeError("sampleCount must be a positive safe integer");
  if (typeof startTimeSeconds !== "number" || !Number.isFinite(startTimeSeconds)) throw new TypeError("startTimeSeconds must be finite");
  return Array.from({ length: sampleCount }, (_, index) => startTimeSeconds + index / samplingFrequencyHz);
}