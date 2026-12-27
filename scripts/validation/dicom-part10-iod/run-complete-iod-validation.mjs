import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { decodeDicomPart10Waveforms } from "../../../src/acquisition/dicom-part10/adapter.js";
import {
  buildCompleteDicomEcgIodFixture,
  ECG_WAVEFORM_SOP_CLASS_UIDS,
} from "../../../tests/fixtures/dicom-waveform-fixture.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PREFLIGHT = path.join(HERE, "sop_class_iod_preflight.py");

const STANDARD_12_LEAD_SOURCES = [
  ["2:1", "Lead I"],
  ["2:2", "Lead II"],
  ["2:61", "Lead III"],
  ["2:62", "aVR, augmented voltage, right"],
  ["2:63", "aVL, augmented voltage, left"],
  ["2:64", "aVF, augmented voltage, foot"],
  ["2:3", "Lead V1"],
  ["2:4", "Lead V2"],
  ["2:5", "Lead V3"],
  ["2:6", "Lead V4"],
  ["2:7", "Lead V5"],
  ["2:8", "Lead V6"],
];

const positiveCases = [
  {
    id: "12-lead",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"],
    options: { channelCount: 12 },
  },
  {
    id: "general-ecg",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS.GENERAL,
    options: {},
  },
  {
    id: "ambulatory-ecg",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS.AMBULATORY,
    options: {},
  },
  {
    id: "general-32-bit-ecg",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS.GENERAL_32_BIT,
    options: {},
  },
];

const negativeCases = [
  {
    id: "12-lead-too-many-groups",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"],
    options: { groupCount: 6 },
    expectedIssues: ["WAVEFORM_GROUP_COUNT_INVALID"],
  },
  {
    id: "12-lead-too-many-channels",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"],
    options: { channelCount: 14 },
    expectedIssues: ["WAVEFORM_CHANNEL_COUNT_INVALID", "TOTAL_WAVEFORM_CHANNEL_COUNT_INVALID"],
  },
  {
    id: "12-lead-invalid-cid-3001-source",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"],
    options: {
      channelSourceCodeValues: ["2:999"],
      channelSourceCodeMeanings: ["Unsupported ECG lead"],
    },
    expectedIssues: ["CHANNEL_SOURCE_NOT_IN_CID_3001_TEST_SUBSET"],
  },
  {
    id: "12-lead-cid-3001-code-meaning-mismatch",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"],
    options: {
      channelSourceCodeValues: ["2:1"],
      channelSourceCodeMeanings: ["Lead II"],
    },
    expectedIssues: ["CHANNEL_SOURCE_CODE_MEANING_MISMATCH"],
  },
  {
    id: "general-ecg-too-many-channels",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS.GENERAL,
    options: { channelCount: 25 },
    expectedIssues: ["WAVEFORM_CHANNEL_COUNT_INVALID", "TOTAL_WAVEFORM_CHANNEL_COUNT_INVALID"],
  },
  {
    id: "ambulatory-ecg-more-than-one-group",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS.AMBULATORY,
    options: { groupCount: 2 },
    expectedIssues: ["WAVEFORM_GROUP_COUNT_INVALID"],
  },
  {
    id: "general-32-bit-invalid-sample-interpretation",
    sopClassUID: ECG_WAVEFORM_SOP_CLASS_UIDS.GENERAL_32_BIT,
    options: { interpretation: "US", bitsAllocated: 16, bitsStored: 16 },
    expectedIssues: ["WAVEFORM_SAMPLE_INTERPRETATION_INVALID"],
  },
];

function pythonCommand() {
  if (process.env.CARDIOSIGNAL_PYTHON) return { command: process.env.CARDIOSIGNAL_PYTHON, prefix: [] };
  return process.platform === "win32" ? { command: "py", prefix: ["-3"] } : { command: "python3", prefix: [] };
}

function run(command, args, timeout = 60_000) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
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

function errorFindings(output) {
  return output.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^Error\s*-/i.test(line));
}

const KNOWN_2026E_DICTIONARY_MISMATCH = new Map([
  [
    "ambulatory-ecg",
    "Error - Missing attribute Type 2 Required Element=<AcquisitionContextSequence> Module=<AcquisitionContext>",
  ],
  [
    "general-32-bit-ecg",
    "Error - Information Object Not found",
  ],
]);

function classifyExternalErrors(fixtureId, errors) {
  const knownFinding = KNOWN_2026E_DICTIONARY_MISMATCH.get(fixtureId);
  const knownEditionMismatchFindings = knownFinding && errors.includes(knownFinding)
    ? [knownFinding]
    : [];
  const unexpectedErrorFindings = errors.filter((line) => !knownEditionMismatchFindings.includes(line));
  return { knownEditionMismatchFindings, unexpectedErrorFindings };
}

function summaryFindings(output) {
  return output.split(/\r?\n/).filter((line) => /\b(error|warning|fatal|invalid|missing|failed)\b/i.test(line)).slice(0, 80);
}

async function validateWithPreflight(python, file) {
  const result = run(python.command, [...python.prefix, PREFLIGHT, file]);
  assert.equal(result.status, 0, path.basename(file) + ": SOP Class IOD preflight process");
  return JSON.parse(result.stdout);
}

async function main() {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "cardiosignal-phase5c-"));
  const python = pythonCommand();
  const external = [];
  const positive = [];
  const negative = [];

  try {
    const packageVersions = run(python.command, [
      ...python.prefix,
      "-c",
      "import importlib.metadata as m; print(m.version('dicom3tools')); print(m.version('pydicom'))",
    ]);
    assert.equal(packageVersions.status, 0, "Independent validation tool versions");
    const [dicom3toolsVersion, pydicomVersion] = packageVersions.stdout.trim().split(/\r?\n/);
    assert.equal(dicom3toolsVersion, "20260927", "Pinned dicom3tools wheel");
    assert.equal(pydicomVersion, "3.0.2", "Pinned pydicom release");

    for (const item of positiveCases) {
      const file = path.join(tempRoot, item.id + ".dcm");
      const bytes = buildCompleteDicomEcgIodFixture({
        ...item.options,
        sopClassUID: item.sopClassUID,
      });
      await writeFile(file, bytes);

      const preflight = await validateWithPreflight(python, file);
      assert.deepEqual(
        preflight.issue_codes,
        [],
        item.id + ": required IOD modules/attributes and SOP Class constraints: " + preflight.issue_codes.join(", "),
      );

      // Confirm that the production Part 10 adapter can still parse and decode
      // the complete-module instances, including extra non-waveform modules.
      const adapted = decodeDicomPart10Waveforms(bytes);
      assert.equal(adapted.dataset.sopClassUID, item.sopClassUID, item.id + ": SOP Class UID");
      assert.equal(adapted.waveformGroups.length, 1, item.id + ": multiplex group count");
      const expectedChannelCount = item.options.channelCount ?? 1;
      assert.equal(adapted.waveformGroups[0].numberOfChannels, expectedChannelCount, item.id + ": channel count");
      assert.equal(adapted.iodValidation.status, "not_performed", item.id + ": parser must not silently claim IOD conformance");

      if (item.id === "12-lead") {
        const observedSources = preflight.channel_source_details.map((source) => [
          source.code_value,
          source.code_meaning,
        ]);
        assert.deepEqual(
          observedSources,
          STANDARD_12_LEAD_SOURCES,
          "12-lead fixture must enumerate the canonical 12 CID 3001 lead source codes in order",
        );
        assert.equal(
          new Set(observedSources.map(([codeValue]) => codeValue)).size,
          12,
          "12-lead fixture must not duplicate lead source codes",
        );
      }

      const iod = run("dciodvfy", [file], 90_000);
      assert.ok(iod.output.trim().length > 0, item.id + ": dciodvfy produced no output");
      assert.ok(
        !/Tags out of order|not valid DICOM|wrong transfer syntax|missing SOPInstanceUID/i.test(iod.output),
        item.id + ": dciodvfy found a malformed Part 10 serialization: " + iod.output.slice(0, 500),
      );
      const errors = errorFindings(iod.output);
      const { knownEditionMismatchFindings, unexpectedErrorFindings } = classifyExternalErrors(item.id, errors);
      assert.deepEqual(
        unexpectedErrorFindings,
        [],
        item.id + ": unexpected dciodvfy error findings: " + unexpectedErrorFindings.join(" | "),
      );

      positive.push({
        id: item.id,
        sopClassUID: item.sopClassUID,
        byteLength: bytes.byteLength,
        channelCount: adapted.waveformGroups[0].numberOfChannels,
        channelSourceCodeValues: preflight.channel_source_details.map((source) => source.code_value),
        preflight: preflight.issue_codes.length === 0 ? "PASS" : "FAIL",
        dciodvfyExitCode: iod.status,
        dciodvfyErrorCount: errors.length,
        dciodvfyUnexpectedErrorCount: unexpectedErrorFindings.length,
        dciodvfyKnownEditionMismatchCount: knownEditionMismatchFindings.length,
      });
      external.push({
        fixture: item.id,
        sopClassUID: item.sopClassUID,
        tool: "dciodvfy",
        interpretation: "diagnostic corroboration only; pinned dicom3tools 2026-09-27 predates DICOM PS3.3 2026e",
        exitCode: iod.status,
        errorCount: errors.length,
        unexpectedErrorCount: unexpectedErrorFindings.length,
        knownEditionMismatchFindings,
        findings: summaryFindings(iod.output),
      });
    }

    for (const item of negativeCases) {
      const file = path.join(tempRoot, item.id + ".dcm");
      await writeFile(file, buildCompleteDicomEcgIodFixture({
        ...item.options,
        sopClassUID: item.sopClassUID,
      }));
      const preflight = await validateWithPreflight(python, file);
      for (const expected of item.expectedIssues) {
        assert.ok(
          preflight.issue_codes.includes(expected),
          item.id + ": expected " + expected + "; received " + preflight.issue_codes.join(", "),
        );
      }
      negative.push({
        id: item.id,
        expectedIssues: item.expectedIssues,
        verified: item.expectedIssues.every((code) => preflight.issue_codes.includes(code)),
      });
    }

    const report = {
      status: "PASS",
      scope: "four ECG SOP Class mandatory-module fixtures plus SOP Class-specific core content constraints",
      normativeEdition: "DICOM PS3.3/PS3.10/PS3.16 2026e",
      positiveCompleteIodFixtures: positive,
      positiveFixtureCount: positive.length,
      negativeProfileFixtures: negative,
      negativeFixtureCount: negative.length,
      negativeCasesVerified: negative.filter((item) => item.verified).length,
      independentValidator: {
        dciodvfyVersion: dicom3toolsVersion,
        pydicomVersion,
        allFourFixturesHaveNoUnexpectedErrors: external.every((item) => item.unexpectedErrorCount === 0),
        knownEditionMismatchCount: external.reduce((sum, item) => sum + item.knownEditionMismatchFindings.length, 0),
        dcm4cheDcmvalidate: {
          status: "NOT_RUN",
          reason: "dcmvalidate requires an explicit IOD XML definition; no edition-audited ECG Waveform IOD XML definitions are included in this repository.",
        },
        results: external,
      },
      fullIodConformanceClaim: "NOT_CLAIMED; local preflight covers the declared profile subset, dciodvfy is diagnostic and edition-limited, and dcm4che dcmvalidate has not been supplied with edition-audited ECG IOD XML definitions.",
      clinicalValidation: "NOT_PERFORMED",
      physicalCalibration: "NOT_PERFORMED",
    };
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (process.env.CARDIOSIGNAL_KEEP_PHASE5C_FIXTURES === "1") {
      console.error("Phase 5C fixtures retained at " + tempRoot);
    } else {
      await rm(tempRoot, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error?.stack ?? String(error));
  process.exitCode = 1;
});
