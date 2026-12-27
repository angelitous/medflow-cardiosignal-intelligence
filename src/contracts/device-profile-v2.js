const FIELD_STATES = new Set(["PRESENT", "ABSENT", "UNKNOWN", "NOT_APPLICABLE", "INVALID", "REQUIRES_REVIEW"]);
const VALIDATION_STATES = new Set(["PASS", "FAIL", "NOT_RUN", "NOT_ESTABLISHED", "NOT_APPLICABLE", "REQUIRES_REVIEW"]);
const SAMPLE_INTERPRETATIONS = new Set(["SB", "UB", "SS", "US", "SL", "UL", "SV", "UV"]);
const PROFILE_STATUSES = new Set(["uncharacterized", "partially_characterized", "characterized", "retired"]);
const UID_PATTERN = /^[0-9]+(?:\.[0-9]+)+$/;
const CODE_SET_ROLES = new Set(["CHANNEL_SOURCE", "CONCEPT_NAME", "UNSCOPED", "MEASUREMENT_UNITS", "CHANNEL_SENSITIVITY_UNITS"]);
const CODE_SET_CONTEXT_STATES = new Set(["EXPLICIT_SEQUENCE_CONTEXT", "NOT_IDENTIFIED"]);

export class DeviceProfileV2ValidationError extends Error {
  constructor(issues) {
    super(`DeviceProfile v2 contract is invalid: ${issues.join("; ")}`);
    this.name = "DeviceProfileV2ValidationError";
    this.issues = issues;
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function addIssue(issues, path, message) {
  issues.push(`${path} ${message}`);
}

function checkKeys(value, allowed, path, issues) {
  if (!isRecord(value)) {
    addIssue(issues, path, "must be an object");
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) addIssue(issues, `${path}.${key}`, "is not allowed");
  }
  return true;
}

function requireString(value, path, issues) {
  if (typeof value !== "string" || value.trim().length === 0) {
    addIssue(issues, path, "must be a non-empty string");
    return false;
  }
  return true;
}

function requirePositiveInteger(value, path, issues) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    addIssue(issues, path, "must be a positive safe integer");
    return false;
  }
  return true;
}

function requireFiniteNumber(value, path, issues, { positive = false, nonNegative = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    addIssue(issues, path, "must be a finite number");
    return false;
  }
  if (positive && value <= 0) addIssue(issues, path, "must be greater than zero");
  if (nonNegative && value < 0) addIssue(issues, path, "must be non-negative");
  return true;
}

function validateObservation(observation, path, evidenceIds, issues) {
  if (!checkKeys(observation, new Set(["status", "value", "evidence_ref"]), path, issues)) return;
  if (!FIELD_STATES.has(observation.status)) {
    addIssue(issues, `${path}.status`, "has an unsupported field state");
    return;
  }
  if (observation.evidence_ref !== null && observation.evidence_ref !== undefined) {
    if (!evidenceIds.has(observation.evidence_ref)) {
      addIssue(issues, `${path}.evidence_ref`, "does not resolve to evidence in this profile");
    }
  }
  const hasEvidence = typeof observation.evidence_ref === "string" && evidenceIds.has(observation.evidence_ref);
  if (observation.status === "PRESENT" || observation.status === "INVALID" || observation.status === "REQUIRES_REVIEW") {
    if (observation.value === null || observation.value === undefined) addIssue(issues, `${path}.value`, "must be supplied for this field state");
    if (!hasEvidence) addIssue(issues, `${path}.evidence_ref`, "must identify supporting evidence for this field state");
  } else if (observation.status === "ABSENT") {
    if (observation.value !== null) addIssue(issues, `${path}.value`, "must be null when the field is documented as absent");
    if (!hasEvidence) addIssue(issues, `${path}.evidence_ref`, "must identify evidence that establishes absence");
  } else if (observation.status === "UNKNOWN") {
    if (observation.value !== null) addIssue(issues, `${path}.value`, "must be null when the field is unknown");
    if (observation.evidence_ref !== null) addIssue(issues, `${path}.evidence_ref`, "must be null when no evidence establishes the field");
  } else if (observation.status === "NOT_APPLICABLE") {
    if (observation.value !== null) addIssue(issues, `${path}.value`, "must be null when the field is not applicable");
  }
}

function validateEvidence(evidence, issues) {
  const allowed = new Set(["evidence_id", "kind", "title", "document_id", "revision", "source_uri", "retrieved_at", "pages", "content_sha256", "content_sha256_status", "reuse_policy"]);
  if (!checkKeys(evidence, allowed, "evidence[]", issues)) return;
  for (const key of ["evidence_id", "kind", "title", "document_id", "revision", "source_uri", "retrieved_at", "content_sha256_status", "reuse_policy"]) {
    requireString(evidence[key], `evidence[].${key}`, issues);
  }
  if (!Array.isArray(evidence.pages) || evidence.pages.length === 0 || evidence.pages.some(page => !Number.isSafeInteger(page) || page < 1)) {
    addIssue(issues, "evidence[].pages", "must contain positive page numbers");
  }
  if (evidence.content_sha256 !== null && (typeof evidence.content_sha256 !== "string" || !/^[a-f\\d]{64}$/i.test(evidence.content_sha256))) {
    addIssue(issues, "evidence[].content_sha256", "must be null or a 64-character SHA-256 digest");
  }
  if (evidence.content_sha256_status === "CALCULATED" && evidence.content_sha256 === null) {
    addIssue(issues, "evidence[].content_sha256", "is required when the hash status is CALCULATED");
  }
  if (evidence.content_sha256_status === "NOT_CALCULATED" && evidence.content_sha256 !== null) {
    addIssue(issues, "evidence[].content_sha256", "must be null when the hash status is NOT_CALCULATED");
  }
}

function validateChannel(channel, index, evidenceIds, issues) {
  const path = `waveform_profiles[].channels[${index}]`;
  if (!checkKeys(channel, new Set(["index", "label", "source_code", "evidence_ref"]), path, issues)) return;
  requirePositiveInteger(channel.index, `${path}.index`, issues);
  requireString(channel.label, `${path}.label`, issues);
  requireString(channel.evidence_ref, `${path}.evidence_ref`, issues);
  if (!evidenceIds.has(channel.evidence_ref)) addIssue(issues, `${path}.evidence_ref`, "does not resolve to profile evidence");
  if (checkKeys(channel.source_code, new Set(["code_value", "coding_scheme", "coding_scheme_version", "code_meaning"]), `${path}.source_code`, issues)) {
    for (const key of ["code_value", "coding_scheme", "coding_scheme_version", "code_meaning"]) {
      requireString(channel.source_code[key], `${path}.source_code.${key}`, issues);
    }
  }
}

function validateWaveformProfile(profile, index, evidenceIds, sopClassUids, issues) {
  const path = `waveform_profiles[${index}]`;
  const allowed = new Set(["profile_id", "sop_class_uid", "channels", "groups", "channel_sensitivity", "channel_sensitivity_unit", "channel_sensitivity_correction_factor", "channel_baseline", "channel_sample_skew", "channel_status", "filter_options"]);
  if (!checkKeys(profile, allowed, path, issues)) return;
  requireString(profile.profile_id, `${path}.profile_id`, issues);
  if (!UID_PATTERN.test(String(profile.sop_class_uid ?? "")) || !sopClassUids.has(profile.sop_class_uid)) {
    addIssue(issues, `${path}.sop_class_uid`, "must reference a SOP Class declared by this profile");
  }
  if (!Array.isArray(profile.channels) || profile.channels.length === 0) {
    addIssue(issues, `${path}.channels`, "must contain at least one channel");
  } else {
    profile.channels.forEach((channel, channelIndex) => validateChannel(channel, channelIndex, evidenceIds, issues));
    const indexes = profile.channels.map(channel => channel.index);
    const labels = profile.channels.map(channel => channel.label);
    if (new Set(indexes).size !== indexes.length) addIssue(issues, `${path}.channels`, "contains duplicate channel indexes");
    if (new Set(labels).size !== labels.length) addIssue(issues, `${path}.channels`, "contains duplicate channel labels");
  }

  if (!Array.isArray(profile.groups) || profile.groups.length === 0) {
    addIssue(issues, `${path}.groups`, "must contain at least one multiplex group");
  } else {
    profile.groups.forEach((group, groupIndex) => {
      const groupPath = `${path}.groups[${groupIndex}]`;
      if (!checkKeys(group, new Set(["originality", "number_of_channels", "number_of_samples", "sampling_frequency_hz", "waveform_bits_allocated", "waveform_bits_stored", "sample_interpretation"]), groupPath, issues)) return;
      for (const key of ["originality", "number_of_channels", "number_of_samples", "sampling_frequency_hz", "waveform_bits_allocated", "waveform_bits_stored", "sample_interpretation"]) {
        validateObservation(group[key], `${groupPath}.${key}`, evidenceIds, issues);
      }
      const channels = group.number_of_channels?.value;
      if (group.number_of_channels?.status === "PRESENT" && channels !== profile.channels?.length) {
        addIssue(issues, `${groupPath}.number_of_channels`, "does not match the documented channel roster length");
      }
      const allocated = group.waveform_bits_allocated?.value;
      const stored = group.waveform_bits_stored?.value;
      if (Number.isSafeInteger(allocated) && Number.isSafeInteger(stored) && (stored < 1 || stored > allocated)) {
        addIssue(issues, `${groupPath}.waveform_bits_stored`, "must be between 1 and Waveform Bits Allocated");
      }
      const frequency = group.sampling_frequency_hz?.value;
      if (frequency !== null && frequency !== undefined) requireFiniteNumber(frequency, `${groupPath}.sampling_frequency_hz.value`, issues, { positive: true });
      for (const key of ["number_of_channels", "number_of_samples", "waveform_bits_allocated", "waveform_bits_stored"]) {
        const value = group[key]?.value;
        if (value !== null && value !== undefined) requirePositiveInteger(value, `${groupPath}.${key}.value`, issues);
      }
      if (group.sample_interpretation?.status === "PRESENT" && !SAMPLE_INTERPRETATIONS.has(group.sample_interpretation.value)) {
        addIssue(issues, `${groupPath}.sample_interpretation.value`, "is not a supported linear sample interpretation");
      }
    });
  }

  for (const key of ["channel_sensitivity", "channel_sensitivity_unit", "channel_sensitivity_correction_factor", "channel_baseline", "channel_sample_skew", "channel_status"]) {
    validateObservation(profile[key], `${path}.${key}`, evidenceIds, issues);
  }
  if (profile.channel_sensitivity?.status === "PRESENT") requireFiniteNumber(profile.channel_sensitivity.value, `${path}.channel_sensitivity.value`, issues, { positive: true });
  if (profile.channel_sensitivity_correction_factor?.status === "PRESENT") requireFiniteNumber(profile.channel_sensitivity_correction_factor.value, `${path}.channel_sensitivity_correction_factor.value`, issues, { positive: true });
  if (profile.channel_baseline?.status === "PRESENT") requireFiniteNumber(profile.channel_baseline.value, `${path}.channel_baseline.value`, issues);
  if (profile.channel_sample_skew?.status === "PRESENT") requireFiniteNumber(profile.channel_sample_skew.value, `${path}.channel_sample_skew.value`, issues);
  if (profile.channel_sensitivity_unit?.status === "PRESENT") {
    const unit = profile.channel_sensitivity_unit.value;
    if (!isRecord(unit) || !["code_value", "coding_scheme_designator", "coding_scheme_version", "code_meaning"].every(key => typeof unit[key] === "string" && unit[key].trim() !== "")) {
      addIssue(issues, `${path}.channel_sensitivity_unit.value`, "must preserve the complete coded unit identity");
    }
  }
  if (checkKeys(profile.filter_options, new Set(["low_frequency_hz", "high_frequency_hz", "notch_frequency_hz"]), `${path}.filter_options`, issues)) {
    for (const key of ["low_frequency_hz", "high_frequency_hz", "notch_frequency_hz"]) {
      validateObservation(profile.filter_options[key], `${path}.filter_options.${key}`, evidenceIds, issues);
      const value = profile.filter_options[key]?.value;
      if (profile.filter_options[key]?.status === "PRESENT" && (!Array.isArray(value) || value.some(item => typeof item !== "number" || !Number.isFinite(item) || item < 0))) {
        addIssue(issues, `${path}.filter_options.${key}.value`, "must be an array of non-negative finite alternatives");
      }
    }
  }
}


function validateManufacturerDocumentedCodedValueSets(sets, evidenceIds, issues) {
  if (!Array.isArray(sets) || sets.length === 0) {
    addIssue(issues, "manufacturer_documented_coded_value_sets", "must be a non-empty array when supplied");
    return;
  }
  const setIds = new Set();
  sets.forEach((set, index) => {
    const path = `manufacturer_documented_coded_value_sets[${index}]`;
    if (!checkKeys(set, new Set(["set_id", "sequence_name", "sequence_tag", "role", "context_status", "source_pages", "entries", "evidence_ref"]), path, issues)) return;
    requireString(set.set_id, `${path}.set_id`, issues);
    requireString(set.sequence_name, `${path}.sequence_name`, issues);
    if (setIds.has(set.set_id)) addIssue(issues, `${path}.set_id`, "is duplicated");
    setIds.add(set.set_id);
    if (!CODE_SET_ROLES.has(set.role)) addIssue(issues, `${path}.role`, "is unsupported");
    if (!CODE_SET_CONTEXT_STATES.has(set.context_status)) addIssue(issues, `${path}.context_status`, "is unsupported");
    if (set.context_status === "EXPLICIT_SEQUENCE_CONTEXT") {
      if (typeof set.sequence_tag !== "string" || !/^[0-9A-Fa-f]{8}$/.test(set.sequence_tag)) {
        addIssue(issues, `${path}.sequence_tag`, "must be an eight-character hexadecimal tag for explicit sequence context");
      }
      if (set.role === "UNSCOPED") addIssue(issues, `${path}.role`, "cannot be UNSCOPED when sequence context is explicit");
    } else if (set.context_status === "NOT_IDENTIFIED") {
      if (set.sequence_tag !== null) addIssue(issues, `${path}.sequence_tag`, "must be null when source context is not identified");
      if (set.role !== "UNSCOPED") addIssue(issues, `${path}.role`, "must be UNSCOPED when source context is not identified");
    }
    if (!Array.isArray(set.source_pages) || set.source_pages.length === 0 || set.source_pages.some(page => !Number.isSafeInteger(page) || page < 1)) {
      addIssue(issues, `${path}.source_pages`, "must contain positive source page numbers");
    } else if (new Set(set.source_pages).size !== set.source_pages.length) {
      addIssue(issues, `${path}.source_pages`, "must not contain duplicate page numbers");
    }
    requireString(set.evidence_ref, `${path}.evidence_ref`, issues);
    if (!evidenceIds.has(set.evidence_ref)) addIssue(issues, `${path}.evidence_ref`, "does not resolve to profile evidence");
    if (!Array.isArray(set.entries) || set.entries.length === 0) {
      addIssue(issues, `${path}.entries`, "must contain at least one coded value");
    } else set.entries.forEach((entry, entryIndex) => {
      const entryPath = `${path}.entries[${entryIndex}]`;
      if (!checkKeys(entry, new Set(["code_value", "coding_scheme_designator", "coding_scheme_version", "code_meaning", "condition", "source_comment", "evidence_ref"]), entryPath, issues)) return;
      for (const key of ["code_value", "coding_scheme_designator", "code_meaning"]) {
        requireString(entry[key], `${entryPath}.${key}`, issues);
      }
      if (entry.coding_scheme_version !== null && entry.coding_scheme_version !== undefined) {
        requireString(entry.coding_scheme_version, `${entryPath}.coding_scheme_version`, issues);
      } else if (entry.coding_scheme_version === undefined) {
        addIssue(issues, `${entryPath}.coding_scheme_version`, "must be explicitly supplied as a string or null");
      }
      for (const key of ["condition", "source_comment"]) {
        if (entry[key] !== null && entry[key] !== undefined && typeof entry[key] !== "string") {
          addIssue(issues, `${entryPath}.${key}`, "must be a string or null");
        }
      }
      requireString(entry.evidence_ref, `${entryPath}.evidence_ref`, issues);
      if (!evidenceIds.has(entry.evidence_ref)) addIssue(issues, `${entryPath}.evidence_ref`, "does not resolve to profile evidence");
    });
  });
}

export function validateDeviceProfileV2(profile) {
  const issues = [];
  const topLevel = new Set(["schema_version", "profile_id", "profile_status", "evidence", "identity", "interfaces", "waveform_profiles", "manufacturer_documented_coded_value_sets", "evidence_assessment", "known_limitations"]);
  if (!checkKeys(profile, topLevel, "profile", issues)) throw new DeviceProfileV2ValidationError(issues);
  if (profile.schema_version !== "cardiosignal.device-profile/2.0") addIssue(issues, "schema_version", "must be cardiosignal.device-profile/2.0");
  requireString(profile.profile_id, "profile_id", issues);
  if (!PROFILE_STATUSES.has(profile.profile_status)) addIssue(issues, "profile_status", "is unsupported");

  if (!Array.isArray(profile.evidence) || profile.evidence.length === 0) {
    addIssue(issues, "evidence", "must contain at least one evidence record");
  }
  const evidenceIds = new Set();
  for (const evidence of profile.evidence ?? []) {
    validateEvidence(evidence, issues);
    if (typeof evidence?.evidence_id === "string") {
      if (evidenceIds.has(evidence.evidence_id)) addIssue(issues, "evidence", "contains duplicate evidence_id values");
      evidenceIds.add(evidence.evidence_id);
    }
  }

  if (checkKeys(profile.identity, new Set(["manufacturer", "model_names", "hardware_revision", "software_version", "dicom_implementation_version", "device_serial_number"]), "identity", issues)) {
    for (const key of ["manufacturer", "model_names", "hardware_revision", "software_version", "dicom_implementation_version", "device_serial_number"]) {
      validateObservation(profile.identity[key], `identity.${key}`, evidenceIds, issues);
    }
    if (profile.identity.model_names?.status === "PRESENT" && (!Array.isArray(profile.identity.model_names.value) || profile.identity.model_names.value.length === 0 || profile.identity.model_names.value.some(name => typeof name !== "string" || name.trim() === ""))) {
      addIssue(issues, "identity.model_names.value", "must contain one or more non-empty model names");
    }
  }

  const sopClassUids = new Set();
  if (checkKeys(profile.interfaces, new Set(["modality", "sop_classes", "transfer_syntaxes", "compression_support"]), "interfaces", issues)) {
    validateObservation(profile.interfaces.modality, "interfaces.modality", evidenceIds, issues);
    validateObservation(profile.interfaces.compression_support, "interfaces.compression_support", evidenceIds, issues);
    if (!Array.isArray(profile.interfaces.sop_classes) || profile.interfaces.sop_classes.length === 0) {
      addIssue(issues, "interfaces.sop_classes", "must contain at least one SOP Class");
    } else profile.interfaces.sop_classes.forEach((sop, index) => {
      const path = `interfaces.sop_classes[${index}]`;
      if (!checkKeys(sop, new Set(["uid", "name", "service_user_scu", "service_provider_scp", "evidence_ref"]), path, issues)) return;
      if (!UID_PATTERN.test(String(sop.uid ?? ""))) addIssue(issues, `${path}.uid`, "must be a dotted numeric UID");
      else if (sopClassUids.has(sop.uid)) addIssue(issues, `${path}.uid`, "is duplicated");
      else sopClassUids.add(sop.uid);
      requireString(sop.name, `${path}.name`, issues);
      validateObservation(sop.service_user_scu, `${path}.service_user_scu`, evidenceIds, issues);
      validateObservation(sop.service_provider_scp, `${path}.service_provider_scp`, evidenceIds, issues);
      if (typeof sop.evidence_ref !== "string" || !evidenceIds.has(sop.evidence_ref)) addIssue(issues, `${path}.evidence_ref`, "must resolve to profile evidence");
      for (const role of ["service_user_scu", "service_provider_scp"]) {
        if (sop[role]?.status === "PRESENT" && typeof sop[role].value !== "boolean") addIssue(issues, `${path}.${role}.value`, "must be boolean");
      }
    });
    if (!Array.isArray(profile.interfaces.transfer_syntaxes) || profile.interfaces.transfer_syntaxes.length === 0) {
      addIssue(issues, "interfaces.transfer_syntaxes", "must contain at least one Transfer Syntax");
    } else profile.interfaces.transfer_syntaxes.forEach((syntax, index) => {
      const path = `interfaces.transfer_syntaxes[${index}]`;
      if (!checkKeys(syntax, new Set(["uid", "name", "device_support", "cardiosignal_parser_support", "evidence_ref"]), path, issues)) return;
      if (!UID_PATTERN.test(String(syntax.uid ?? ""))) addIssue(issues, `${path}.uid`, "must be a dotted numeric UID");
      requireString(syntax.name, `${path}.name`, issues);
      validateObservation(syntax.device_support, `${path}.device_support`, evidenceIds, issues);
      if (syntax.device_support?.status === "PRESENT" && typeof syntax.device_support.value !== "boolean") addIssue(issues, `${path}.device_support.value`, "must be boolean");
      if (!new Set(["SUPPORTED", "NOT_SUPPORTED", "NOT_ASSESSED"]).has(syntax.cardiosignal_parser_support)) addIssue(issues, `${path}.cardiosignal_parser_support`, "has an unsupported parser capability status");
      if (typeof syntax.evidence_ref !== "string" || !evidenceIds.has(syntax.evidence_ref)) addIssue(issues, `${path}.evidence_ref`, "must resolve to profile evidence");
    });
  }

  if (!Array.isArray(profile.waveform_profiles) || profile.waveform_profiles.length === 0) {
    addIssue(issues, "waveform_profiles", "must contain at least one waveform profile");
  } else {
    const ids = new Set();
    profile.waveform_profiles.forEach((waveformProfile, index) => {
      if (ids.has(waveformProfile?.profile_id)) addIssue(issues, "waveform_profiles", "contains duplicate profile_id values");
      ids.add(waveformProfile?.profile_id);
      validateWaveformProfile(waveformProfile, index, evidenceIds, sopClassUids, issues);
    });
  }

  if (profile.manufacturer_documented_coded_value_sets !== undefined) {
    validateManufacturerDocumentedCodedValueSets(profile.manufacturer_documented_coded_value_sets, evidenceIds, issues);
  }

  const assessmentKeys = [
    "manufacturer_conformance_statement_review", "actual_device_instance", "file_integrity", "format_validity",
    "parser_correctness", "decoder_correctness", "cross_parser_concordance", "waveform_integrity", "units",
    "physical_calibration", "metrology", "external_device_interoperability", "clinical_validation"
  ];
  if (checkKeys(profile.evidence_assessment, new Set(assessmentKeys), "evidence_assessment", issues)) {
    for (const key of assessmentKeys) {
      if (!VALIDATION_STATES.has(profile.evidence_assessment[key])) addIssue(issues, `evidence_assessment.${key}`, "has an unsupported validation state");
    }
  }
  if (!Array.isArray(profile.known_limitations) || profile.known_limitations.some(item => typeof item !== "string" || item.trim() === "")) {
    addIssue(issues, "known_limitations", "must be an array of non-empty strings");
  }
  if (profile.profile_status === "characterized") {
    for (const key of ["actual_device_instance", "file_integrity", "parser_correctness", "decoder_correctness", "physical_calibration", "metrology", "external_device_interoperability"]) {
      if (profile.evidence_assessment?.[key] !== "PASS") addIssue(issues, "profile_status", `cannot be characterized while evidence_assessment.${key} is not PASS`);
    }
  }
  if (issues.length > 0) throw new DeviceProfileV2ValidationError(issues);
  return profile;
}
