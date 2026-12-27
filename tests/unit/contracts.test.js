import test from "node:test";
import assert from "node:assert/strict";
import {
  ContractValidationError,
  validateCalibrationEvidence,
  validateDeviceProfile,
  validateECGStudy,
  validateWaveformChannel,
} from "../../src/contracts/validators.js";

const digest = "a".repeat(64);

test("DeviceProfile accepts explicit unknown manufacturer/model and uncharacterized status", () => {
  const profile = {
    schema_version: "cardiosignal.device-profile/1.0",
    profile_id: "profile-unknown-001",
    manufacturer: null,
    model: null,
    profile_status: "uncharacterized",
    supported_modalities: ["unknown"],
    supported_formats: ["unknown"],
    evidence_refs: [],
  };
  assert.equal(validateDeviceProfile(profile), profile);
});

test("DeviceProfile rejects duplicate modalities", () => {
  assert.throws(() => validateDeviceProfile({
    schema_version: "cardiosignal.device-profile/1.0",
    profile_id: "p1",
    manufacturer: "Example",
    model: "ECG-1",
    profile_status: "uncharacterized",
    supported_modalities: ["monitor", "monitor"],
    evidence_refs: [],
  }), ContractValidationError);
});

test("WaveformChannel requires verified ADC scale when the unit is ADC_count", () => {
  assert.throws(() => validateWaveformChannel({
    schema_version: "cardiosignal.waveform-channel/1.0",
    channel_id: "ch-1",
    lead_code: "II",
    samples: [1, 2, 3],
    sampling_frequency_hz: 500,
    unit: "ADC_count",
    channel_origin: "directly_acquired",
    source_sha256: digest,
  }), /millivolts_per_count/);
});

test("WaveformChannel accepts a valid physical-unit waveform", () => {
  const channel = {
    schema_version: "cardiosignal.waveform-channel/1.0",
    channel_id: "ch-ii",
    lead_code: "II",
    samples: [-0.1, 0, 0.2],
    sampling_frequency_hz: 500,
    unit: "mV",
    channel_origin: "directly_acquired",
    source_sha256: digest,
  };
  assert.equal(validateWaveformChannel(channel), channel);
});

test("ECGStudy uses opaque external subject references and unique channel IDs", () => {
  const study = {
    schema_version: "cardiosignal.ecg-study/1.0",
    study_id: "study-1",
    subject_ref: "medflow-subject-ref:opaque-123",
    encounter_ref: null,
    modality: "diagnostic_12_lead",
    acquired_at: "2026-12-26T12:00:00Z",
    device_profile_ref: null,
    source_format: "unknown",
    source_sha256: digest,
    channel_ids: ["I", "II"],
    provenance_status: "partial",
  };
  assert.equal(validateECGStudy(study), study);
  assert.throws(() => validateECGStudy({ ...study, channel_ids: ["II", "II"] }), /duplicates/);
});

test("CalibrationEvidence preserves method and uncertainty provenance", () => {
  const evidence = {
    schema_version: "cardiosignal.calibration-evidence/1.0",
    evidence_id: "cal-001",
    device_profile_ref: "profile-1",
    test_type: "amplitude",
    method: "software_reference_only",
    reference_instrument: "deterministic software fixture",
    tested_at: "2026-12-26T12:00:00Z",
    result_status: "inconclusive",
    measured_value: null,
    reference_value: 1,
    uncertainty: null,
    unit: "mV",
    raw_evidence_refs: ["fixture://sine-001"],
    notes: "Software fixture does not verify physical device calibration.",
  };
  assert.equal(validateCalibrationEvidence(evidence), evidence);
  assert.throws(() => validateCalibrationEvidence({ ...evidence, uncertainty: -0.1 }), /uncertainty/);
});

test("SignalIntegrityAssessment records structural status without asserting diagnostic fitness", async () => {
  const { validateSignalIntegrityAssessment } = await import("../../src/contracts/validators.js");
  const assessment = {
    schema_version: "cardiosignal.signal-integrity-assessment/1.0",
    assessment_id: "assessment-001",
    channel_id: "ch-ii",
    algorithm_version: "structural-checks/0.1.0",
    structural_status: "requires_review",
    findings: ["constant_signal"],
    assessed_at: "2026-12-26T12:00:00Z",
    task_eligibility: {},
  };
  assert.equal(validateSignalIntegrityAssessment(assessment), assessment);
});

test("runtime validators reject undeclared properties", () => {
  const profile = {
    schema_version: "cardiosignal.device-profile/1.0",
    profile_id: "p-extra",
    manufacturer: null,
    model: null,
    profile_status: "uncharacterized",
    supported_modalities: ["unknown"],
    evidence_refs: [],
    guessed_gain: 10,
  };
  assert.throws(() => validateDeviceProfile(profile), /unknown property: guessed_gain/);
});