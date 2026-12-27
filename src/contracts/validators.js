const SHA256_PATTERN = /^[a-f\d]{64}$/i;
const MODALITIES = new Set([
  "diagnostic_12_lead", "monitor", "telemetry", "holter", "wearable",
  "single_lead", "multi_lead", "unknown",
]);
const FORMATS = new Set([
  "dicom_waveform", "scp_ecg", "hl7", "fhir", "pdf", "image", "proprietary", "unknown",
]);
const UNITS = new Set(["mV", "uV", "ADC_count"]);
const CALIBRATION_TEST_TYPES = new Set([
  "amplitude", "timebase", "frequency_response", "phase_response", "noise",
  "clipping", "multichannel_synchronization", "linearity", "other",
]);
const CALIBRATION_METHODS = new Set([
  "physical_simulator", "traceable_instrument", "software_reference_only",
  "manufacturer_documentation", "other",
]);

export class ContractValidationError extends Error {
  constructor(contractName, issues) {
    super(`${contractName} contract is invalid: ${issues.join("; ")}`);
    this.name = "ContractValidationError";
    this.contractName = contractName;
    this.issues = issues;
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireRecord(value, contractName) {
  if (!isRecord(value)) {
    throw new ContractValidationError(contractName, ["must be an object"]);
  }
}

function rejectUnknownProperties(value, allowed, issues) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) issues.push(`unknown property: ${key}`);
  }
}

function requireString(value, path, issues, { nullable = false } = {}) {
  if (nullable && value === null) return;
  if (typeof value !== "string" || value.trim().length === 0) issues.push(`${path} must be a non-empty string`);
}

function requireFiniteNumber(value, path, issues, { min = -Infinity, exclusiveMin = false, nullable = false } = {}) {
  if (nullable && value === null) return;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    issues.push(`${path} must be a finite number`);
    return;
  }
  if (exclusiveMin ? value <= min : value < min) issues.push(`${path} must be ${exclusiveMin ? ">" : ">="} ${min}`);
}

function requireEnum(value, allowed, path, issues) {
  if (!allowed.has(value)) issues.push(`${path} must be one of: ${[...allowed].join(", ")}`);
}

function requireArray(value, path, issues, { minLength = 0, unique = false } = {}) {
  if (!Array.isArray(value)) {
    issues.push(`${path} must be an array`);
    return false;
  }
  if (value.length < minLength) issues.push(`${path} must contain at least ${minLength} item(s)`);
  if (unique && new Set(value).size !== value.length) issues.push(`${path} must not contain duplicates`);
  return true;
}

function requireDateTime(value, path, issues) {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value)) || !/(Z|[+-]\d{2}:?\d{2})$/i.test(value)) {
    issues.push(`${path} must be an ISO 8601 date-time with timezone`);
  }
}

function throwIfIssues(contractName, issues) {
  if (issues.length) throw new ContractValidationError(contractName, issues);
}

export function validateDeviceProfile(profile) {
  const name = "DeviceProfile";
  requireRecord(profile, name);
  const issues = [];
  rejectUnknownProperties(profile, new Set(["schema_version", "profile_id", "manufacturer", "model", "hardware_revision", "firmware_version", "profile_status", "supported_modalities", "supported_formats", "sampling_frequency_hz", "amplitude_unit", "lead_configuration", "evidence_refs"]), issues);
  if (profile.schema_version !== "cardiosignal.device-profile/1.0") issues.push("schema_version is unsupported");
  requireString(profile.profile_id, "profile_id", issues);
  requireString(profile.manufacturer, "manufacturer", issues, { nullable: true });
  requireString(profile.model, "model", issues, { nullable: true });
  requireEnum(profile.profile_status, new Set(["uncharacterized", "partially_characterized", "characterized", "retired"]), "profile_status", issues);
  if (requireArray(profile.supported_modalities, "supported_modalities", issues, { minLength: 1, unique: true })) {
    profile.supported_modalities.forEach((v, i) => requireEnum(v, MODALITIES, `supported_modalities[${i}]`, issues));
  }
  if (profile.supported_formats !== undefined && requireArray(profile.supported_formats, "supported_formats", issues, { unique: true })) {
    profile.supported_formats.forEach((v, i) => requireEnum(v, FORMATS, `supported_formats[${i}]`, issues));
  }
  if (profile.sampling_frequency_hz !== undefined) requireFiniteNumber(profile.sampling_frequency_hz, "sampling_frequency_hz", issues, { min: 0, exclusiveMin: true, nullable: true });
  if (profile.amplitude_unit !== undefined) requireEnum(profile.amplitude_unit, new Set(["mV", "uV", "ADC_count", "unknown"]), "amplitude_unit", issues);
  if (profile.lead_configuration !== undefined) {
    if (requireArray(profile.lead_configuration, "lead_configuration", issues, { unique: true })) profile.lead_configuration.forEach((v, i) => requireString(v, `lead_configuration[${i}]`, issues));
  }
  if (requireArray(profile.evidence_refs, "evidence_refs", issues, { unique: true })) profile.evidence_refs.forEach((v, i) => requireString(v, `evidence_refs[${i}]`, issues));
  throwIfIssues(name, issues);
  return profile;
}

export function validateWaveformChannel(channel) {
  const name = "WaveformChannel";
  requireRecord(channel, name);
  const issues = [];
  rejectUnknownProperties(channel, new Set(["schema_version", "channel_id", "lead_code", "samples", "sampling_frequency_hz", "unit", "millivolts_per_count", "baseline_offset_counts", "channel_origin", "synchronized_group_id", "source_sha256", "acquired_at"]), issues);
  if (channel.schema_version !== "cardiosignal.waveform-channel/1.0") issues.push("schema_version is unsupported");
  requireString(channel.channel_id, "channel_id", issues);
  requireString(channel.lead_code, "lead_code", issues);
  if (!requireArray(channel.samples, "samples", issues, { minLength: 1 })) {
    // Array requirement is already reported.
  } else {
    channel.samples.forEach((v, i) => requireFiniteNumber(v, `samples[${i}]`, issues));
  }
  requireFiniteNumber(channel.sampling_frequency_hz, "sampling_frequency_hz", issues, { min: 0, exclusiveMin: true });
  requireEnum(channel.unit, UNITS, "unit", issues);
  if (channel.unit === "ADC_count") requireFiniteNumber(channel.millivolts_per_count, "millivolts_per_count", issues, { min: 0, exclusiveMin: true });
  if (channel.millivolts_per_count !== undefined && channel.millivolts_per_count !== null) requireFiniteNumber(channel.millivolts_per_count, "millivolts_per_count", issues, { min: 0, exclusiveMin: true });
  if (channel.baseline_offset_counts !== undefined) requireFiniteNumber(channel.baseline_offset_counts, "baseline_offset_counts", issues);
  requireEnum(channel.channel_origin, new Set(["directly_acquired", "derived", "unknown"]), "channel_origin", issues);
  if (!SHA256_PATTERN.test(String(channel.source_sha256 ?? ""))) issues.push("source_sha256 must be a 64-character SHA-256 hex digest");
  if (channel.acquired_at !== undefined && channel.acquired_at !== null) requireDateTime(channel.acquired_at, "acquired_at", issues);
  throwIfIssues(name, issues);
  return channel;
}

export function validateECGStudy(study) {
  const name = "ECGStudy";
  requireRecord(study, name);
  const issues = [];
  rejectUnknownProperties(study, new Set(["schema_version", "study_id", "subject_ref", "encounter_ref", "modality", "acquired_at", "device_profile_ref", "source_format", "source_sha256", "channel_ids", "provenance_status"]), issues);
  if (study.schema_version !== "cardiosignal.ecg-study/1.0") issues.push("schema_version is unsupported");
  requireString(study.study_id, "study_id", issues);
  requireString(study.subject_ref, "subject_ref", issues);
  if (study.encounter_ref !== undefined) requireString(study.encounter_ref, "encounter_ref", issues, { nullable: true });
  requireEnum(study.modality, MODALITIES, "modality", issues);
  requireDateTime(study.acquired_at, "acquired_at", issues);
  if (study.device_profile_ref !== undefined) requireString(study.device_profile_ref, "device_profile_ref", issues, { nullable: true });
  if (study.source_format !== undefined) requireEnum(study.source_format, FORMATS, "source_format", issues);
  if (!SHA256_PATTERN.test(String(study.source_sha256 ?? ""))) issues.push("source_sha256 must be a 64-character SHA-256 hex digest");
  if (requireArray(study.channel_ids, "channel_ids", issues, { minLength: 1, unique: true })) study.channel_ids.forEach((v, i) => requireString(v, `channel_ids[${i}]`, issues));
  requireEnum(study.provenance_status, new Set(["complete", "partial", "unknown"]), "provenance_status", issues);
  throwIfIssues(name, issues);
  return study;
}

export function validateCalibrationEvidence(evidence) {
  const name = "CalibrationEvidence";
  requireRecord(evidence, name);
  const issues = [];
  rejectUnknownProperties(evidence, new Set(["schema_version", "evidence_id", "device_profile_ref", "test_type", "method", "reference_instrument", "tested_at", "result_status", "measured_value", "reference_value", "uncertainty", "unit", "raw_evidence_refs", "notes"]), issues);
  if (evidence.schema_version !== "cardiosignal.calibration-evidence/1.0") issues.push("schema_version is unsupported");
  requireString(evidence.evidence_id, "evidence_id", issues);
  requireString(evidence.device_profile_ref, "device_profile_ref", issues);
  requireEnum(evidence.test_type, CALIBRATION_TEST_TYPES, "test_type", issues);
  requireEnum(evidence.method, CALIBRATION_METHODS, "method", issues);
  requireString(evidence.reference_instrument, "reference_instrument", issues);
  requireDateTime(evidence.tested_at, "tested_at", issues);
  requireEnum(evidence.result_status, new Set(["pass", "fail", "inconclusive", "not_applicable"]), "result_status", issues);
  if (evidence.measured_value !== undefined) requireFiniteNumber(evidence.measured_value, "measured_value", issues, { nullable: true });
  if (evidence.reference_value !== undefined) requireFiniteNumber(evidence.reference_value, "reference_value", issues, { nullable: true });
  if (evidence.uncertainty !== undefined) requireFiniteNumber(evidence.uncertainty, "uncertainty", issues, { min: 0, nullable: true });
  if (!requireArray(evidence.raw_evidence_refs, "raw_evidence_refs", issues)) {
    // Array requirement is already reported.
  } else evidence.raw_evidence_refs.forEach((v, i) => requireString(v, `raw_evidence_refs[${i}]`, issues));
  throwIfIssues(name, issues);
  return evidence;
}


export function validateSignalIntegrityAssessment(assessment) {
  const name = "SignalIntegrityAssessment";
  requireRecord(assessment, name);
  const issues = [];
  rejectUnknownProperties(assessment, new Set(["schema_version", "assessment_id", "channel_id", "algorithm_version", "structural_status", "findings", "assessed_at", "task_eligibility"]), issues);
  if (assessment.schema_version !== "cardiosignal.signal-integrity-assessment/1.0") issues.push("schema_version is unsupported");
  requireString(assessment.assessment_id, "assessment_id", issues);
  requireString(assessment.channel_id, "channel_id", issues);
  requireString(assessment.algorithm_version, "algorithm_version", issues);
  requireEnum(assessment.structural_status, new Set(["valid", "invalid", "incomplete", "requires_review"]), "structural_status", issues);
  if (requireArray(assessment.findings, "findings", issues)) assessment.findings.forEach((v, i) => requireString(v, `findings[${i}]`, issues));
  requireDateTime(assessment.assessed_at, "assessed_at", issues);
  if (assessment.task_eligibility !== undefined && !isRecord(assessment.task_eligibility)) issues.push("task_eligibility must be an object");
  throwIfIssues(name, issues);
  return assessment;
}