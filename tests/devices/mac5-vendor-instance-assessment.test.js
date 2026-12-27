import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeDicomPart10Waveforms } from "../../src/acquisition/dicom-part10/adapter.js";
import { assessMac5VendorInstance } from "../../src/devices/mac5-vendor-instance-assessment.js";
import { buildMac5VendorDocumentationFixture } from "../fixtures/mac5-vendor-instance-fixture.js";

const profile = JSON.parse(readFileSync(
  new URL("../../profiles/ge-healthcare/mac5-v3.00-sp01.json", import.meta.url),
  "utf8",
));

function assess(bytes = buildMac5VendorDocumentationFixture(), options = {}) {
  return assessMac5VendorInstance({
    decoded: decodeDicomPart10Waveforms(bytes),
    profile,
    ...options,
  });
}

test("MAC 5 12-lead documentation fixture matches both manufacturer waveform groups", () => {
  const result = assess();
  assert.equal(result.outcome, "PROFILE_CONSISTENT_ORIGIN_UNVERIFIED");
  assert.equal(result.waveform_groups.length, 2);
  assert.deepEqual(result.waveform_groups.map(group => group.originality_matches), [true, true]);
  assert.deepEqual(result.waveform_groups.map(group => group.sample_count), [10000, 1200]);
  assert.deepEqual(result.waveform_groups.map(group => group.channel_count), [12, 12]);
  assert.equal(result.coded_value_assessment.channel_source_exact_matches, 24);
  assert.equal(result.coded_value_assessment.channel_source_version_unconfirmed, 0);
  assert.ok(result.checks.every(item => item.status === "PASS"));
  assert.equal(result.checks.filter(item => item.code.endsWith("_SOURCE_IDENTITY") && item.status === "FAIL").length, 0);
});

test("self-reported DICOM manufacturer, model and software metadata do not authenticate the physical device", () => {
  const result = assess(undefined, { sourceAttestation: "USER_ATTESTED_EXPORT" });
  assert.equal(result.provenance_attestation.meaning, "USER_ATTESTED_NOT_INDEPENDENTLY_VERIFIED");
  assert.equal(result.evidence_assessment.actual_device_instance, "NOT_INDEPENDENTLY_VERIFIED");
});

test("wrong reported software version is a profile deviation, not a fuzzy device match", () => {
  const bytes = buildMac5VendorDocumentationFixture({
    deviceProvenance: {
      modality: "ECG",
      manufacturer: "GE HealthCare",
      manufacturerModelName: "MAC 5 A5",
      softwareVersions: ["V3.00"],
    },
  });
  const result = assess(bytes);
  assert.equal(result.outcome, "DOCUMENTATION_PROFILE_DEVIATION");
  assert.equal(result.reported_device_identity.exact_profile_identity_match, false);
  assert.ok(result.checks.some(item => item.code === "SOFTWARE_VERSION_EXACT_MATCH" && item.status === "FAIL"));
});

test("unlisted Channel Source code is reported as a profile deviation without making a DICOM validity claim", () => {
  const values = [...profile.waveform_profiles[0].channels.map(channel => channel.source_code.code_value)];
  values[4] = "5.6.3-9-999";
  const meanings = profile.waveform_profiles[0].channels.map(channel => channel.source_code.code_meaning);
  const bytes = buildMac5VendorDocumentationFixture({
    channelSourceCodeValues: values,
    channelSourceCodeMeanings: meanings,
  });
  const result = assess(bytes);
  assert.equal(result.outcome, "DOCUMENTATION_PROFILE_DEVIATION");
  assert.ok(result.checks.some(item => item.code === "GROUP_0_CHANNEL_4_SOURCE_IDENTITY" && item.status === "FAIL"));
  assert.equal(result.evidence_assessment.full_iod_conformance, "NOT_CLAIMED");
});

test("Code Meaning differences are reported separately and do not alter coded identity", () => {
  const meanings = profile.waveform_profiles[0].channels.map(channel => channel.source_code.code_meaning);
  meanings[0] = "alternate display text";
  const values = profile.waveform_profiles[0].channels.map(channel => channel.source_code.code_value);
  const result = assess(buildMac5VendorDocumentationFixture({
    channelSourceCodeValues: values,
    channelSourceCodeMeanings: meanings,
  }));
  assert.equal(result.outcome, "PROFILE_CONSISTENT_ORIGIN_UNVERIFIED");
  assert.equal(result.coded_value_assessment.channel_source_exact_matches, 24);
  assert.equal(result.coded_value_assessment.display_meaning_differences, 2);
  assert.equal(result.coded_value_assessment.display_meaning_differences_do_not_change_code_identity, true);
});

test("filter alternatives are not treated as active filter settings", () => {
  const result = assess();
  assert.ok(!result.checks.some(item => item.code.includes("FILTER")));
  assert.ok(result.limitations.some(item => item.includes("selectable configuration options")));
});

test("report omits patient identifiers, dates, serial number and raw waveform values", () => {
  const result = assess();
  const serialized = JSON.stringify(result);
  for (const forbidden of [
    "PatientName", "PatientID", "PatientBirthDate", "AccessionNumber",
    "DeviceSerialNumber", "deviceSerialNumber", "raw_samples", "samples_millivolts",
  ]) {
    assert.equal(serialized.includes(forbidden), false, forbidden + " must not be present in the report");
  }
});
