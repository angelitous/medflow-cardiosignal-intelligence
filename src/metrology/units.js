/**
 * Convert ADC counts to millivolts only when the scale is explicitly known.
 * This is a digital unit conversion, not physical calibration of the device.
 */
export function adcCountsToMillivolts(samples, {
  millivoltsPerCount,
  baselineOffsetCounts = 0,
} = {}) {
  if (!Array.isArray(samples) && !ArrayBuffer.isView(samples)) {
    throw new TypeError("samples must be an array or typed array");
  }
  if (samples.length === 0) throw new RangeError("samples must not be empty");
  if (typeof millivoltsPerCount !== "number" || !Number.isFinite(millivoltsPerCount) || millivoltsPerCount <= 0) {
    throw new RangeError("millivoltsPerCount must be a known positive finite number");
  }
  if (typeof baselineOffsetCounts !== "number" || !Number.isFinite(baselineOffsetCounts)) {
    throw new TypeError("baselineOffsetCounts must be a finite number");
  }
  return Array.from(samples, (sample, index) => {
    if (typeof sample !== "number" || !Number.isFinite(sample)) {
      throw new TypeError(`samples[${index}] must be a finite number`);
    }
    return (sample - baselineOffsetCounts) * millivoltsPerCount;
  });
}

export function microvoltsToMillivolts(valueMicrovolts) {
  if (typeof valueMicrovolts !== "number" || !Number.isFinite(valueMicrovolts)) {
    throw new TypeError("valueMicrovolts must be a finite number");
  }
  return valueMicrovolts / 1000;
}