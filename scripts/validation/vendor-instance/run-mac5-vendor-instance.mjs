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

function failureReport(code, source = null, extra = {}) {
  return {
    schema_version: "cardiosignal.mac5-vendor-instance-assessment/1.0",
    profile_id: "ge-healthcare.mac5.v3.00-sp01",
    outcome: code,
    source,
    parser_failure: { code },
    evidence_assessment: {
      manufacturer_documentation_profile_consistency: "NOT_ASSESSED",
      source_file_sha256_calculated: source ? "PASS" : "NOT_RUN",
      independent_parser_concordance: "NOT_RUN",
      actual_device_instance: "NOT_INDEPENDENTLY_VERIFIED",
      full_iod_conformance: "NOT_CLAIMED",
      physical_calibration: "NOT_ESTABLISHED",
      metrology: "NOT_ESTABLISHED",
      clinical_validation: "NOT_ESTABLISHED",
    },
    limitations: [
      "The supplied file could not be evaluated by the constrained CardioSignal Part 10 parser.",
      "This failure does not prove that the file is invalid DICOM; it may be outside the current parser profile.",
      "No device authenticity, physical calibration, metrology or clinical claim is made.",
    ],
    ...extra,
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
      sha256: pydicomPreflight.status === "PASS" ? pydicomPreflight.result.source.sha256 : null,
      digest_scope: "ENTIRE_RECEIVED_DICOM_PART10_FILE",
    }, {
      independent_preflight_status: pydicomPreflight.status,
      independent_preflight_reason: pydicomPreflight.reason ?? null,
      device_transfer_syntax_support: pydicomPreflight.status === "PASS"
        ? pydicomPreflight.result.file_meta?.transfer_syntax_uid
        : null,
    });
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
