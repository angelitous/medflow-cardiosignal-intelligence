import { validateDeviceProfileV2 } from "../contracts/device-profile-v2.js";

function normalizeTag(value) {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/[(),\\s]/g, "").toUpperCase();
  return /^[0-9A-F]{8}$/.test(normalized) ? normalized : null;
}

function frozenResult(status, values = {}) {
  return Object.freeze({
    status,
    decision_scope: "DOCUMENTATION_LOOKUP_ONLY_NOT_A_DICOM_VALIDITY_OR_CLINICAL_DECISION",
    ...values
  });
}

/**
 * Resolve a coded value only against an explicitly scoped, manufacturer-documented
 * code set. Reported metadata must exactly match the documentation profile identity.
 * Code Meaning is compared for display/provenance only and never participates in identity.
 */
export function resolveManufacturerDocumentedCode({
  profile,
  deviceIdentity,
  sequenceTag,
  codeValue,
  codingSchemeDesignator,
  codingSchemeVersion = null,
  codeMeaning = null
} = {}) {
  if (!profile || typeof profile !== "object") {
    return frozenResult("PROFILE_REQUIRED");
  }
  validateDeviceProfileV2(profile);

  const identity = profile.identity;
  const reportedManufacturer = deviceIdentity?.manufacturer;
  const reportedModel = deviceIdentity?.model;
  const reportedSoftwareVersion = deviceIdentity?.softwareVersion;
  if (![reportedManufacturer, reportedModel, reportedSoftwareVersion].every(value => typeof value === "string" && value.trim() !== "")) {
    return frozenResult("DEVICE_IDENTITY_INSUFFICIENT", { identity_authenticity: "NOT_VERIFIED" });
  }
  const expectedModels = identity.model_names?.status === "PRESENT" ? identity.model_names.value : [];
  const exactProfileIdentity = identity.manufacturer?.status === "PRESENT"
    && identity.software_version?.status === "PRESENT"
    && identity.manufacturer.value === reportedManufacturer
    && expectedModels.includes(reportedModel)
    && identity.software_version.value === reportedSoftwareVersion;
  if (!exactProfileIdentity) {
    return frozenResult("DEVICE_IDENTITY_DOES_NOT_MATCH_PROFILE", {
      profile_id: profile.profile_id,
      identity_authenticity: "NOT_VERIFIED"
    });
  }

  const tag = normalizeTag(sequenceTag);
  if (!tag) {
    return frozenResult(sequenceTag === undefined || sequenceTag === null ? "SEQUENCE_CONTEXT_REQUIRED" : "INVALID_SEQUENCE_TAG", {
      profile_id: profile.profile_id,
      identity_authenticity: "NOT_VERIFIED"
    });
  }
  if (typeof codeValue !== "string" || codeValue.length === 0
    || typeof codingSchemeDesignator !== "string" || codingSchemeDesignator.length === 0) {
    return frozenResult("CODE_IDENTITY_INCOMPLETE", { profile_id: profile.profile_id });
  }

  const sets = profile.manufacturer_documented_coded_value_sets ?? [];
  const matchingSets = sets.filter(set =>
    set.context_status === "EXPLICIT_SEQUENCE_CONTEXT"
    && normalizeTag(set.sequence_tag) === tag
  );
  if (matchingSets.length === 0) {
    return frozenResult("NO_DOCUMENTED_CODE_SET_FOR_SEQUENCE", {
      profile_id: profile.profile_id,
      sequence_tag: tag,
      identity_authenticity: "NOT_VERIFIED"
    });
  }
  if (matchingSets.length > 1) {
    return frozenResult("AMBIGUOUS_DOCUMENTED_CODE_SET", {
      profile_id: profile.profile_id,
      sequence_tag: tag,
      set_ids: Object.freeze(matchingSets.map(set => set.set_id).sort())
    });
  }

  const selectedSet = matchingSets[0];
  const candidates = selectedSet.entries.filter(entry =>
    entry.code_value === codeValue
    && entry.coding_scheme_designator === codingSchemeDesignator
  );
  if (candidates.length === 0) {
    return frozenResult("CODE_NOT_IN_DOCUMENTED_SET", {
      profile_id: profile.profile_id,
      set_id: selectedSet.set_id,
      sequence_tag: tag,
      code_identity: Object.freeze({ code_value: codeValue, coding_scheme_designator: codingSchemeDesignator }),
      validity_assessment: "NOT_PERFORMED"
    });
  }
  if (candidates.length > 1) {
    return frozenResult("IDENTITY_COLLISION_REQUIRES_REVIEW", {
      profile_id: profile.profile_id,
      set_id: selectedSet.set_id,
      sequence_tag: tag,
      code_identity: Object.freeze({ code_value: codeValue, coding_scheme_designator: codingSchemeDesignator }),
      candidate_meanings: Object.freeze(candidates.map(entry => entry.code_meaning)),
      candidate_conditions: Object.freeze(candidates.map(entry => entry.condition)),
      validity_assessment: "NOT_PERFORMED"
    });
  }

  const source = candidates[0];
  let status = "DOCUMENTED_EXACT_MATCH";
  if (source.coding_scheme_version !== null && source.coding_scheme_version !== codingSchemeVersion) {
    status = codingSchemeVersion === null ? "DOCUMENTED_MATCH_VERSION_UNCONFIRMED" : "DOCUMENTED_CODE_VERSION_MISMATCH";
  } else if (source.coding_scheme_version === null) {
    status = "DOCUMENTED_MATCH_VERSION_NOT_STATED_BY_SOURCE";
  }
  const meaningAssessment = typeof codeMeaning !== "string" || codeMeaning.length === 0
    ? "DISPLAY_TEXT_NOT_PROVIDED"
    : codeMeaning === source.code_meaning
      ? "DISPLAY_TEXT_MATCHES_PUBLISHED"
      : "DISPLAY_TEXT_DIFFERS_FROM_PUBLISHED";

  return frozenResult(status, {
    profile_id: profile.profile_id,
    set_id: selectedSet.set_id,
    sequence_tag: tag,
    code_identity: Object.freeze({
      code_value: source.code_value,
      coding_scheme_designator: source.coding_scheme_designator,
      coding_scheme_version: source.coding_scheme_version
    }),
    published_code_meaning: source.code_meaning,
    observed_code_meaning: codeMeaning,
    code_meaning_assessment: meaningAssessment,
    source_evidence_ref: source.evidence_ref,
    source_pages: Object.freeze([...selectedSet.source_pages]),
    identity_authenticity: "NOT_VERIFIED",
    device_compatibility: "NOT_ESTABLISHED",
    validity_assessment: "NOT_PERFORMED"
  });
}
