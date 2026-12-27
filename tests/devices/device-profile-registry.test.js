import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateDeviceProfileV2 } from "../../src/contracts/device-profile-v2.js";
import { createDeviceProfileRegistry } from "../../src/devices/profile-registry.js";

const profile = JSON.parse(readFileSync(new URL("../../profiles/ge-healthcare/mac5-v3.00-sp01.json", import.meta.url), "utf8"));

test("MAC 5 documentation profile satisfies the versioned v2 runtime contract", () => {
  assert.equal(validateDeviceProfileV2(profile), profile);
  assert.equal(profile.profile_status, "partially_characterized");
  assert.equal(profile.waveform_profiles[0].channels.length, 12);
  assert.deepEqual(
    profile.waveform_profiles[0].groups.map(group => group.originality.value),
    ["ORIGINAL", "DERIVED"]
  );
});

test("field observations distinguish PRESENT from UNKNOWN and require provenance", () => {
  const unknownWithValue = structuredClone(profile);
  unknownWithValue.identity.device_serial_number = {
    status: "UNKNOWN",
    value: "NOT-A-REAL-SERIAL",
    evidence_ref: null
  };
  assert.throws(() => validateDeviceProfileV2(unknownWithValue), /must be null when the field is unknown/);

  const missingEvidence = structuredClone(profile);
  missingEvidence.identity.manufacturer.evidence_ref = "missing-document";
  assert.throws(() => validateDeviceProfileV2(missingEvidence), /does not resolve to evidence/);
});

test("a profile cannot claim characterized while real-device and calibration evidence are incomplete", () => {
  const overstated = structuredClone(profile);
  overstated.profile_status = "characterized";
  assert.throws(() => validateDeviceProfileV2(overstated), /cannot be characterized/);
});

test("registry resolves only an exact reported manufacturer, model and software version", () => {
  const registry = createDeviceProfileRegistry([profile]);
  const match = registry.resolve({
    manufacturer: "GE HealthCare",
    model: "MAC 5 A5",
    softwareVersion: "V3.00 SP01"
  });
  assert.equal(match.status, "DOCUMENTED_PROFILE_MATCH");
  assert.equal(match.profile_id, profile.profile_id);
  assert.equal(match.identity_authenticity, "NOT_VERIFIED");
  assert.equal(match.device_compatibility, "NOT_ESTABLISHED");

  assert.equal(registry.resolve({
    manufacturer: "GE HealthCare",
    model: "MAC 5 A5",
    softwareVersion: "V3.00"
  }).status, "NO_EXACT_PROFILE_MATCH");

  assert.equal(registry.resolve({
    manufacturer: "GE HealthCare",
    model: "MAC 5 A5"
  }).status, "INSUFFICIENT_IDENTITY");

  assert.equal(registry.getById(profile.profile_id).profile_id, profile.profile_id);
  assert.equal(registry.list().length, 1);
});

test("registry reports ambiguous identity matches rather than selecting one", () => {
  const second = { ...structuredClone(profile), profile_id: "ge-healthcare.mac5.v3.00-sp01.alias-record" };
  const registry = createDeviceProfileRegistry([profile, second]);
  const result = registry.resolve({
    manufacturer: "GE HealthCare",
    model: "MAC 5 Lite",
    softwareVersion: "V3.00 SP01"
  });
  assert.equal(result.status, "AMBIGUOUS_PROFILE_MATCH");
  assert.equal(result.profile_ids.length, 2);
});

test("registry rejects duplicate profile identifiers", () => {
  assert.throws(
    () => createDeviceProfileRegistry([profile, structuredClone(profile)]),
    /Duplicate device profile_id/
  );
});

test("DeviceProfile v2 rejects malformed dotted numeric DICOM UIDs", () => {
  const malformed = structuredClone(profile);
  malformed.interfaces.sop_classes[0].uid = "1x840x10008x5x1x4x1x1x9x1x1";
  assert.throws(
    () => validateDeviceProfileV2(malformed),
    /must be a dotted numeric UID/
  );
});
