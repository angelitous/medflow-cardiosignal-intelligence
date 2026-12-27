import { assertNumericSequence } from "./sequence.js";

export function measurePeakToPeak(samples) {
  assertNumericSequence(samples);
  let minimum = Infinity;
  let maximum = -Infinity;
  for (let index = 0; index < samples.length; index += 1) {
    minimum = Math.min(minimum, samples[index]);
    maximum = Math.max(maximum, samples[index]);
  }
  return Object.freeze({ minimum, maximum, peakToPeak: maximum - minimum });
}