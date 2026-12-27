export function measurePeakToPeak(samples) {
  if ((!Array.isArray(samples) && !ArrayBuffer.isView(samples)) || samples.length === 0) {
    throw new TypeError("samples must be a non-empty array or typed array");
  }
  let minimum = Infinity;
  let maximum = -Infinity;
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index];
    if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`samples[${index}] must be finite`);
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }
  return Object.freeze({ minimum, maximum, peakToPeak: maximum - minimum });
}