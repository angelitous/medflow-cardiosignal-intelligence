import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildDicomWaveformFixture } from "../../../tests/fixtures/dicom-waveform-fixture.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PREFLIGHT = path.join(HERE, "pydicom_iod_preflight.py");
const cases = [
  { id: "core-waveform-baseline", options: { includeChannelSourceSequence: true, channelTimeSkew: 0, deviceProvenance: { modality: "ECG" } }, expectedIssues: [] },
  { id: "missing-file-meta-group-length", options: { omitFileMetaGroupLength: true, includeChannelSourceSequence: true, channelTimeSkew: 0, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["FILE_META_GROUP_LENGTH_MISSING"] },
  { id: "missing-file-meta-version", options: { omitFileMetaVersion: true, includeChannelSourceSequence: true, channelTimeSkew: 0, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["FILE_META_VERSION_MISSING"] },
  { id: "missing-implementation-class-uid", options: { omitImplementationClassUID: true, includeChannelSourceSequence: true, channelTimeSkew: 0, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["IMPLEMENTATION_CLASS_UID_MISSING"] },
  { id: "missing-channel-waveform-bits-stored", options: { omitChannelBitsStored: true, includeChannelSourceSequence: true, channelTimeSkew: 0, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["WAVEFORM_BITS_STORED_MISSING"] },
  { id: "invalid-channel-waveform-bits-stored", options: { bitsStoredByChannel: [0], includeChannelSourceSequence: true, channelTimeSkew: 0, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["WAVEFORM_BITS_STORED_INVALID"] },
  { id: "misplaced-group-waveform-bits-stored", options: { misplaceWaveformBitsStoredAtGroupLevel: true, includeChannelSourceSequence: true, channelTimeSkew: 0, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["WAVEFORM_BITS_STORED_WRONG_SCOPE"] },
  { id: "missing-waveform-originality", options: { omitWaveformOriginality: true, includeChannelSourceSequence: true, channelTimeSkew: 0, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["WAVEFORM_ORIGINALITY_INVALID_OR_MISSING"] },
  { id: "missing-channel-source", options: { includeChannelSourceSequence: false, channelTimeSkew: 0, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["CHANNEL_SOURCE_SEQUENCE_MISSING"] },
  { id: "missing-both-channel-skew-attributes", options: { includeChannelSourceSequence: true, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["CHANNEL_SKEW_MISSING"] },
  { id: "sensitivity-without-units", options: { includeChannelSourceSequence: true, channelTimeSkew: 0, omitChannelSensitivityUnits: true, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["CHANNEL_SENSITIVITY_UNITS_MISSING"] },
  { id: "sensitivity-without-correction-factor", options: { includeChannelSourceSequence: true, channelTimeSkew: 0, omitChannelSensitivityCorrectionFactor: true, deviceProvenance: { modality: "ECG" } }, expectedIssues: ["CHANNEL_SENSITIVITY_CORRECTION_FACTOR_MISSING"] },
  { id: "synchronized-acquisition-without-group-offset", options: { includeChannelSourceSequence: true, channelTimeSkew: 0, acquisitionTimeSynchronized: "Y", deviceProvenance: { modality: "ECG" } }, expectedIssues: ["MULTIPLEX_GROUP_TIME_OFFSET_MISSING"] },
];

function pythonCommand() {
  if (process.env.CARDIOSIGNAL_PYTHON) return { command: process.env.CARDIOSIGNAL_PYTHON, prefix: [] };
  return process.platform === "win32" ? { command: "py", prefix: ["-3"] } : { command: "python3", prefix: [] };
}

function run(command, args, timeout = 60_000) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 12 * 1024 * 1024,
    timeout,
  });
  if (result.error) throw result.error;
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    output: [result.stdout, result.stderr].filter(Boolean).join("\n"),
  };
}

function summarizeFindings(output) {
  return output.split(/\r?\n/).filter((line) => /\b(error|warning|fatal|invalid|missing|failed)\b/i.test(line)).slice(0, 60);
}

async function main() {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "cardiosignal-phase5b-"));
  const python = pythonCommand();
  const records = [];
  try {
    for (const item of cases) {
      const file = path.join(tempRoot, item.id + ".dcm");
      await writeFile(file, buildDicomWaveformFixture(item.options));
      const check = run(python.command, [...python.prefix, PREFLIGHT, file]);
      assert.equal(check.status, 0, item.id + ": pydicom preflight process");
      const preflight = JSON.parse(check.stdout);
      for (const expected of item.expectedIssues) {
        assert.ok(preflight.issue_codes.includes(expected), item.id + ": expected " + expected + "; received " + preflight.issue_codes.join(", "));
      }
      if (item.id === "core-waveform-baseline") {
        assert.deepEqual(preflight.issue_codes, [], "Core Type 1/1C baseline must satisfy the explicit preflight subset.");
      }
      records.push({ id: item.id, path: file, expectedIssues: item.expectedIssues, preflight });
    }

    const toolVersion = run(python.command, [...python.prefix, "-c", "import importlib.metadata as m; print(m.version('dicom3tools')); print(m.version('pydicom'))"]);
    assert.equal(toolVersion.status, 0, "Python tool package versions");
    const versions = toolVersion.stdout.trim().split(/\r?\n/);
    assert.equal(versions[0], "20260927", "Pinned dicom3tools wheel");
    assert.equal(versions[1], "3.0.2", "Pinned pydicom release");

    const dcmtkPackage = run("dpkg-query", ["-W", "-f=" + "$" + "{Version}", "dcmtk"]);
    assert.equal(dcmtkPackage.status, 0, "DCMTK package version query must execute");
    const dcmtkVersion = dcmtkPackage.stdout.trim();
    assert.ok(dcmtkVersion.length > 0, "DCMTK version must be recorded");

    const external = [];
    for (const record of records) {
      const iod = run("dciodvfy", [record.path]);
      assert.ok(iod.output.trim().length > 0 || iod.status === 0, record.id + ": dciodvfy produced no observable result");
      assert.ok(!/Tags out of order|not valid DICOM|wrong transfer syntax|missing SOPInstanceUID/i.test(iod.output),
        record.id + ": dciodvfy reported malformed serialization rather than an IOD finding: " + iod.output.slice(0, 500));
      external.push({
        fixture: record.id,
        tool: "dciodvfy",
        interpretation: "diagnostic_only; dicom3tools 2026-09-27 predates DICOM 2026e and its IOD dictionary may not encode all 2026e requirements",
        exitCode: iod.status,
        findings: summarizeFindings(iod.output),
        note: "Fixtures intentionally omit full IOD modules; findings are recorded and are not a conformant-fixture pass.",
      });
    }

    for (const record of records.filter((item) => ["core-waveform-baseline", "missing-channel-source"].includes(item.id))) {
      const dump = run("dcmdump", ["+P", "003A,0208", record.path]);
      assert.equal(dump.status, 0, record.id + ": DCMTK dcmdump structural read");
      assert.ok(!/Dataset not in ascending tag order/i.test(dump.output), record.id + ": DCMTK detected out-of-order tags.");
      if (record.id === "core-waveform-baseline") {
        assert.match(dump.output, /\\(003a,0208\\)\\s+SQ/i, "DCMTK should display the Channel Source Sequence element in the baseline.");
      } else {
        assert.doesNotMatch(dump.output, /\\(003a,0208\\)\\s+SQ/i, "Missing-source fixture should not contain an encoded Channel Source Sequence element.");
      }
      external.push({
        fixture: record.id,
        tool: "dcmdump",
        exitCode: dump.status,
        output: dump.output.trim().split(/\r?\n/).slice(0, 20),
      });
    }

    const report = {
      status: "PASS",
      scope: "PS3.10 File Meta and PS3.3 C.10.9 core Type 1/1C preflight plus independent tool execution",
      fullIodConformance: "NOT_ESTABLISHED",
      clinicalValidation: "NOT_PERFORMED",
      physicalCalibration: "NOT_PERFORMED",
      versions: { dicom3tools: versions[0], pydicom: versions[1], dcmtk: dcmtkVersion },
      fixtureCount: records.length,
      corePreflightBaseline: "PASS",
      negativeCasesVerified: records.length - 1,
      expectedFindings: records.slice(1).map((record) => ({ id: record.id, expectedIssues: record.expectedIssues })),
      external,
    };
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (process.env.CARDIOSIGNAL_KEEP_PHASE5B_FIXTURES === "1") {
      console.error("Phase 5B fixtures retained at " + tempRoot);
    } else {
      await rm(tempRoot, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error?.stack ?? String(error));
  process.exitCode = 1;
});
