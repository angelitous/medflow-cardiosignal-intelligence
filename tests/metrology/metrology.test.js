import test from "node:test";
import assert from "node:assert/strict";
import { adcCountsToMillivolts, microvoltsToMillivolts } from "../../src/metrology/units.js";
import { createTimeAxis, sampleIndexToSeconds } from "../../src/metrology/timebase.js";
import { generateEcgMorphologyReference, generateSineReference } from "../../src/metrology/reference-signals.js";
import { measurePeakToPeak } from "../../src/metrology/measurements.js";

test("ADC conversion applies explicit scale and baseline without mutating input", () => {
  const raw = [100, 110, 90];
  const converted = adcCountsToMillivolts(raw, { millivoltsPerCount: 0.01, baselineOffsetCounts: 100 });
  assert.deepEqual(converted, [0, 0.1, -0.1]);
  assert.deepEqual(raw, [100, 110, 90]);
});

test("ADC conversion refuses unknown or invalid scale", () => {
  assert.throws(() => adcCountsToMillivolts([0, 1]), /known positive/);
  assert.throws(() => adcCountsToMillivolts([0, 1], { millivoltsPerCount: 0 }), /known positive/);
});

test("microvolt conversion uses exact unit ratio", () => {
  assert.equal(microvoltsToMillivolts(1000), 1);
  assert.equal(microvoltsToMillivolts(-250), -0.25);
});

test("sample index to seconds uses the declared sampling frequency", () => {
  assert.equal(sampleIndexToSeconds(250, 500), 0.5);
  assert.deepEqual(createTimeAxis(3, 2, 10), [10, 10.5, 11]);
});

test("timebase rejects unknown or invalid sampling frequency", () => {
  assert.throws(() => sampleIndexToSeconds(1, null), /known positive/);
  assert.throws(() => createTimeAxis(0, 500), /positive safe integer/);
});

test("sine reference has known peak-to-peak amplitude within sampling tolerance", () => {
  const signal = generateSineReference({
    frequencyHz: 5,
    samplingFrequencyHz: 1000,
    durationSeconds: 1,
    peakAmplitudeMillivolts: 2,
    baselineMillivolts: 0.25,
  });
  const measured = measurePeakToPeak(signal.samples);
  assert.equal(signal.synthetic_only, true);
  assert.ok(Math.abs(measured.peakToPeak - 4) < 1e-9);
  assert.ok(Math.abs(measured.minimum - (-1.75)) < 1e-9);
});

test("sine reference rejects frequencies at or above Nyquist", () => {
  assert.throws(() => generateSineReference({ frequencyHz: 250, samplingFrequencyHz: 500, durationSeconds: 1, peakAmplitudeMillivolts: 1 }), /Nyquist/);
});

test("simplified P-QRS-T fixture is marked synthetic and not clinically valid", () => {
  const fixture = generateEcgMorphologyReference({ samplingFrequencyHz: 500, durationSeconds: 2, heartRateBpm: 60 });
  assert.equal(fixture.synthetic_only, true);
  assert.equal(fixture.clinical_validity, "not_established");
  assert.equal(fixture.samples.length, 1000);
  assert.ok(fixture.samples.some((value) => value > 0.9));
  assert.ok(fixture.samples.some((value) => value < -0.1));
});

test("peak-to-peak measurement rejects empty or non-finite input", () => {
  assert.throws(() => measurePeakToPeak([]), /non-empty/);
  assert.throws(() => measurePeakToPeak([0, Number.NaN]), /finite/);
});