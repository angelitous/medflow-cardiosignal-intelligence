import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseDicomPart10, DicomPart10ParseError, DICOM_TRANSFER_SYNTAX } from "../../src/acquisition/dicom-part10/parser.js";
import { buildDicomWaveformFixture, buildCompleteDicomEcgIodFixture, ECG_WAVEFORM_SOP_CLASS_UIDS, FIXTURE_EXPECTED } from "../fixtures/dicom-waveform-fixture.js";

function expectCode(fn, code) {
  assert.throws(fn, (error) => error instanceof DicomPart10ParseError && error.code === code, `expected parser error ${code}`);
}

test("Part 10 parser reads Explicit VR Little Endian and preserves the waveform value field", () => {
  const bytes = buildDicomWaveformFixture();
  const result = parseDicomPart10(bytes);
  assert.equal(result.fileMeta.transferSyntaxUID, DICOM_TRANSFER_SYNTAX.EXPLICIT_VR_LITTLE_ENDIAN);
  assert.equal(result.dataset.sopClassUID, FIXTURE_EXPECTED.sopClassUID);
  assert.equal(result.dataset.sopInstanceUID, FIXTURE_EXPECTED.sopInstanceUID);
  assert.equal(result.waveformGroups.length, 1);
  assert.equal(result.waveformGroups[0].waveformDataVr, "OW");
  const sampleView = new DataView(result.waveformGroups[0].waveformData.buffer, result.waveformGroups[0].waveformData.byteOffset, result.waveformGroups[0].waveformData.byteLength);
  assert.deepEqual([0, 1, 2].map((index) => sampleView.getInt16(index * 2, true)), [...FIXTURE_EXPECTED.signed16Samples]);
  assert.equal(result.source.sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(result.iodValidation.status, "not_performed");
});

test("Part 10 parser reads Implicit VR Little Endian and resolves the known waveform sequence profile", () => {
  const bytes = buildDicomWaveformFixture({ transferSyntaxUID: DICOM_TRANSFER_SYNTAX.IMPLICIT_VR_LITTLE_ENDIAN });
  const result = parseDicomPart10(bytes);
  assert.equal(result.fileMeta.transferSyntaxName, "Implicit VR Little Endian");
  assert.equal(result.waveformGroups[0].waveformDataVr, "OW");
  assert.equal(result.waveformGroups[0].channelDefinitions[0].channelLabel, "II");
  assert.equal(result.waveformGroups[0].channelDefinitions[0].channelSensitivityUnits.codeValue, "mV");
});

test("Part 10 parser inflates Deflated Explicit VR Little Endian within the configured limit", () => {
  const bytes = buildDicomWaveformFixture({ transferSyntaxUID: DICOM_TRANSFER_SYNTAX.DEFLATED_EXPLICIT_VR_LITTLE_ENDIAN });
  const result = parseDicomPart10(bytes);
  assert.equal(result.fileMeta.transferSyntaxName, "Deflated Explicit VR Little Endian");
  assert.equal(result.dataset.offsetSpace, "inflated_dataset");
  const sampleView = new DataView(result.waveformGroups[0].waveformData.buffer, result.waveformGroups[0].waveformData.byteOffset, result.waveformGroups[0].waveformData.byteLength);
  assert.deepEqual([0, 1, 2].map((index) => sampleView.getInt16(index * 2, true)), [...FIXTURE_EXPECTED.signed16Samples]);
  expectCode(() => parseDicomPart10(bytes, { maxInflatedBytes: 32 }), "DEFLATE_OUTPUT_LIMIT_EXCEEDED");
});

test("undefined-length sequences and items terminate only on their correct delimiters", () => {
  const bytes = buildDicomWaveformFixture({ undefinedSequences: true });
  const result = parseDicomPart10(bytes);
  const sampleView = new DataView(result.waveformGroups[0].waveformData.buffer, result.waveformGroups[0].waveformData.byteOffset, result.waveformGroups[0].waveformData.byteLength);
  assert.deepEqual([0, 1, 2].map((index) => sampleView.getInt16(index * 2, true)), [...FIXTURE_EXPECTED.signed16Samples]);
});

test("8-bit odd sample count preserves value padding separately from waveform samples", () => {
  const bytes = buildDicomWaveformFixture({ bitsAllocated: 8, interpretation: "UB", waveformPaddingValue: 0 });
  const result = parseDicomPart10(bytes);
  assert.equal(result.waveformGroups[0].waveformDataVr, "OB");
  assert.deepEqual([...result.waveformGroups[0].waveformData], [1, 0, 3, 0]);
  assert.equal(result.waveformGroups[0].waveformPaddingValue, 0);
});

test("rejects missing DICM prefix and unsupported encapsulated transfer syntaxes", () => {
  const noMagic = buildDicomWaveformFixture();
  noMagic[128] = 0;
  expectCode(() => parseDicomPart10(noMagic), "MISSING_DICM_PREFIX");
  const compressedSyntax = buildDicomWaveformFixture({ transferSyntaxUID: "1.2.840.10008.1.2.4.50" });
  expectCode(() => parseDicomPart10(compressedSyntax), "UNSUPPORTED_TRANSFER_SYNTAX");
});

test("rejects explicit Waveform Data VR that conflicts with Waveform Bits Allocated", () => {
  const bytes = buildDicomWaveformFixture();
  const tag = Buffer.from([0x00, 0x54, 0x10, 0x10]);
  const index = bytes.indexOf(tag, 132);
  assert.notEqual(index, -1);
  // Change the VR in the exact Waveform Data element header.
  bytes[index + 4] = 0x4f;
  bytes[index + 5] = 0x42;
  expectCode(() => parseDicomPart10(bytes), "WAVEFORM_DATA_VR_MISMATCH");
});

test("rejects truncated element values with a stable typed error", () => {
  const bytes = buildDicomWaveformFixture();
  const tag = Buffer.from([0x00, 0x54, 0x10, 0x10]);
  const index = bytes.indexOf(tag, 132);
  assert.notEqual(index, -1);
  bytes.writeUInt32LE(0x1000, index + 8);
  expectCode(() => parseDicomPart10(bytes), "VALUE_EXCEEDS_DATASET");
});


test("8-bit Implicit VR Waveform Data VR is derived from Waveform Bits Allocated", () => {
  const bytes = buildDicomWaveformFixture({
    transferSyntaxUID: DICOM_TRANSFER_SYNTAX.IMPLICIT_VR_LITTLE_ENDIAN,
    bitsAllocated: 8,
    interpretation: "UB",
  });
  const result = parseDicomPart10(bytes);
  assert.equal(result.waveformGroups[0].waveformDataVr, "OB");
  assert.equal(result.waveformGroups[0].waveformDataVrSource, "selected_from_waveform_bits_allocated_in_implicit_vr");
});

test("parser returns all ECG multiplex groups in sequence order", () => {
  const result = parseDicomPart10(buildDicomWaveformFixture({ groupCount: 2 }));
  assert.equal(result.waveformGroups.length, 2);
  assert.deepEqual(result.waveformGroups.map((group) => group.numberOfWaveformChannels), [1, 1]);
});

test("rejects a non-ECG SOP Class and unsupported Specific Character Set", () => {
  const audio = buildDicomWaveformFixture({ sopClassUID: "1.2.840.10008.5.1.4.1.1.9.4.1" });
  expectCode(() => parseDicomPart10(audio), "UNSUPPORTED_ECG_SOP_CLASS");
  const latin1 = buildDicomWaveformFixture({ specificCharacterSet: "ISO_IR 100" });
  expectCode(() => parseDicomPart10(latin1), "UNSUPPORTED_CHARACTER_SET");
});

test("enforces parser element and nesting limits", () => {
  const bytes = buildDicomWaveformFixture();
  expectCode(() => parseDicomPart10(bytes, { maxElements: 2 }), "ELEMENT_LIMIT_EXCEEDED");
  expectCode(() => parseDicomPart10(bytes, { maxDepth: 1 }), "NESTING_LIMIT_EXCEEDED");
});

test("records a File Meta Group Length mismatch as a diagnostic instead of shifting the dataset boundary", () => {
  const bytes = buildDicomWaveformFixture();
  const original = bytes.readUInt32LE(140);
  bytes.writeUInt32LE(original + 2, 140);
  const result = parseDicomPart10(bytes);
  assert.equal(result.diagnostics[0].code, "FILE_META_GROUP_LENGTH_MISMATCH");
  assert.equal(result.dataset.sopClassUID, FIXTURE_EXPECTED.sopClassUID);
});


test("reads the DICOM Waveform Bits Stored attribute instead of assuming it equals Bits Allocated", () => {
  const result = parseDicomPart10(buildDicomWaveformFixture({ bitsAllocated: 16, bitsStored: 12 }));
  assert.equal(result.waveformGroups[0].waveformBitsAllocated, 16);
  assert.equal(result.waveformGroups[0].waveformBitsStored, 12);
});

test("rejects Waveform Bits Stored values outside the allocated sample width", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ bitsAllocated: 16, bitsStored: 17 })), "INVALID_WAVEFORM_BITS_STORED");
});


test("maps Channel Derivation Description from the normative (003A,020C) tag", () => {
  const result = parseDicomPart10(buildDicomWaveformFixture({ channelDerivationDescription: "Derived from a reference channel" }));
  assert.equal(result.waveformGroups[0].channelDefinitions[0].channelDerivationDescription, "Derived from a reference channel");
});

test("accepts the four explicitly supported ECG Waveform Storage SOP Classes", () => {
  const sopClasses = [
    "1.2.840.10008.5.1.4.1.1.9.1.1",
    "1.2.840.10008.5.1.4.1.1.9.1.2",
    "1.2.840.10008.5.1.4.1.1.9.1.3",
    "1.2.840.10008.5.1.4.1.1.9.1.4",
  ];
  for (const sopClassUID of sopClasses) {
    assert.equal(parseDicomPart10(buildDicomWaveformFixture({ sopClassUID })).dataset.sopClassUID, sopClassUID);
  }
});

test("rejects duplicate data-set tags rather than silently overwriting parsed values", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ duplicateSopClass: true })), "DUPLICATE_ELEMENT_TAG");
});

test("accepts a byte DataView but rejects multi-byte typed-array input containers", () => {
  const bytes = buildDicomWaveformFixture();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(parseDicomPart10(view).waveformGroups.length, 1);
  assert.throws(() => parseDicomPart10(new Uint16Array([1, 2, 3])), /one-byte typed-array view/);
});

test("extracts the actual waveform bytes for all eight linear sample interpretations", () => {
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
    const parsed = parseDicomPart10(buildDicomWaveformFixture({ interpretation, bitsAllocated, waveformSamples }));
    assert.equal(parsed.waveformGroups[0].waveformSampleInterpretation, interpretation);
    const expectedPayloadBytes = 3 * (bitsAllocated / 8);
    assert.equal(parsed.waveformGroups[0].waveformData.byteLength, expectedPayloadBytes + (expectedPayloadBytes % 2));
  }
});


test("rejects odd Value Field lengths in File Meta Information", () => {
  const bytes = buildDicomWaveformFixture();
  const versionTag = Buffer.from([0x02, 0x00, 0x01, 0x00]);
  const index = bytes.indexOf(versionTag, 132);
  assert.notEqual(index, -1);
  bytes.writeUInt32LE(1, index + 8);
  expectCode(() => parseDicomPart10(bytes), "ODD_VALUE_LENGTH");
});


test("rejects multi-valued scalar waveform metadata instead of silently selecting the first value", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ samplingFrequencyValue: "500\\1000" })), "INVALID_VALUE_MULTIPLICITY");
});


test("preserves multiplex and trigger timing values with their DICOM units", () => {
  const result = parseDicomPart10(buildDicomWaveformFixture({
    multiplexGroupTimeOffsetMs: 12.5,
    triggerTimeOffsetMs: -2.25,
    triggerSamplePosition: 2,
    acquisitionTimeSynchronized: "Y",
  }));
  const group = result.waveformGroups[0];
  assert.equal(group.multiplexGroupTimeOffsetMilliseconds, 12.5);
  assert.equal(group.triggerTimeOffsetMilliseconds, -2.25);
  assert.equal(group.triggerSamplePosition, 2);
  assert.equal(result.dataset.acquisitionTimeSynchronized, "Y");
});


test("rejects trigger sample positions outside the one-based waveform sample range", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ sampleCount: 3, triggerSamplePosition: 0 })), "INVALID_TRIGGER_SAMPLE_POSITION");
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ sampleCount: 3, triggerSamplePosition: 4 })), "INVALID_TRIGGER_SAMPLE_POSITION");
});


test("rejects an explicit Waveform Padding Value VR that differs from Waveform Data", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ bitsAllocated: 16, waveformPaddingValue: 0, waveformPaddingVr: "OB" })), "WAVEFORM_PADDING_VR_MISMATCH");
});

test("selects implicit Waveform Padding Value VR from Waveform Bits Allocated", () => {
  const result = parseDicomPart10(buildDicomWaveformFixture({ explicitVr: false, bitsAllocated: 8, interpretation: "UB", waveformPaddingValue: 0 }));
  assert.equal(result.waveformGroups[0].waveformPaddingValue, 0);
});


test("rejects Waveform Data whose Value Field length disagrees with channels, samples and allocation width", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ sampleCount: 4, waveformBytes: Buffer.alloc(6) })), "WAVEFORM_DATA_LENGTH_MISMATCH");
});

test("rejects a non-NULL even-length pad byte after an odd 8-bit Waveform Data payload", () => {
  const bytes = buildDicomWaveformFixture({ bitsAllocated: 8, interpretation: "UB" });
  const tag = Buffer.from([0x00, 0x54, 0x10, 0x10]);
  const index = bytes.indexOf(tag, 132);
  assert.notEqual(index, -1);
  const valueLength = bytes.readUInt32LE(index + 8);
  bytes[index + 12 + valueLength - 1] = 0x7f;
  expectCode(() => parseDicomPart10(bytes), "WAVEFORM_DATA_LENGTH_MISMATCH");
});


test("rejects non-ASCII channel text under the default DICOM character repertoire", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ channelLabelBytes: [[0x49, 0x80]] })), "NON_ASCII_DEFAULT_REPERTOIRE_VALUE");
});

test("rejects malformed UTF-8 in a declared UTF-8 DICOM data set", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ specificCharacterSet: "ISO_IR 192", channelLabelBytes: [[0xc3, 0x28]] })), "INVALID_UTF8_TEXT_VALUE");
});

test("accepts and preserves valid UTF-8 channel labels when ISO_IR 192 is declared", () => {
  const result = parseDicomPart10(buildDicomWaveformFixture({ specificCharacterSet: "ISO_IR 192", channelLabels: ["Canal μ"] }));
  assert.equal(result.waveformGroups[0].channelDefinitions[0].channelLabel, "Canal μ");
});


test("retains an allowlisted device/acquisition provenance envelope without copying patient identity fields", () => {
  const result = parseDicomPart10(buildDicomWaveformFixture({
    deviceProvenance: {
      manufacturer: "Example ECG Instruments", manufacturerModelName: "CardioUnit X",
      deviceSerialNumber: "SN-EXAMPLE-01", softwareVersions: ["4.2", "4.3"],
      acquisitionDateTime: "20261226183000", modality: "ECG", stationName: "ECG-LAB",
    },
    multiplexGroupLabel: "Resting ECG", multiplexGroupUID: "2.25.98765432101234567890", powerlineFrequency: 60,
  }));
  assert.equal(result.dataset.deviceProvenance.manufacturer, "Example ECG Instruments");
  assert.equal(result.dataset.deviceProvenance.manufacturerModelName, "CardioUnit X");
  assert.deepEqual(result.dataset.deviceProvenance.softwareVersions, ["4.2", "4.3"]);
  assert.equal(Object.hasOwn(result.dataset.deviceProvenance, "patientName"), false);
  const group = result.waveformGroups[0];
  assert.equal(group.parsedAttributes["003A0020"].value, "Resting ECG");
  assert.equal(group.parsedAttributes["003A0311"].value, 60);
  assert.equal(group.parsedAttributes["54001010"].value.representation, "binary_value");
});


test("reads Waveform Bits Stored from each Channel Definition Sequence item", () => {
  const result = parseDicomPart10(buildDicomWaveformFixture({
    channelCount: 2,
    bitsStoredByChannel: [12, 8],
    waveformSamples: [-2048, -128, -1, 0, 2047, 127],
  }));
  const group = result.waveformGroups[0];
  assert.equal(group.waveformBitsStored, null);
  assert.deepEqual(group.waveformBitsStoredByChannel, [12, 8]);
  assert.deepEqual(group.channelDefinitions.map((channel) => channel.waveformBitsStored), [12, 8]);
});

test("rejects missing per-channel Waveform Bits Stored", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ omitChannelBitsStored: true })), "MISSING_WAVEFORM_BITS_STORED");
});

test("rejects Waveform Bits Stored incorrectly placed at multiplex-group level", () => {
  expectCode(() => parseDicomPart10(buildDicomWaveformFixture({ misplaceWaveformBitsStoredAtGroupLevel: true })), "WAVEFORM_BITS_STORED_WRONG_SCOPE");
});


test("accepts zero-length Type 2 IS attributes in a mandatory-module ECG instance", () => {
  const bytes = buildCompleteDicomEcgIodFixture({
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS.GENERAL,
  });
  const result = parseDicomPart10(bytes);
  assert.equal(result.dataset.sopClassUID, ECG_WAVEFORM_SOP_CLASS_UIDS.GENERAL);
  assert.equal(result.waveformGroups.length, 1);
});
