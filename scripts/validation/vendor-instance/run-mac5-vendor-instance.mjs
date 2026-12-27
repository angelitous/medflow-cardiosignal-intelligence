import { createHash } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodeDicomPart10Waveforms } from "../../../src/acquisition/dicom-part10/adapter.js";
import { assessMac5VendorInstance } from "../../../src/devices/mac5-vendor-instance-assessment.js";
import { DicomPart10ParseError } from "../../../src/acquisition/dicom-part10/parser.js";
import { runMac5PydicomPreflight } from "./pydicom-preflight.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROFILE_PATH = path.resolve(HERE, "../../../profiles/ge-healthcare/mac5-v3.00-sp01.json");
const MAX_FILE_BYTES_DEFAULT = 256 * 1024 * 1024;

function usage() {
  return "Usage: node run-mac5-vendor-instance.mjs <file.dcm> [--report <safe-report.json>] [--attest-user-export] [--max-file-bytes <integer>]";
}

function parseArgs(argv) {
  const positional = [];
  let reportPath = null;
  let sourceAttestation = "NOT_PROVIDED";
  let maxFileBytes = MAX_FILE_BYTES_DEFAULT;
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--report") {
      reportPath = argv[++index];
      if (!reportPath) throw new Error("REPORT_PATH_REQUIRED");
    } else if (item === "--attest-user-export") {
      sourceAttestation = "USER_ATTESTED_EXPORT";
    } else if (item === "--max-file-bytes") {
      maxFileBytes = Number(argv[++index]);
      if (!Number.isSafeInteger(maxFileBytes) || maxFileBytes <= 0) throw new Error("MAX_FILE_BYTES_INVALID");
    } else if (item.startsWith("--")) {
      throw new Error("UNKNOWN_ARGUMENT");
    } else {
      positional.push(item);
    }
  }
  if (positional.length !== 1) throw new Error("INPUT_FILE_REQUIRED");
  return { inputPath: path.resolve(positional[0]), reportPath, sourceAttestation, maxFileBytes };
}

function failureReport(code, source, sourceAttestation, preflight) {
  const independent = preflight?.status === "PASS" ? preflight.result : null;
  const transferSyntaxUID = independent?.file_meta?.transfer_syntax_uid ?? "";
  const sopClassUID = independent?.dataset?.sop_class_uid ?? "";
  const knownDeviceTransferSyntax = new Set([
    "1.2.840.10008.1.2",
    "1.2.840.10008.1.2.1",
    "1.2.840.10008.1.2.2",
  ]).has(transferSyntaxUID);
  const parserSupportsTransferSyntax = new Set([
    "1.2.840.10008.1.2",
    "1.2.840.10008.1.2.1",
  ]).has(transferSyntaxUID);
  const outcome = code === "UNSUPPORTED_TRANSFER_SYNTAX"
    ? "PARSER_UNSUPPORTED_TRANSFER_SYNTAX"
    : "PARSER_REJECTED";

  return {
    schema_version: "cardiosignal.mac5-vendor-instance-assessment/1.0",
    profile_id: "ge-healthcare.mac5.v3.00-sp01",
    outcome,
    source,
    reported_device_identity: {
      manufacturer_matches_profile: false,
      model_matches_profile: false,
      software_version_matches_profile: false,
      exact_profile_identity_match: false,
      identity_authenticity: "NOT_VERIFIED",
    },
    dicom: {
      sop_class_uid: sopClassUID,
      transfer_syntax_uid: transferSyntaxUID,
      transfer_syntax_device_support: knownDeviceTransferSyntax ? "DOCUMENTED_SUPPORTED" : "NOT_DOCUMENTED_SUPPORTED",
      transfer_syntax_parser_support: transferSyntaxUID
        ? parserSupportsTransferSyntax ? "SUPPORTED" : "NOT_SUPPORTED"
        : "NOT_ASSESSED",
      waveform_group_count: 0,
    },
    waveform_groups: [],
    coded_value_assessment: {
      channel_source_exact_matches: 0,
      channel_source_version_unconfirmed: 0,
      channel_source_not_documented: 0,
      channel_source_resolution_review: 0,
      display_meaning_differences: 0,
      display_meaning_differences_do_not_change_code_identity: true,
    },
    checks: [],
    independent_parser_concordance: {
      status: "NOT_RUN",
      reason: "CARDIOSIGNAL_PARSE_DID_NOT_COMPLETE",
      compared_fields: [],
    },
    evidence_assessment: {
      manufacturer_documentation_profile_consistency: "NOT_ASSESSED",
      source_file_sha256_calculated: "PASS",
      independent_parser_concordance: "NOT_RUN",
      actual_device_instance: "NOT_INDEPENDENTLY_VERIFIED",
      full_iod_conformance: "NOT_CLAIMED",
      physical_calibration: "NOT_ESTABLISHED",
      metrology: "NOT_ESTABLISHED",
      clinical_validation: "NOT_ESTABLISHED",
    },
    provenance_attestation: {
      status: sourceAttestation,
      meaning: sourceAttestation === "USER_ATTESTED_EXPORT"
        ? "USER_ATTESTED_NOT_INDEPENDENTLY_VERIFIED"
        : "NOT_PROVIDED",
    },
    parser_failure: {
      code,
      independent_preflight_status: preflight?.status ?? "NOT_RUN",
      independent_preflight_reason: preflight?.reason ?? null,
      independent_profile_status: independent?.status ?? null,
    },
    limitations: [
      "The supplied file could not be evaluated by the constrained CardioSignal Part 10 parser.",
      "This failure does not prove that the file is invalid DICOM; it may be outside the current parser profile.",
      "The independent pydicom preflight, when available, is not a complete DICOM IOD validation.",
      "No device authenticity, physical calibration, metrology or clinical claim is made.",
    ],
  };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(usage() + "\n");
    process.exitCode = 2;
    return;
  }

  let fileStat;
  try {
    fileStat = await stat(args.inputPath);
  } catch {
    process.stderr.write("INPUT_FILE_NOT_ACCESSIBLE\n");
    process.exitCode = 2;
    return;
  }
  if (!fileStat.isFile() || fileStat.size < 132 || fileStat.size > args.maxFileBytes) {
    process.stderr.write("INPUT_FILE_SIZE_OR_TYPE_OUTSIDE_LIMITS\n");
    process.exitCode = 2;
    return;
  }

  let bytes;
  try {
    bytes = await readFile(args.inputPath);
  } catch {
    process.stderr.write("INPUT_FILE_READ_FAILED\n");
    process.exitCode = 2;
    return;
  }
  if (bytes.byteLength !== fileStat.size) {
    process.stderr.write("INPUT_FILE_CHANGED_DURING_READ\n");
    process.exitCode = 2;
    return;
  }

  const profile = JSON.parse(await readFile(PROFILE_PATH, "utf8"));
  const pydicomPreflight = runMac5PydicomPreflight(args.inputPath);
  let report;
  try {
    const decoded = decodeDicomPart10Waveforms(bytes);
    report = assessMac5VendorInstance({
      decoded,
      profile,
      sourceAttestation: args.sourceAttestation,
      independentPreflight: pydicomPreflight,
    });
    if (decoded.dataset.sopClassUID !== "1.2.840.10008.5.1.4.1.1.9.1.1") {
      report = {
        ...report,
        outcome: "OUTSIDE_DOCUMENTED_MAC5_12_LEAD_PROFILE",
        evidence_assessment: {
          ...report.evidence_assessment,
          manufacturer_documentation_profile_consistency: "NOT_ASSESSED",
        },
      };
    }
    if (pydicomPreflight.status !== "PASS") {
      report = {
        ...report,
        independent_parser_concordance: {
          status: "NOT_RUN",
          reason: pydicomPreflight.reason,
          compared_fields: [],
        },
        evidence_assessment: {
          ...report.evidence_assessment,
          independent_parser_concordance: "NOT_RUN",
        },
      };
    }
  } catch (error) {
    const code = error instanceof DicomPart10ParseError
      ? error.code
      : error instanceof RangeError
        ? "PARSER_RESOURCE_OR_VALUE_LIMIT"
        : "PARSER_REJECTED_INPUT";
    report = failureReport(code, {
      byte_length: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      digest_scope: "ENTIRE_RECEIVED_DICOM_PART10_FILE",
    }, args.sourceAttestation, pydicomPreflight);
  }

  const output = JSON.stringify(report, null, 2) + "\n";
  if (args.reportPath) {
    try {
      await writeFile(args.reportPath, output, { encoding: "utf8", flag: "wx" });
    } catch {
      process.stderr.write("SAFE_REPORT_WRITE_FAILED_OR_DESTINATION_EXISTS\n");
      process.exitCode = 2;
      return;
    }
  } else {
    process.stdout.write(output);
  }

  if (["DOCUMENTATION_PROFILE_DEVIATION", "PARSER_REJECTED", "PARSER_UNSUPPORTED_TRANSFER_SYNTAX"].includes(report.outcome)) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    process.stderr.write("MAC5_VENDOR_INSTANCE_ASSESSMENT_FAILED\n");
    process.exitCode = 2;
  });
}
