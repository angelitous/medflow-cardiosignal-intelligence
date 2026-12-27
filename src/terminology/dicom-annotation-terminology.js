import registry from "../../terminology/dicom-waveform-annotation-registry.v1.json" with { type: "json" };

export const DEFAULT_DICOM_WAVEFORM_ANNOTATION_REGISTRY = registry;
const CODE_VALUE_FIELDS = Object.freeze(["codeValue", "longCodeValue", "urnCodeValue"]);

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function extractCodeIdentity(entry) {
  const present = CODE_VALUE_FIELDS.filter((field) => nonEmptyString(entry?.[field]));
  if (present.length !== 1) {
    return {
      valid: false,
      reason: "EXACTLY_ONE_CODE_VALUE_FORM_REQUIRED",
      identity: null
    };
  }
  const [field] = present;
  const value = entry[field];
  if ((field === "codeValue" || field === "longCodeValue") && !nonEmptyString(entry.codingSchemeDesignator)) {
    return { valid: false, reason: "CODING_SCHEME_DESIGNATOR_REQUIRED", identity: null };
  }
  if (field === "codeValue" && value.length > 16) {
    return { valid: false, reason: "SHORT_CODE_VALUE_EXCEEDS_SH_LENGTH", identity: null };
  }
  if ((field === "codeValue" || field === "longCodeValue") && /^(urn:|https?:\/\/)/i.test(value)) {
    return { valid: false, reason: "URN_OR_URL_MUST_USE_URN_CODE_VALUE", identity: null };
  }
  if (field === "urnCodeValue" && !/^(urn:|https?:\/\/)/i.test(value)) {
    return { valid: false, reason: "URN_CODE_VALUE_MUST_BE_URN_OR_URL", identity: null };
  }
  return {
    valid: true,
    reason: null,
    identity: Object.freeze({
      value_form: field,
      value,
      coding_scheme_designator: nonEmptyString(entry.codingSchemeDesignator) ? entry.codingSchemeDesignator : null,
      coding_scheme_version: nonEmptyString(entry.codingSchemeVersion) ? entry.codingSchemeVersion : null
    })
  };
}

function expectedContext(role, sopClassUID, activeRegistry) {
  if (role === "measurement_units") {
    return activeRegistry.context_groups["82"];
  }
  if (role === "concept_name" && nonEmptyString(sopClassUID)) {
    const profile = activeRegistry.sop_class_profiles[sopClassUID];
    const context = profile?.concept_name_context;
    if (context) return activeRegistry.context_groups[context.context_identifier] ?? null;
  }
  return null;
}

function isExtensionDeclaration(entry) {
  const flag = entry.contextGroupExtensionFlag ?? null;
  const localVersion = entry.contextGroupLocalVersion ?? null;
  const creator = entry.contextGroupExtensionCreatorUID ?? null;
  if (flag === null || flag === undefined || flag === "") {
    if (localVersion || creator) return { state: "ORPHAN_EXTENSION_PROVENANCE", valid: false };
    return { state: "NOT_DECLARED", valid: true };
  }
  if (flag === "N") {
    if (localVersion || creator) return { state: "PROVENANCE_PRESENT_WITHOUT_EXTENSION_FLAG", valid: false };
    return { state: "NOT_EXTENDED", valid: true };
  }
  if (flag !== "Y") return { state: "INVALID_EXTENSION_FLAG", valid: false };
  if (!nonEmptyString(localVersion) || !nonEmptyString(creator)) {
    return { state: "EXTENSION_PROVENANCE_INCOMPLETE", valid: false };
  }
  return { state: "PRIVATE_EXTENSION_DECLARED_UNVERIFIED", valid: true };
}

function assessContextDeclaration(entry, expected, codeGroup) {
  const identifier = entry.contextIdentifier ?? null;
  const mappingResource = entry.mappingResource ?? null;
  const version = entry.contextGroupVersion ?? null;
  const contextUid = entry.contextUID ?? null;
  const mappingResourceUid = entry.mappingResourceUID ?? null;
  const extension = isExtensionDeclaration(entry);
  const anyContextField = [identifier, mappingResource, version, contextUid, mappingResourceUid].some(nonEmptyString);

  if (!anyContextField) {
    return {
      state: expected ? "IOD_BASELINE_CONTEXT_INFERRED" : "NO_EXPLICIT_OR_IOD_BASELINE_CONTEXT",
      explicit: false,
      expected_context_identifier: expected?.context_identifier ?? null,
      observed_context_identifier: null,
      observed_mapping_resource: null,
      observed_context_group_version: null,
      observed_context_uid: null,
      extension
    };
  }
  if (!nonEmptyString(identifier) || !nonEmptyString(mappingResource) || !nonEmptyString(version)) {
    return {
      state: "CONTEXT_DECLARATION_INCOMPLETE",
      explicit: true,
      expected_context_identifier: expected?.context_identifier ?? null,
      observed_context_identifier: identifier,
      observed_mapping_resource: mappingResource,
      observed_context_group_version: version,
      observed_context_uid: contextUid,
      extension
    };
  }
  if (!extension.valid) {
    return {
      state: "CONTEXT_EXTENSION_PROVENANCE_INVALID",
      explicit: true,
      expected_context_identifier: expected?.context_identifier ?? null,
      observed_context_identifier: identifier,
      observed_mapping_resource: mappingResource,
      observed_context_group_version: version,
      observed_context_uid: contextUid,
      extension
    };
  }
  if (expected && identifier !== expected.context_identifier) {
    return {
      state: "CONTEXT_DOES_NOT_MATCH_ATTRIBUTE_ROLE_BASELINE",
      explicit: true,
      expected_context_identifier: expected.context_identifier,
      observed_context_identifier: identifier,
      observed_mapping_resource: mappingResource,
      observed_context_group_version: version,
      observed_context_uid: contextUid,
      extension
    };
  }
  if (mappingResource !== (expected?.mapping_resource ?? codeGroup?.mapping_resource ?? "DCMR")) {
    return {
      state: "MAPPING_RESOURCE_MISMATCH",
      explicit: true,
      expected_context_identifier: expected?.context_identifier ?? null,
      observed_context_identifier: identifier,
      observed_mapping_resource: mappingResource,
      observed_context_group_version: version,
      observed_context_uid: contextUid,
      extension
    };
  }
  if (expected?.context_group_version && version !== expected.context_group_version) {
    return {
      state: "CONTEXT_GROUP_VERSION_MISMATCH",
      explicit: true,
      expected_context_identifier: expected.context_identifier,
      observed_context_identifier: identifier,
      observed_mapping_resource: mappingResource,
      observed_context_group_version: version,
      observed_context_uid: contextUid,
      extension
    };
  }
  if (expected?.context_uid && contextUid && contextUid !== expected.context_uid) {
    return {
      state: "CONTEXT_UID_MISMATCH",
      explicit: true,
      expected_context_identifier: expected.context_identifier,
      observed_context_identifier: identifier,
      observed_mapping_resource: mappingResource,
      observed_context_group_version: version,
      observed_context_uid: contextUid,
      extension
    };
  }
  if (expected?.context_uid && contextUid === null) {
    return {
      state: "EXPLICIT_CONTEXT_MATCH_UID_NOT_REPORTED",
      explicit: true,
      expected_context_identifier: expected.context_identifier,
      observed_context_identifier: identifier,
      observed_mapping_resource: mappingResource,
      observed_context_group_version: version,
      observed_context_uid: null,
      extension
    };
  }
  return {
    state: extension.state === "PRIVATE_EXTENSION_DECLARED_UNVERIFIED" ? extension.state : "EXPLICIT_CONTEXT_DECLARATION_MATCH",
    explicit: true,
    expected_context_identifier: expected?.context_identifier ?? null,
    observed_context_identifier: identifier,
    observed_mapping_resource: mappingResource,
    observed_context_group_version: version,
    observed_context_uid: contextUid,
    mapping_resource_uid: mappingResourceUid,
    extension
  };
}

function registryMatch(identity, activeRegistry) {
  if (!identity) return null;
  if (identity.value_form !== "codeValue") return null;
  const group = activeRegistry.context_groups["3335"];
  if (identity.coding_scheme_designator !== "MDC") return null;
  return group.terms.find((term) =>
    term.coding_scheme_designator === identity.coding_scheme_designator &&
    term.code_value === identity.value
  ) ?? null;
}

function resolveMembership(identity, context, expected, match) {
  const contextId = context.observed_context_identifier ?? expected?.context_identifier ?? null;
  if (contextId === "82") {
    if (identity?.coding_scheme_designator !== "UCUM") {
      return "CONTEXT_REQUIRES_UCUM_CASE_SENSITIVE_CODE";
    }
    return "UCUM_CASE_SENSITIVE_MEMBERSHIP_NOT_LOCALLY_VALIDATED";
  }
  if (contextId === "3335") {
    if (identity?.coding_scheme_designator !== "MDC") return "CODE_SCHEME_DIFFERS_FROM_CID_3335_BASE_SCHEME";
    if (match) return "BASE_SNAPSHOT_MEMBER";
    return "NOT_IN_BASE_SNAPSHOT_EXTENSIBLE_CONTEXT";
  }
  if (contextId) return "CONTEXT_MEMBERSHIP_NOT_MATERIALIZED";
  return "NO_LOCAL_CONTEXT_MEMBERSHIP_RULE";
}

/**
 * Resolves DICOM coded entries without using Code Meaning as identity.
 * Context Group declarations, coding-scheme version and local extension provenance
 * are retained as separate dimensions. This function does not interpret clinical meaning.
 */
export function resolveDicomCodeEntry(entry, {
  role,
  sopClassUID = null,
  registry: activeRegistry = DEFAULT_DICOM_WAVEFORM_ANNOTATION_REGISTRY
} = {}) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new TypeError("entry must be a DICOM Code Sequence Macro object");
  }
  const identityResult = extractCodeIdentity(entry);
  const identity = identityResult.identity;
  const expected = expectedContext(role, sopClassUID, activeRegistry);
  const contextGroup = (entry.contextIdentifier && activeRegistry.context_groups[entry.contextIdentifier])
    || expected
    || null;
  const context = assessContextDeclaration(entry, expected, contextGroup);
  const match = registryMatch(identity, activeRegistry);
  const schemeKnown = identity?.coding_scheme_designator
    ? Object.hasOwn(activeRegistry.coding_schemes, identity.coding_scheme_designator)
    : identity?.value_form === "urnCodeValue";
  let conceptResolution = "INVALID_CODE_IDENTITY";
  if (identityResult.valid) {
    if (identity.value_form !== "codeValue") conceptResolution = "CODE_VALUE_FORM_NOT_SEEDED";
    else if (!schemeKnown) conceptResolution = "UNKNOWN_CODING_SCHEME";
    else if (match) conceptResolution = "REGISTERED_EXACT_CODE";
    else conceptResolution = "UNREGISTERED_CODE_IN_KNOWN_SCHEME";
  }
  const membership = resolveMembership(identity, context, expected, match);
  const contextNeedsReview = [
    "CONTEXT_DECLARATION_INCOMPLETE","CONTEXT_EXTENSION_PROVENANCE_INVALID",
    "CONTEXT_DOES_NOT_MATCH_ATTRIBUTE_ROLE_BASELINE","MAPPING_RESOURCE_MISMATCH",
    "CONTEXT_GROUP_VERSION_MISMATCH","CONTEXT_UID_MISMATCH"
  ].includes(context.state);
  const membershipDelegatedWithoutLocalCatalogue =
    membership === "UCUM_CASE_SENSITIVE_MEMBERSHIP_NOT_LOCALLY_VALIDATED";
  return Object.freeze({
    schema_version: "cardiosignal.dicom-code-entry-terminology-resolution/1.0",
    role,
    source: Object.freeze({
      code_meaning: entry.codeMeaning ?? null,
      coding_scheme_designator: entry.codingSchemeDesignator ?? null,
      coding_scheme_version: entry.codingSchemeVersion ?? null,
      context_identifier: entry.contextIdentifier ?? null,
      context_uid: entry.contextUID ?? null,
      mapping_resource: entry.mappingResource ?? null,
      mapping_resource_uid: entry.mappingResourceUID ?? null,
      mapping_resource_name: entry.mappingResourceName ?? null,
      context_group_version: entry.contextGroupVersion ?? null,
      context_group_local_version: entry.contextGroupLocalVersion ?? null,
      context_group_extension_flag: entry.contextGroupExtensionFlag ?? null,
      context_group_extension_creator_uid: entry.contextGroupExtensionCreatorUID ?? null,
      value_forms: Object.freeze({
        code_value: entry.codeValue ?? null,
        long_code_value: entry.longCodeValue ?? null,
        urn_code_value: entry.urnCodeValue ?? null
      })
    }),
    code_identity: identity,
    identity_validation: identityResult.reason ?? "VALID",
    coding_scheme_version_state: identity?.coding_scheme_version
      ? "PRESERVED_NOT_USED_AS_CONTEXT_GROUP_VERSION"
      : "NOT_REPORTED",
    concept_resolution: conceptResolution,
    registered_concept: match ? Object.freeze({
      term_id: match.term_id,
      canonical_meaning: match.canonical_meaning,
      coding_scheme_designator: match.coding_scheme_designator,
      code_value: match.code_value,
      source: match.source
    }) : null,
    code_meaning_policy: "SOURCE_TEXT_PRESERVED_DISPLAY_ONLY_NOT_IDENTITY",
    expected_context: expected ? Object.freeze({
      mapping_resource: expected.mapping_resource,
      context_identifier: expected.context_identifier,
      context_uid: expected.context_uid ?? null,
      context_group_version: expected.context_group_version ?? null
    }) : null,
    context_declaration: Object.freeze(context),
    membership_assessment: membership,
    resolution_status: !identityResult.valid || contextNeedsReview
      ? "REQUIRES_REVIEW"
      : conceptResolution === "REGISTERED_EXACT_CODE" || membershipDelegatedWithoutLocalCatalogue
        ? "RESOLVED_WITH_DECLARED_LIMITATIONS"
        : "UNREGISTERED_OR_UNVERIFIED",
    automatic_semantic_interpretation: false
  });
}

export function resolveDicomAnnotationTerminology(annotation, {
  sopClassUID = null,
  registry: activeRegistry = DEFAULT_DICOM_WAVEFORM_ANNOTATION_REGISTRY
} = {}) {
  const one = (entries, role) => (Array.isArray(entries) ? entries : []).map((entry) =>
    resolveDicomCodeEntry(entry, { role, sopClassUID, registry: activeRegistry })
  );
  const roleResults = {
    concept_name: one(annotation.conceptNameCodeSequence, "concept_name"),
    concept_value: one(annotation.conceptCodeSequence, "concept_value"),
    modifiers: one(annotation.modifierCodeSequence, "modifier"),
    measurement_units: one(annotation.measurementUnitsCodeSequence, "measurement_units")
  };
  const invalid = Object.values(roleResults).flat().some((result) => result.resolution_status === "REQUIRES_REVIEW");
  const reviewUnknown = Object.values(roleResults).flat().some((result) =>
    ["UNREGISTERED_OR_UNVERIFIED"].includes(result.resolution_status)
  );
  return Object.freeze({
    schema_version: "cardiosignal.dicom-waveform-annotation-terminology-assessment/1.0",
    registry: Object.freeze({
      registry_id: activeRegistry.registry_id,
      registry_version: activeRegistry.registry_version,
      context_group_snapshot: "3335@20261117"
    }),
    role_results: Object.freeze({
      concept_name: Object.freeze(roleResults.concept_name),
      concept_value: Object.freeze(roleResults.concept_value),
      modifiers: Object.freeze(roleResults.modifiers),
      measurement_units: Object.freeze(roleResults.measurement_units)
    }),
    cardinality: Object.freeze({
      concept_name: { count: roleResults.concept_name.length, maximum: 1 },
      concept_value: { count: roleResults.concept_value.length, maximum: 1 },
      measurement_units: { count: roleResults.measurement_units.length, maximum: 1 },
      modifiers: { count: roleResults.modifiers.length, maximum: null }
    }),
    assessment_status: invalid ? "REQUIRES_REVIEW" : reviewUnknown ? "UNREGISTERED_OR_UNVERIFIED" : "ASSESSED_WITH_LIMITATIONS",
    interpretation_policy: Object.freeze({
      code_meaning: "PRESERVE_SOURCE_DISPLAY_ONLY",
      clinical_semantics: "NOT_INTERPRETED",
      channel_status_transition: "NOT_AUTHORIZED",
      unknown_extensible_context_term: "PRESERVE_REQUIRES_EXTERNAL_CONTEXT_REVIEW"
    })
  });
}
