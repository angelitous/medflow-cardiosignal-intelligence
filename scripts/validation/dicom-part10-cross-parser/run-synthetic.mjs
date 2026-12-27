import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { decodeDicomPart10Waveforms } from "../../../src/acquisition/dicom-part10/adapter.js";
import { parseDicomPart10 } from "../../../src/acquisition/dicom-part10/parser.js";
import { buildDicomWaveformFixture } from "../../../tests/fixtures/dicom-waveform-fixture.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PYDICOM_PROBE = path.join(HERE, "pydicom_probe.py");
const TRANSFER_SYNTAXES = [
  "1.2.840.10008.1.2",
  "1.2.840.10008.1.2.1",
  "1.2.840.10008.1.2.1.99",
];
const SOP_CLASSES = [
  "1.2.840.10008.5.1.4.1.1.9.1.1",
  "1.2.840.10008.5.1.4.1.1.9.1.2",
  "1.2.840.10008.5.1.4.1.1.9.1.3",
  "1.2.840.10008.5.1.4.1.1.9.1.4",
];
const INTERPRETATIONS = [
  ["SB", 8, [-1, 0, 127]],
  ["UB", 8, [0, 128, 255]],
  ["SS", 16, [-32768, -1, 32767]],
  ["US", 16, [0, 32768, 65535]],
  ["SL", 32, [-2147483648, -1, 2147483647]],
  ["UL", 32, [0, 2147483648, 4294967295]],
  ["SV", 64, [Number.MIN_SAFE_INTEGER, -1, Number.MAX_SAFE_INTEGER]],
  ["UV", 64, [0, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER]],
];

function createCases() {
  const cases = [];
  for (const sopClassUID of SOP_CLASSES) {
    for (const transferSyntaxUID of TRANSFER_SYNTAXES) {
      for (const [interpretation, bitsAllocated, waveformSamples] of INTERPRETATIONS) {
        const sopIndex = SOP_CLASSES.indexOf(sopClassUID) + 1;
        const syntaxIndex = TRANSFER_SYNTAXES.indexOf(transferSyntaxUID) + 1;
        cases.push({
          id: "sop" + sopIndex + "-ts" + syntaxIndex + "-" + interpretation,
          options: {
            sopClassUID,
            transferSyntaxUID,
            interpretation,
            bitsAllocated,
            waveformSamples,
            includeChannelSourceSequence: true,
            channelTimeSkew: 0,
          },
        });
      }
    }
  }
  cases.push({
    id: "signed-12-stored-in-16-allocated",
    options: {
      transferSyntaxUID: TRANSFER_SYNTAXES[1],
      interpretation: "SS",
      bitsAllocated: 16,
      bitsStored: 12,
      sampleCount: 4,
      waveformSamples: [-2048, -1, 0, 2047],
      includeChannelSourceSequence: true,
      channelTimeSkew: 0,
    },
  });
  cases.push({
    id: "heterogeneous-per-channel-bits-stored",
    options: {
      transferSyntaxUID: TRANSFER_SYNTAXES[1],
      interpretation: "SS",
      bitsAllocated: 16,
      bitsStoredByChannel: [12, 8],
      channelCount: 2,
      sampleCount: 3,
      waveformSamples: [-2048, -128, -1, 0, 2047, 127],
      includeChannelSourceSequence: true,
      channelTimeSkew: 0,
    },
  });
  cases.push({
    id: "two-groups-two-channels",
    options: {
      transferSyntaxUID: TRANSFER_SYNTAXES[1],
      groupCount: 2,
      channelCount: 2,
      sampleCount: 3,
      waveformSamples: [1, 20, -2, 20, 3, 20],
      includeChannelSourceSequence: true,
      channelTimeSkew: 0,
    },
  });
  cases.push({
    id: "eight-bit-even-length-value-padding",
    options: {
      transferSyntaxUID: TRANSFER_SYNTAXES[1],
      interpretation: "UB",
      bitsAllocated: 8,
      waveformSamples: [1, 0, 3],
      waveformPaddingValue: 0,
      includeChannelSourceSequence: true,
      channelTimeSkew: 0,
    },
  });
  return cases;
}

function pythonCommand() {
  const configured = process.env.CARDIOSIGNAL_PYTHON;
  if (configured) return { command: configured, prefixArgs: [] };
  if (process.platform === "win32") return { command: "py", prefixArgs: ["-3"] };
  return { command: "python3", prefixArgs: [] };
}

function assertClose(actual, expected, label) {
  assert.ok(Number.isFinite(actual), label + ": pydicom value is not finite");
  assert.ok(Math.abs(actual - expected) <= 1e-12, label + ": " + actual + " != " + expected);
}

function comparePydicomFile(entry, oracle) {
  const bytes = entry.bytes;
  const parsed = parseDicomPart10(bytes);
  const adapted = decodeDicomPart10Waveforms(bytes);
  const fileSha256 = createHash("sha256").update(bytes).digest("hex");

  assert.equal(parsed.source.sha256, fileSha256, entry.id + ": original file SHA-256");
  assert.equal(oracle.id, entry.id);
  assert.equal(parsed.dataset.sopClassUID, oracle.sop_class_uid, entry.id + ": SOP Class UID");
  assert.equal(parsed.dataset.sopInstanceUID, oracle.sop_instance_uid, entry.id + ": SOP Instance UID");
  assert.equal(parsed.fileMeta.transferSyntaxUID, oracle.transfer_syntax_uid, entry.id + ": Transfer Syntax UID");
  assert.equal(adapted.waveformGroups.length, oracle.groups.length, entry.id + ": group count");

  let comparedSamples = 0;
  for (let groupIndex = 0; groupIndex < oracle.groups.length; groupIndex += 1) {
    const expected = oracle.groups[groupIndex];
    const actual = adapted.waveformGroups[groupIndex];
    assert.equal(expected.index, groupIndex, entry.id + ": pydicom group index");
    assert.equal(actual.numberOfChannels, expected.number_of_channels, entry.id + ": channel count");
    assert.equal(actual.numberOfSamples, expected.number_of_samples, entry.id + ": sample count");
    assertClose(actual.samplingFrequencyHz, expected.sampling_frequency_hz, entry.id + ": sampling frequency");
    assert.equal(actual.waveformBitsAllocated, expected.bits_allocated, entry.id + ": Bits Allocated");
    assert.equal(actual.waveformBitsStored, expected.bits_stored, entry.id + ": common Bits Stored");
    assert.deepEqual(actual.waveformBitsStoredByChannel, expected.bits_stored_by_channel, entry.id + ": per-channel Bits Stored");
    assert.equal(actual.decoded.waveform_sample_interpretation, expected.sample_interpretation, entry.id + ": sample interpretation");
    assert.equal(actual.decoded.waveform_originality, expected.waveform_originality, entry.id + ": waveform originality");
    assert.equal(actual.valueField.byteLength, expected.waveform_data_byte_length, entry.id + ": Waveform Data length");
    assert.equal(actual.valueField.sha256, expected.waveform_data_sha256, entry.id + ": Waveform Data SHA-256");
    assert.equal(actual.decoded.raw_waveform_data_sha256, expected.waveform_data_sha256, entry.id + ": decoder raw SHA-256");

    const pydicomSamplesByChannel = Array.from(
      { length: expected.number_of_channels },
      (_, channelIndex) => expected.samples_by_sample.map((sampleRow) => sampleRow[channelIndex])
    );
    const medflowSamplesByChannel = actual.decoded.channels.map((channel) => [...channel.raw_samples]);
    assert.deepEqual(medflowSamplesByChannel, pydicomSamplesByChannel, entry.id + ": raw sample matrix");
    comparedSamples += expected.number_of_channels * expected.number_of_samples;

    for (let channelIndex = 0; channelIndex < expected.channels.length; channelIndex += 1) {
      const referenceChannel = expected.channels[channelIndex];
      const candidateChannel = actual.decoded.channels[channelIndex].metadata;
      assert.equal(candidateChannel.channelNumber, referenceChannel.channel_number, entry.id + ": channel number " + channelIndex);
      assert.equal(candidateChannel.channelLabel, referenceChannel.channel_label, entry.id + ": channel label " + channelIndex);
      assertClose(candidateChannel.channelSensitivity, referenceChannel.sensitivity, entry.id + ": sensitivity " + channelIndex);
      assertClose(candidateChannel.channelSensitivityCorrectionFactor, referenceChannel.sensitivity_correction_factor, entry.id + ": correction factor " + channelIndex);
      assertClose(candidateChannel.channelBaseline, referenceChannel.baseline, entry.id + ": baseline " + channelIndex);
      assertClose(candidateChannel.channelTimeSkew, referenceChannel.channel_time_skew, entry.id + ": channel time skew " + channelIndex);
      const actualUnits = candidateChannel.channelSensitivityUnits;
      const expectedUnits = referenceChannel.sensitivity_units;
      assert.equal(actualUnits?.codeValue ?? null, expectedUnits?.code_value ?? null, entry.id + ": unit code " + channelIndex);
      assert.equal(actualUnits?.codingSchemeDesignator ?? null, expectedUnits?.coding_scheme_designator ?? null, entry.id + ": unit coding scheme " + channelIndex);
    }
  }
  return { groups: oracle.groups.length, samples: comparedSamples };
}

async function main() {
  const cases = createCases();
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "cardiosignal-phase5-"));
  const manifestEntries = [];
  const sourceEntries = [];
  try {
    for (const item of cases) {
      const bytes = buildDicomWaveformFixture(item.options);
      const filePath = path.join(tempRoot, item.id + ".dcm");
      await writeFile(filePath, bytes);
      manifestEntries.push({ id: item.id, path: filePath });
      sourceEntries.push({ id: item.id, path: filePath, bytes });
    }
    const manifestPath = path.join(tempRoot, "manifest.json");
    await writeFile(manifestPath, JSON.stringify({ manifest_version: 1, files: manifestEntries }), "utf8");

    const python = pythonCommand();
    const probe = spawnSync(python.command, [...python.prefixArgs, PYDICOM_PROBE, manifestPath], {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024,
      timeout: 120_000,
    });
    if (probe.error) throw probe.error;
    if (probe.status !== 0) {
      throw new Error("pydicom probe exited " + probe.status + ": " + (probe.stderr || probe.stdout));
    }
    const report = JSON.parse(probe.stdout);
    assert.equal(report.pydicom_version, "3.0.2", "Pinned pydicom oracle version");
    assert.equal(report.files.length, sourceEntries.length, "pydicom file result count");

    const byId = new Map(report.files.map((entry) => [entry.id, entry]));
    let groupsCompared = 0;
    let samplesCompared = 0;
    for (const entry of sourceEntries) {
      const oracle = byId.get(entry.id);
      assert.ok(oracle, "Missing pydicom result for " + entry.id);
      const totals = comparePydicomFile(entry, oracle);
      groupsCompared += totals.groups;
      samplesCompared += totals.samples;
    }

    console.log(JSON.stringify({
      status: "PASS",
      validation_scope: "synthetic_cross_parser_concordance_only",
      pydicom_version: report.pydicom_version,
      numpy_version: report.numpy_version,
      files_compared: sourceEntries.length,
      multiplex_groups_compared: groupsCompared,
      raw_samples_compared: samplesCompared,
      transfer_syntaxes: TRANSFER_SYNTAXES.length,
      sop_classes: SOP_CLASSES.length,
      linear_sample_interpretations: INTERPRETATIONS.length,
      iod_conformance: "not_performed",
      clinical_validation: "not_performed",
      physical_calibration: "not_performed",
    }, null, 2));
  } finally {
    if (process.env.CARDIOSIGNAL_KEEP_PHASE5_FIXTURES === "1") {
      console.error("Phase 5 fixtures retained at " + tempRoot);
    } else {
      await rm(tempRoot, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error?.stack ?? String(error));
  process.exitCode = 1;
});
