import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { decodeDicomPart10Waveforms } from "../../src/acquisition/dicom-part10/adapter.js";
import { buildDicomWaveformFixture, FIXTURE_EXPECTED } from "../fixtures/dicom-waveform-fixture.js";

test("Part 10 adapter delegates every multiplex group to the Phase 3 value decoder", () => {
  const bytes = buildDicomWaveformFixture();
  const result = decodeDicomPart10Waveforms(bytes);
  assert.equal(result.adapter, "cardiosignal-dicom-part10-waveform-adapter/0.1.0");
  assert.equal(result.source.sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(result.waveformGroups.length, 1);
  const group = result.waveformGroups[0];
  assert.deepEqual(group.decoded.channels[0].raw_samples, [...FIXTURE_EXPECTED.signed16Samples]);
  assert.deepEqual(group.decoded.channels[0].physical_calibration.samples_millivolts, [0.5, -1, 1.5]);
  assert.equal(group.valueField.vr, "OW");
  assert.equal(group.valueField.offsetSpace, "dataset_byte_stream");
  assert.equal(group.valueField.sha256, group.decoded.raw_waveform_data_sha256);
  assert.equal(group.waveformBitsStored, group.waveformBitsAllocated);
  assert.equal(result.iodValidation.status, "not_performed");
  assert.equal(result.clinicalInterpretation.status, "not_performed");
});

test("Part 10 adapter keeps 8-bit DICOM value padding separate from a padding sample", () => {
  const bytes = buildDicomWaveformFixture({ bitsAllocated: 8, interpretation: "UB", waveformPaddingValue: 0 });
  const result = decodeDicomPart10Waveforms(bytes);
  const group = result.waveformGroups[0];
  assert.deepEqual(group.decoded.channels[0].raw_samples, [...FIXTURE_EXPECTED.unsigned8Samples]);
  assert.deepEqual(group.decoded.channels[0].padding_mask, [false, true, false]);
  assert.deepEqual(group.decoded.channels[0].physical_calibration.samples_millivolts, [0.5, null, 1.5]);
  assert.equal(group.decoded.even_length_padding_byte_present, true);
});

test("Part 10 adapter passes actual Waveform Bits Stored metadata to the Phase 3 decoder", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({ bitsAllocated: 16, bitsStored: 12 }));
  const group = result.waveformGroups[0];
  assert.equal(group.waveformBitsAllocated, 16);
  assert.equal(group.waveformBitsStored, 12);
  assert.equal(group.waveformBitsStoredDerivation, "read_from_ChannelDefinitionSequence_items_003A021A_per_channel");
});

test("Part 10 adapter preserves both skew attributes without choosing an alignment offset", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({ channelTimeSkew: 0.002, channelSampleSkew: 1 }));
  const channel = result.waveformGroups[0].decoded.channels[0];
  assert.equal(channel.channel_start_offset_seconds, null);
  assert.equal(channel.channel_start_offset_source, "both_specified_unresolved");
  assert.equal(channel.channel_skew_consistency_status, "not_reconciled");
  assert.equal(channel.channel_time_skew_seconds, 0.002);
  assert.equal(channel.channel_sample_skew_seconds, 0.002);
});


test("Phase 3 decoder accepts correctly sign-extended 12-bit samples in 16-bit allocated words", () => {
  const waveformBytes = Buffer.alloc(6);
  waveformBytes.writeInt16LE(-2048, 0);
  waveformBytes.writeInt16LE(-1, 2);
  waveformBytes.writeInt16LE(2047, 4);
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({ bitsAllocated: 16, bitsStored: 12, waveformBytes }));
  assert.deepEqual(result.waveformGroups[0].decoded.channels[0].raw_samples, [-2048, -1, 2047]);
});

test("Phase 3 decoder rejects samples that were not sign-extended to the stored width", () => {
  const waveformBytes = Buffer.alloc(6);
  waveformBytes.writeUInt16LE(0x0fff, 0); // 12-bit signed -1 incorrectly zero-extended into 16 bits
  waveformBytes.writeInt16LE(0, 2);
  waveformBytes.writeInt16LE(1, 4);
  assert.throws(
    () => decodeDicomPart10Waveforms(buildDicomWaveformFixture({ bitsAllocated: 16, bitsStored: 12, waveformBytes })),
    /outside the 12-bit signed/
  );
});

test("de-interleaves multiple channels in the Part 10 Channel Definition Sequence order", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({ channelCount: 2 }));
  assert.deepEqual(result.waveformGroups[0].decoded.channels[0].raw_samples, [1, -2, 3]);
  assert.deepEqual(result.waveformGroups[0].decoded.channels[1].raw_samples, [20, 20, 20]);
  assert.equal(result.waveformGroups[0].decoded.channels[1].metadata.channelLabel, "CH2");
});

test("adapts every supported linear interpretation through the Phase 3 decoder", () => {
  const cases = [
    ["SB", 8, [-1, 0, 127]],
    ["UB", 8, [0, 128, 255]],
    ["SS", 16, [-1, 0, 1]],
    ["US", 16, [0, 32768, 65535]],
    ["SL", 32, [-2147483648, 0, 2147483647]],
    ["UL", 32, [0, 2147483648, 4294967295]],
    ["SV", 64, [Number.MIN_SAFE_INTEGER, 0, Number.MAX_SAFE_INTEGER]],
    ["UV", 64, [0, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER]],
  ];
  for (const [interpretation, bitsAllocated, waveformSamples] of cases) {
    const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({ interpretation, bitsAllocated, waveformSamples }));
    assert.deepEqual(result.waveformGroups[0].decoded.channels[0].raw_samples, waveformSamples);
  }
});


test("adapter exposes group timing fields without relabeling milliseconds as seconds", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({
    multiplexGroupTimeOffsetMs: 25.5,
    triggerTimeOffsetMs: -1.5,
    triggerSamplePosition: 2,
  }));
  const group = result.waveformGroups[0];
  assert.equal(group.multiplexGroupTimeOffsetMilliseconds, 25.5);
  assert.equal(group.triggerTimeOffsetMilliseconds, -1.5);
  assert.equal(group.triggerSamplePosition, 2);
});


test("adapter exposes device provenance and raw per-tag waveform group metadata", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({
    deviceProvenance: { manufacturer: "Example ECG Instruments", manufacturerModelName: "CardioUnit X", deviceSerialNumber: "SN-EXAMPLE-01" },
    multiplexGroupUID: "2.25.98765432101234567890",
  }));
  assert.equal(result.dataset.deviceProvenance.manufacturer, "Example ECG Instruments");
  assert.equal(result.dataset.deviceProvenance.deviceSerialNumber, "SN-EXAMPLE-01");
  assert.equal(result.waveformGroups[0].parsedAttributes["003A0310"].value, "2.25.98765432101234567890");
});


test("validates heterogeneous Waveform Bits Stored values per decoded channel", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({
    interpretation: "SS",
    bitsAllocated: 16,
    bitsStoredByChannel: [12, 8],
    channelCount: 2,
    sampleCount: 3,
    waveformSamples: [-2048, -128, -1, 0, 2047, 127],
  }));
  const group = result.waveformGroups[0];
  assert.equal(group.waveformBitsStored, null);
  assert.deepEqual(group.waveformBitsStoredByChannel, [12, 8]);
  assert.deepEqual(group.decoded.waveform_bits_stored_by_channel, [12, 8]);
  assert.equal(group.decoded.waveform_bits_stored, null);
  assert.deepEqual(group.decoded.channels.map((channel) => channel.raw_samples), [
    [-2048, -1, 2047],
    [-128, 0, 127],
  ]);
});

test("rejects samples outside the channel-specific Waveform Bits Stored range", () => {
  assert.throws(() => decodeDicomPart10Waveforms(buildDicomWaveformFixture({
    interpretation: "SS",
    bitsAllocated: 16,
    bitsStoredByChannel: [12, 8],
    channelCount: 2,
    sampleCount: 3,
    waveformSamples: [-2048, 128, -1, 0, 2047, 127],
  })), /outside the 8-bit signed Waveform Bits Stored range/);
});

test("Part 10 adapter attaches Channel Status assessment without mutating samples or decoder conversion", () => {
  const bytes = buildDicomWaveformFixture({
    channelStatus: "UNCALIBRATED",
    waveformSamples: [1, -2, 3],
    sensitivity: 0.5,
    sensitivityCorrectionFactor: 1,
    channelBaseline: 0,
  });
  const result = decodeDicomPart10Waveforms(bytes);
  const channel = result.waveformGroups[0].decoded.channels[0];
  const assessment = channel.channel_status_assessment;
  assert.equal(channel.channel_status, "UNCALIBRATED");
  assert.deepEqual(channel.raw_samples, [1, -2, 3]);
  assert.deepEqual(channel.physical_calibration.samples_millivolts, [0.5, -1, 1.5]);
  assert.equal(assessment.channel_disposition, "REQUIRES_REVIEW");
  assert.equal(assessment.metrology_disposition, "UNCALIBRATED_REPORTED");
  assert.equal(assessment.physical_conversion_status, "CONVERSION_APPLIED_FROM_DICOM_METADATA");
  assert.equal(assessment.preservation.physical_calibration_verified, false);
  assert.equal(assessment.preservation.raw_samples, "UNCHANGED");
  assert.deepEqual(channel.temporal_annotations, []);
});

test("Part 10 adapter does not infer OK when optional Channel Status is absent", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture());
  const assessment = result.waveformGroups[0].decoded.channels[0].channel_status_assessment;
  assert.equal(assessment.source_attribute.field_state, "NOT_REPORTED");
  assert.equal(assessment.channel_disposition, "NOT_ASSESSED");
  assert.equal(assessment.metrology_disposition, "DICOM_METADATA_CONVERSION_ONLY");
});
