import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { decodeDicomPart10Waveforms } from "../../../src/acquisition/dicom-part10/adapter.js";
import { assessMac5VendorInstance } from "../../../src/devices/mac5-vendor-instance-assessment.js";
import { buildMac5VendorDocumentationFixture } from "../../../tests/fixtures/mac5-vendor-instance-fixture.js";
import { runMac5PydicomPreflight } from "./pydicom-preflight.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROFILE = JSON.parse(readFileSync(
  new URL("../../../profiles/ge-healthcare/mac5-v3.00-sp01.json", import.meta.url),
  "utf8",
));

async function main() {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "cardiosignal-mac5-instance-"));
  try {
    const filePath = path.join(tempRoot, "synthetic-mac5-profile-fixture.dcm");
    const bytes = buildMac5VendorDocumentationFixture();
    await writeFile(filePath, bytes);

    const independentPreflight = runMac5PydicomPreflight(filePath);
    assert.equal(independentPreflight.status, "PASS", independentPreflight.reason);
    assert.equal(independentPreflight.result.status, "PROFILE_CONSISTENT");
    assert.equal(independentPreflight.result.source.byte_length, bytes.byteLength);

    const decoded = decodeDicomPart10Waveforms(bytes);
    const report = assessMac5VendorInstance({
      decoded,
      profile: PROFILE,
      independentPreflight,
      sourceAttestation: "USER_ATTESTED_EXPORT",
    });

    assert.equal(report.outcome, "PROFILE_CONSISTENT_ORIGIN_UNVERIFIED");
    assert.equal(report.independent_parser_concordance.status, "PASS");
    assert.equal(report.evidence_assessment.independent_parser_concordance, "PASS");
    assert.equal(report.evidence_assessment.actual_device_instance, "NOT_INDEPENDENTLY_VERIFIED");
    assert.equal(report.evidence_assessment.full_iod_conformance, "NOT_CLAIMED");
    assert.equal(report.waveform_groups.length, 2);
    assert.equal(report.waveform_groups[0].channel_sample_sha256.length, 12);
    assert.equal(report.waveform_groups[1].channel_sample_sha256.length, 12);
    assert.equal(report.coded_value_assessment.channel_source_exact_matches, 24);

    process.stdout.write(JSON.stringify({
      status: "PASS",
      fixture_type: "SYNTHETIC_ONLY",
      independent_parser: independentPreflight.result.validator,
      pydicom_version: independentPreflight.result.pydicom_version,
      channel_sample_hash_comparisons: 24,
      waveform_data_hash_comparisons: 2,
      device_origin: "NOT_INDEPENDENTLY_VERIFIED",
      real_device_instance_tested: false,
    }, null, 2) + "\n");
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write("MAC5_SYNTHETIC_CROSS_PARSER_VALIDATION_FAILED: " + String(error?.name ?? "Error") + ": " + String(error?.message ?? "unknown") + "\\n");
  process.exitCode = 1;
});
