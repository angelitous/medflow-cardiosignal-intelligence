import { assertNumericSequence } from "./sequence.js";

/** Convert ADC counts to mV only when the scale and offset are explicitly known. */
export function adcCountsToMillivolts(samples, { millivoltsPerCount, baselineOffsetCounts = 0 } = {}) {
  assertNumericSequence(samples);
  if (typeof millivoltsPerCount !== "number" || !Number.isFinite(millivoltsPerCount) || millivoltsPerCount <= 0) {
    throw new RangeError("millivoltsPerCount must be a known positive finite number");
  }
  if (typeof baselineOffsetCounts !== "number" || !Number.isFinite(baselineOffsetCounts)) {
    throw new TypeError("baselineOffsetCounts must be a finite number");
  }
  return Array.from(samples, (sample) => (sample - baselineOffsetCounts) * millivoltsPerCount);
}

export function microvoltsToMillivolts(valueMicrovolts) {
  if (typeof valueMicrovolts !== "number" || !Number.isFinite(valueMicrovolts)) {
    throw new TypeError("valueMicrovolts must be a finite number");
  }
  return valueMicrovolts / 1000;
}