import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { decodeDicomWaveformMultiplex } from "../../src/acquisition/dicom-waveform/decode.js";

function encode16(values, littleEndian = true) {
  const buffer = new ArrayBuffer(values.length * 2);
  const view = new DataView(buffer);
  values.forEach((value, index) => view.setInt16(index * 2, value, littleEndian));
  return new Uint8Array(buffer);
}

function base(overrides = {}) {
  return {
    waveformData: encode16([1, 10, 2, 20, 3, 30]),
    numberOfWaveformChannels: 2,
    numberOfWaveformSamples: 3,
    samplingFrequencyHz: 500,
    waveformBitsAllocated: 16,
    waveformBitsStored: 16,
    waveformSampleInterpretation: "SS",
    channelDefinitions: [
      { channelLabel: "I", channelSensitivity: 0.001, channelSensitivityUnits: { codeValue: "mV", codingSchemeDesignator: "UCUM" }, channelSensitivityCorrectionFactor: 1, channelBaseline: 0 },
      { channelLabel: "II", channelSensitivity: 0.001, channelSensitivityUnits: { codeValue: "mV", codingSchemeDesignator: "UCUM" }, channelSensitivityCorrectionFactor: 1, channelBaseline: 0 },
    ],
    littleEndian: true,
    ...overrides,
  };
}

test("DICOM sample-major interleaving is de-interleaved into channels in sequence order", () => {
  const result = decodeDicomWaveformMultiplex(base());
  assert.deepEqual(result.channels[0].raw_samples, [1, 2, 3]);
  assert.deepEqual(result.channels[1].raw_samples, [10, 20, 30]);
  assert.equal(result.interleaving, "sample_major_channel_minor");
  assert.equal(result.channels[0].metadata.channelLabel, "I");
});

test("signed 16-bit values decode with explicit little-endian transfer syntax", () => {
  const input = base({ waveformData: encode16([-32768, -1, 0, 32767], true), numberOfWaveformChannels: 1, numberOfWaveformSamples: 4, channelDefinitions: [{}] });
  const result = decodeDicomWaveformMultiplex(input);
  assert.deepEqual(result.channels[0].raw_samples, [-32768, -1, 0, 32767]);
});

test("signed 16-bit values decode with explicit big-endian transfer syntax", () => {
  const input = base({ waveformData: encode16([-1024, 0, 1024], false), numberOfWaveformChannels: 1, numberOfWaveformSamples: 3, channelDefinitions: [{}], littleEndian: false });
  const result = decodeDicomWaveformMultiplex(input);
  assert.deepEqual(result.channels[0].raw_samples, [-1024, 0, 1024]);
});

test("unsigned 16-bit values are supported", () => {
  const bytes = new Uint8Array([0, 0, 255, 255]);
  const result = decodeDicomWaveformMultiplex(base({ waveformData: bytes, numberOfWaveformChannels: 1, numberOfWaveformSamples: 2, waveformSampleInterpretation: "US", channelDefinitions: [{}] }));
  assert.deepEqual(result.channels[0].raw_samples, [0, 65535]);
});

test("signed 8-bit samples are decoded", () => {
  const result = decodeDicomWaveformMultiplex(base({ waveformData: new Int8Array([-128, -1, 0, 127]).buffer, numberOfWaveformChannels: 1, numberOfWaveformSamples: 4, waveformBitsAllocated: 8, waveformBitsStored: 8, waveformSampleInterpretation: "SB", channelDefinitions: [{}] }));
  assert.deepEqual(result.channels[0].raw_samples, [-128, -1, 0, 127]);
});

test("32-bit signed samples are decoded", () => {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setInt32(0, -2147483648, true);
  view.setInt32(4, 2147483647, true);
  const result = decodeDicomWaveformMultiplex(base({ waveformData: buffer, numberOfWaveformChannels: 1, numberOfWaveformSamples: 2, waveformBitsAllocated: 32, waveformBitsStored: 32, waveformSampleInterpretation: "SL", channelDefinitions: [{}] }));
  assert.deepEqual(result.channels[0].raw_samples, [-2147483648, 2147483647]);
});

test("sub-word signed samples must be sign-extended per DICOM rule", () => {
  const result = decodeDicomWaveformMultiplex(base({ waveformData: encode16([-2048, -1, 0, 2047]), numberOfWaveformChannels: 1, numberOfWaveformSamples: 4, waveformBitsStored: 12, channelDefinitions: [{}] }));
  assert.deepEqual(result.channels[0].raw_samples, [-2048, -1, 0, 2047]);
});

test("sub-word unsigned samples enforce the declared stored range", () => {
  assert.throws(() => decodeDicomWaveformMultiplex(base({ waveformData: encode16([0, 4095, 4096]), numberOfWaveformChannels: 1, numberOfWaveformSamples: 3, waveformBitsStored: 12, waveformSampleInterpretation: "US", channelDefinitions: [{}] })), /outside the 12-bit unsigned/);
});

test("physical values apply sensitivity, correction factor, baseline and UCUM conversion", () => {
  const input = base({
    waveformData: encode16([-2, 0, 2]),
    numberOfWaveformChannels: 1,
    numberOfWaveformSamples: 3,
    channelDefinitions: [{ channelSensitivity: 0.5, channelSensitivityUnits: { codeValue: "mV", codingSchemeDesignator: "UCUM" }, channelSensitivityCorrectionFactor: 2, channelBaseline: 0.25 }],
  });
  const channel = decodeDicomWaveformMultiplex(input).channels[0];
  assert.equal(channel.physical_calibration.status, "converted_from_dicom_channel_calibration_metadata");
  assert.deepEqual(channel.physical_calibration.samples_millivolts, [-1.75, 0.25, 2.25]);
});

test("UCUM microvolt sensitivity is converted to millivolts", () => {
  const input = base({ waveformData: encode16([1000, -500]), numberOfWaveformChannels: 1, numberOfWaveformSamples: 2, channelDefinitions: [{ channelSensitivity: 1, channelSensitivityUnits: { codeValue: "uV", codingSchemeDesignator: "UCUM" }, channelSensitivityCorrectionFactor: 1, channelBaseline: 0 }] });
  assert.deepEqual(decodeDicomWaveformMultiplex(input).channels[0].physical_calibration.samples_millivolts, [1, -0.5]);
});

test("unsupported or non-UCUM units preserve raw values and abstain from physical conversion", () => {
  const input = base({ channelDefinitions: [{ channelSensitivity: 1, channelSensitivityUnits: { codeValue: "uV", codingSchemeDesignator: "99LOCAL" }, channelSensitivityCorrectionFactor: 1, channelBaseline: 0 }, {}] });
  const channels = decodeDicomWaveformMultiplex(input).channels;
  assert.equal(channels[0].physical_calibration.status, "unavailable_unsupported_unit");
  assert.equal(channels[1].physical_calibration.status, "unavailable_incomplete_metadata");
  assert.deepEqual(channels[0].raw_samples, [1, 2, 3]);
});

test("DICOM waveform padding value is preserved as a per-channel mask", () => {
  const result = decodeDicomWaveformMultiplex(base({ waveformPaddingValue: -32768, waveformData: encode16([-32768, 2, 3, -32768, 4, 5]) }));
  assert.deepEqual(result.channels[0].padding_mask, [true, false, false]);
  assert.deepEqual(result.channels[1].padding_mask, [false, true, false]);
  assert.equal(result.waveform_padding_value, -32768);
});

test("channel skew is preserved but not automatically resampled", () => {
  const result = decodeDicomWaveformMultiplex(base({ channelDefinitions: [{ channelSampleSkew: 0.5 }, { channelTimeSkew: 0.002, channelOffset: -0.001 }] }));
  assert.equal(result.channels[0].channel_start_offset_seconds, 0.001);
  assert.equal(result.channels[0].channel_start_offset_source, "ChannelSampleSkew");
  assert.equal(result.channels[1].channel_start_offset_seconds, 0.002);
  assert.equal(result.channels[1].channel_offset_seconds, -0.001);
  assert.equal(result.time_alignment_policy, "skew_and_offset_are_preserved_no_resampling_or_alignment_applied");
});

test("channel status and filter metadata are preserved as supplied", () => {
  const result = decodeDicomWaveformMultiplex(base({ channelDefinitions: [{ channelStatus: ["QUESTIONABLE"], filterLowFrequency: 0.05, filterHighFrequency: 150, notchFilterFrequency: 60 }, {}] }));
  assert.deepEqual(result.channels[0].metadata.channelStatus, ["QUESTIONABLE"]);
  assert.equal(result.channels[0].metadata.filterLowFrequency, 0.05);
  assert.equal(result.channels[0].metadata.filterHighFrequency, 150);
  assert.equal(result.channels[0].metadata.notchFilterFrequency, 60);
});

test("raw waveform data receives a stable SHA-256 digest", () => {
  const input = base();
  const result = decodeDicomWaveformMultiplex(input);
  const expected = createHash("sha256").update(input.waveformData).digest("hex");
  assert.equal(result.raw_waveform_data_sha256, expected);
});

test("odd-byte 8-bit waveform permits one DICOM even-length zero pad byte", () => {
  const result = decodeDicomWaveformMultiplex(base({ waveformData: new Uint8Array([1, 2, 3, 0]), numberOfWaveformChannels: 1, numberOfWaveformSamples: 3, waveformBitsAllocated: 8, waveformBitsStored: 8, waveformSampleInterpretation: "UB", channelDefinitions: [{}] }));
  assert.deepEqual(result.channels[0].raw_samples, [1, 2, 3]);
  assert.equal(result.even_length_padding_byte_present, true);
});

test("incorrect byte length and non-zero trailing pad are rejected", () => {
  assert.throws(() => decodeDicomWaveformMultiplex(base({ waveformData: new Uint8Array([1, 2, 3]), numberOfWaveformChannels: 1, numberOfWaveformSamples: 3, waveformBitsAllocated: 16, waveformBitsStored: 16, channelDefinitions: [{}] })), /byte length mismatch/);
  assert.throws(() => decodeDicomWaveformMultiplex(base({ waveformData: new Uint8Array([1, 2, 3, 1]), numberOfWaveformChannels: 1, numberOfWaveformSamples: 3, waveformBitsAllocated: 8, waveformBitsStored: 8, waveformSampleInterpretation: "UB", channelDefinitions: [{}] })), /byte length mismatch/);
});

test("decoder refuses companded A-law and mu-law without a dedicated implementation", () => {
  for (const sampleInterpretation of ["AB", "MB"]) {
    assert.throws(() => decodeDicomWaveformMultiplex(base({ waveformData: new Uint8Array([1, 2]), numberOfWaveformChannels: 1, numberOfWaveformSamples: 2, waveformBitsAllocated: 8, waveformBitsStored: 8, waveformSampleInterpretation: sampleInterpretation, channelDefinitions: [{}] })), /dedicated decoder/);
  }
});

test("decoder requires explicit transfer syntax endianness and matching channel definitions", () => {
  assert.throws(() => decodeDicomWaveformMultiplex(base({ littleEndian: undefined })), /explicitly supplied/);
  assert.throws(() => decodeDicomWaveformMultiplex(base({ channelDefinitions: [{}] })), /length must equal/);
});

test("decoder rejects a 64-bit value that cannot be represented exactly by JavaScript Number", () => {
  const buffer = new ArrayBuffer(8);
  new DataView(buffer).setBigInt64(0, 9007199254740993n, true);
  assert.throws(() => decodeDicomWaveformMultiplex(base({ waveformData: buffer, numberOfWaveformChannels: 1, numberOfWaveformSamples: 1, waveformBitsAllocated: 64, waveformBitsStored: 64, waveformSampleInterpretation: "SV", channelDefinitions: [{}] })), /safe integer precision/);
});


test("waveform padding samples are null in calibrated physical values", () => {
  const input = base({
    waveformData: encode16([-32768, 100, 200]),
    numberOfWaveformChannels: 1,
    numberOfWaveformSamples: 3,
    waveformPaddingValue: -32768,
    channelDefinitions: [{ channelSensitivity: 0.01, channelSensitivityUnits: { codeValue: "mV", codingSchemeDesignator: "UCUM" }, channelSensitivityCorrectionFactor: 1, channelBaseline: 0 }],
  });
  const channel = decodeDicomWaveformMultiplex(input).channels[0];
  assert.deepEqual(channel.padding_mask, [true, false, false]);
  assert.deepEqual(channel.physical_calibration.samples_millivolts, [null, 1, 2]);
});

test("both declared channel skew attributes are preserved without silent precedence", () => {
  const result = decodeDicomWaveformMultiplex(base({ channelDefinitions: [{ channelTimeSkew: 0.001, channelSampleSkew: 0.5 }, {}] }));
  const channel = result.channels[0];
  assert.equal(channel.channel_start_offset_seconds, null);
  assert.equal(channel.channel_start_offset_source, "both_specified_unresolved");
  assert.equal(channel.channel_skew_consistency_status, "not_reconciled");
  assert.equal(channel.channel_time_skew_seconds, 0.001);
  assert.equal(channel.channel_sample_skew_seconds, 0.001);
  assert.equal(channel.declared_channel_sample_skew, 0.5);
  assert.equal(channel.declared_channel_time_skew_seconds, 0.001);
});

test("invalid waveform originality is rejected", () => {
  assert.throws(() => decodeDicomWaveformMultiplex(base({ waveformOriginality: "ESTIMATED" })), /waveformOriginality/);
});

test("multi-byte typed-array views are rejected instead of being reinterpreted as host memory bytes", () => {
  assert.throws(() => decodeDicomWaveformMultiplex(base({ waveformData: new Int16Array([1, 2, 3]) })), /one-byte typed-array view/);
  assert.throws(() => decodeDicomWaveformMultiplex(base({ waveformData: new Float32Array([1, 2, 3]) })), /one-byte typed-array view/);
});

test("one-byte typed-array views remain valid byte containers", () => {
  const bytes = encode16([7, 8]);
  const byteView = new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result = decodeDicomWaveformMultiplex(base({
    waveformData: byteView,
    numberOfWaveformChannels: 1,
    numberOfWaveformSamples: 2,
    channelDefinitions: [{}],
  }));
  assert.deepEqual(result.channels[0].raw_samples, [7, 8]);
});


test("all enumerable parsed channel attributes and nested provenance sequences are retained", () => {
  const channelDefinition = {
    sourceWaveformSequence: [{ referencedSOPInstanceUID: "1.2.3" }],
    channelDerivationDescription: "derived for test fixture",
    filterLowFrequencyCharacteristics: [{ lowFrequency: 0.05 }],
    filterHighFrequencyCharacteristics: [{ highFrequency: 150 }],
    notchFilterCharacteristics: [{ frequency: 60 }],
    channelImpedanceSequence: [{ impedance: 250 }],
  };
  const result = decodeDicomWaveformMultiplex(base({ channelDefinitions: [channelDefinition, {}] }));
  assert.deepEqual(result.channels[0].metadata, channelDefinition);
  assert.equal(result.channels[0].metadata.sourceWaveformSequence[0].referencedSOPInstanceUID, "1.2.3");
});

test("unsigned 32-bit boundary values decode exactly", () => {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setUint32(0, 0, true);
  view.setUint32(4, 0xffffffff, true);
  const result = decodeDicomWaveformMultiplex(base({
    waveformData: buffer,
    numberOfWaveformChannels: 1,
    numberOfWaveformSamples: 2,
    waveformBitsAllocated: 32,
    waveformBitsStored: 32,
    waveformSampleInterpretation: "UL",
    channelDefinitions: [{}],
  }));
  assert.deepEqual(result.channels[0].raw_samples, [0, 4294967295]);
});

test("signed and unsigned 64-bit safe-integer boundaries decode without precision loss", () => {
  const signedBuffer = new ArrayBuffer(8);
  new DataView(signedBuffer).setBigInt64(0, BigInt(Number.MIN_SAFE_INTEGER), true);
  const signed = decodeDicomWaveformMultiplex(base({
    waveformData: signedBuffer,
    numberOfWaveformChannels: 1,
    numberOfWaveformSamples: 1,
    waveformBitsAllocated: 64,
    waveformBitsStored: 64,
    waveformSampleInterpretation: "SV",
    channelDefinitions: [{}],
  }));
  assert.deepEqual(signed.channels[0].raw_samples, [Number.MIN_SAFE_INTEGER]);

  const unsignedBuffer = new ArrayBuffer(8);
  new DataView(unsignedBuffer).setBigUint64(0, BigInt(Number.MAX_SAFE_INTEGER), true);
  const unsigned = decodeDicomWaveformMultiplex(base({
    waveformData: unsignedBuffer,
    numberOfWaveformChannels: 1,
    numberOfWaveformSamples: 1,
    waveformBitsAllocated: 64,
    waveformBitsStored: 64,
    waveformSampleInterpretation: "UV",
    channelDefinitions: [{}],
  }));
  assert.deepEqual(unsigned.channels[0].raw_samples, [Number.MAX_SAFE_INTEGER]);
});

test("null waveform padding is treated as absent and out-of-range padding is rejected", () => {
  const withoutPadding = decodeDicomWaveformMultiplex(base({ waveformPaddingValue: null }));
  assert.equal(withoutPadding.channels[0].padding_mask, null);
  assert.throws(() => decodeDicomWaveformMultiplex(base({ waveformPaddingValue: 32768 })), /outside the 16-bit signed/);
});
