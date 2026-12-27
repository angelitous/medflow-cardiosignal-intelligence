import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateDeviceProfileV2 } from "../../src/contracts/device-profile-v2.js";
import { resolveManufacturerDocumentedCode } from "../../src/terminology/device-profile-coded-values.js";

const profile = JSON.parse(readFileSync(new URL("../../profiles/ge-healthcare/mac5-v3.00-sp01.json", import.meta.url), "utf8"));
const mac5A5 = { manufacturer: "GE HealthCare", model: "MAC 5 A5", softwareVersion: "V3.00 SP01" };

function resolve(overrides = {}) {
  return resolveManufacturerDocumentedCode({
    profile,
    deviceIdentity: mac5A5,
    sequenceTag: "003A0208",
    codeValue: "5.6.3-9-1",
    codingSchemeDesignator: "SCPECG",
    codingSchemeVersion: "1.3",
    codeMeaning: "I",
    ...overrides
  });
}

test("MAC 5 profile validates and retains manufacturer-published code sets without claiming a complete terminology release", () => {
  assert.equal(validateDeviceProfileV2(profile), profile);
  const sets = profile.manufacturer_documented_coded_value_sets;
  assert.equal(sets.find(item => item.role === "CHANNEL_SOURCE").entries.length, 27);
  assert.equal(sets.find(item => item.role === "CONCEPT_NAME").entries.length, 21);
  assert.equal(sets.find(item => item.role === "UNSCOPED").entries.length, 6);
  assert.equal(sets.find(item => item.role === "MEASUREMENT_UNITS").entries.length, 4);
  assert.equal(sets.find(item => item.role === "CHANNEL_SENSITIVITY_UNITS").entries.length, 1);
  assert.equal(sets.reduce((total, item) => total + item.entries.length, 0), 59);
});

test("exact channel-source code and scheme-version match; Code Meaning remains display-only", () => {
  const result = resolve({ codeMeaning: "text differs from source" });
  assert.equal(result.status, "DOCUMENTED_EXACT_MATCH");
  assert.equal(result.published_code_meaning, "I");
  assert.equal(result.code_meaning_assessment, "DISPLAY_TEXT_DIFFERS_FROM_PUBLISHED");
  assert.equal(result.identity_authenticity, "NOT_VERIFIED");
  assert.equal(result.device_compatibility, "NOT_ESTABLISHED");
  assert.equal(result.validity_assessment, "NOT_PERFORMED");
});

test("a documented scheme version missing from an observed code is explicitly unconfirmed", () => {
  const result = resolve({ codingSchemeVersion: null });
  assert.equal(result.status, "DOCUMENTED_MATCH_VERSION_UNCONFIRMED");
});

test("a documented scheme-version mismatch is reported without rewriting the source code", () => {
  const result = resolve({ codingSchemeVersion: "1.2" });
  assert.equal(result.status, "DOCUMENTED_CODE_VERSION_MISMATCH");
  assert.equal(result.code_identity.coding_scheme_version, "1.3");
});

test("a code absent from a documented device set is not classified as DICOM-invalid", () => {
  const result = resolve({ codeValue: "5.6.3-9-999" });
  assert.equal(result.status, "CODE_NOT_IN_DOCUMENTED_SET");
  assert.equal(result.validity_assessment, "NOT_PERFORMED");
  assert.equal(result.decision_scope, "DOCUMENTATION_LOOKUP_ONLY_NOT_A_DICOM_VALIDITY_OR_CLINICAL_DECISION");
});

test("duplicate source identity 2:15880 is surfaced as an ambiguity instead of choosing a QTc formula", () => {
  const result = resolve({
    sequenceTag: "0040A043",
    codeValue: "2:15880",
    codingSchemeDesignator: "SCPECG",
    codingSchemeVersion: null,
    codeMeaning: "QTc Bazett"
  });
  assert.equal(result.status, "IDENTITY_COLLISION_REQUIRES_REVIEW");
  assert.deepEqual(result.candidate_meanings, ["QTc Bazett", "QTc Framingham"]);
  assert.equal(result.validity_assessment, "NOT_PERFORMED");
});

test("SCT concept names remain distinct and unversioned when the source does not state a version", () => {
  const result = resolve({
    sequenceTag: "0040A043",
    codeValue: "271649006",
    codingSchemeDesignator: "SCT",
    codingSchemeVersion: null,
    codeMeaning: "Systolic blood pressure"
  });
  assert.equal(result.status, "DOCUMENTED_MATCH_VERSION_NOT_STATED_BY_SOURCE");
  assert.equal(result.published_code_meaning, "Systolic blood pressure");
});

test("reported device identity must exactly match the documentation profile before code lookup", () => {
  const result = resolve({ deviceIdentity: { ...mac5A5, softwareVersion: "V3.00" } });
  assert.equal(result.status, "DEVICE_IDENTITY_DOES_NOT_MATCH_PROFILE");
});

test("unscoped six-term rows are not exposed as a resolvable DICOM sequence", () => {
  const result = resolve({
    sequenceTag: "0040A168",
    codeValue: "5.10.3-1",
    codingSchemeDesignator: "SCPECG"
  });
  assert.equal(result.status, "NO_DOCUMENTED_CODE_SET_FOR_SEQUENCE");
  const missingContext = resolve({ sequenceTag: null });
  assert.equal(missingContext.status, "SEQUENCE_CONTEXT_REQUIRED");
});

test("a code declared for Concept Name does not match the Channel Source sequence", () => {
  const result = resolve({
    sequenceTag: "003A0208",
    codeValue: "2:15880",
    codingSchemeDesignator: "SCPECG"
  });
  assert.equal(result.status, "CODE_NOT_IN_DOCUMENTED_SET");
});
