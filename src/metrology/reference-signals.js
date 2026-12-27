function requirePositiveFinite(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number`);
  }
}

/** Generate a deterministic sine reference. Synthetic engineering fixture only. */
export function generateSineReference({
  frequencyHz,
  samplingFrequencyHz,
  durationSeconds,
  peakAmplitudeMillivolts,
  baselineMillivolts = 0,
  phaseRadians = 0,
}) {
  requirePositiveFinite(frequencyHz, "frequencyHz");
  requirePositiveFinite(samplingFrequencyHz, "samplingFrequencyHz");
  requirePositiveFinite(durationSeconds, "durationSeconds");
  requirePositiveFinite(peakAmplitudeMillivolts, "peakAmplitudeMillivolts");
  if (frequencyHz >= samplingFrequencyHz / 2) throw new RangeError("frequencyHz must be below the Nyquist frequency");
  if (typeof baselineMillivolts !== "number" || !Number.isFinite(baselineMillivolts)) throw new TypeError("baselineMillivolts must be finite");
  if (typeof phaseRadians !== "number" || !Number.isFinite(phaseRadians)) throw new TypeError("phaseRadians must be finite");
  const sampleCount = Math.floor(durationSeconds * samplingFrequencyHz);
  if (sampleCount < 2) throw new RangeError("durationSeconds must produce at least two samples");
  const samples = Array.from({ length: sampleCount }, (_, index) => (
    baselineMillivolts + peakAmplitudeMillivolts * Math.sin(2 * Math.PI * frequencyHz * index / samplingFrequencyHz + phaseRadians)
  ));
  return Object.freeze({
    synthetic_only: true,
    signal_type: "sine_reference",
    unit: "mV",
    frequency_hz: frequencyHz,
    sampling_frequency_hz: samplingFrequencyHz,
    duration_seconds: sampleCount / samplingFrequencyHz,
    peak_amplitude_millivolts: peakAmplitudeMillivolts,
    baseline_millivolts: baselineMillivolts,
    samples,
  });
}

function gaussian(time, center, sigma, amplitude) {
  const z = (time - center) / sigma;
  return amplitude * Math.exp(-0.5 * z * z);
}

/**
 * Generate a deliberately simplified synthetic P-QRS-T morphology fixture.
 * It is not a physiological simulator, diagnostic reference, or clinical ECG.
 */
export function generateEcgMorphologyReference({
  samplingFrequencyHz = 500,
  durationSeconds = 2,
  heartRateBpm = 60,
} = {}) {
  requirePositiveFinite(samplingFrequencyHz, "samplingFrequencyHz");
  requirePositiveFinite(durationSeconds, "durationSeconds");
  requirePositiveFinite(heartRateBpm, "heartRateBpm");
  const periodSeconds = 60 / heartRateBpm;
  const sampleCount = Math.floor(durationSeconds * samplingFrequencyHz);
  if (sampleCount < 2) throw new RangeError("durationSeconds must produce at least two samples");
  const samples = Array.from({ length: sampleCount }, (_, index) => {
    const time = index / samplingFrequencyHz;
    const beatTime = time % periodSeconds;
    return (
      gaussian(beatTime, 0.16 * periodSeconds, 0.025 * periodSeconds, 0.12) +
      gaussian(beatTime, 0.34 * periodSeconds, 0.010 * periodSeconds, -0.15) +
      gaussian(beatTime, 0.37 * periodSeconds, 0.012 * periodSeconds, 1.00) +
      gaussian(beatTime, 0.40 * periodSeconds, 0.014 * periodSeconds, -0.25) +
      gaussian(beatTime, 0.62 * periodSeconds, 0.055 * periodSeconds, 0.30)
    );
  });
  return Object.freeze({
    synthetic_only: true,
    signal_type: "simplified_ecg_morphology_fixture",
    clinical_validity: "not_established",
    unit: "mV",
    sampling_frequency_hz: samplingFrequencyHz,
    duration_seconds: sampleCount / samplingFrequencyHz,
    heart_rate_bpm_parameter: heartRateBpm,
    samples,
  });
}