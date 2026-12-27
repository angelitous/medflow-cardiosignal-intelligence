import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveDicomCodeEntry,
  resolveDicomAnnotationTerminology,
  DEFAULT_DICOM_WAVEFORM_ANNOTATION_REGISTRY
} from "../../src/terminology/dicom-annotation-terminology.js";

const cid3335 = {
  mappingResource: "DCMR", contextIdentifier: "3335",
  contextUID: "1.2.840.10008.6.1.62", contextGroupVersion: "20261117",
  contextGroupExtensionFlag: "N"
};

test("registry identifies its bounded source snapshot and explicitly does not claim completeness", () => {
  assert.equal(DEFAULT_DICOM_WAVEFORM_ANNOTATION_REGISTRY.context_groups["3335"].extensibility, "EXTENSIBLE");
  assert.equal(DEFAULT_DICOM_WAVEFORM_ANNOTATION_REGISTRY.context_groups["3335"].snapshot_scope, "PUBLISHED_BASE_TERMS_ONLY");
  assert.equal(DEFAULT_DICOM_WAVEFORM_ANNOTATION_REGISTRY.context_groups["3335"].completeness, "INCOMPLETE_FOR_PRECOORDINATED_TERMS");
});

test("CID 3335 resolves exact MDC code identity and keeps Code Meaning display-only", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC",
    codeMeaning: "vendor-specific paraphrase", ...cid3335
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(result.concept_resolution, "REGISTERED_EXACT_CODE");
  assert.equal(result.registered_concept.canonical_meaning, "R wave");
  assert.equal(result.source.code_meaning, "vendor-specific paraphrase");
  assert.equal(result.membership_assessment, "BASE_SNAPSHOT_MEMBER");
  assert.equal(result.context_declaration.state, "EXPLICIT_CONTEXT_DECLARATION_MATCH");
});

test("unknown MDC code in extensible CID 3335 is retained and not rejected", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "10:999999", codingSchemeDesignator: "MDC",
    contextIdentifier: "3335", mappingResource: "DCMR",
    contextGroupVersion: "20261117", contextUID: "1.2.840.10008.6.1.62",
    contextGroupExtensionFlag: "Y", contextGroupLocalVersion: "20261227",
    contextGroupExtensionCreatorUID: "1.2.826.0.1.3680043.10.999.1"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(result.concept_resolution, "UNREGISTERED_CODE_IN_KNOWN_SCHEME");
  assert.equal(result.membership_assessment, "NOT_IN_BASE_SNAPSHOT_EXTENSIBLE_CONTEXT");
  assert.equal(result.context_declaration.extension.state, "PRIVATE_EXTENSION_DECLARED_UNVERIFIED");
  assert.equal(result.resolution_status, "UNREGISTERED_OR_UNVERIFIED");
});

test("private extension flag requires both Local Version and Extension Creator UID", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "10:999998", codingSchemeDesignator: "MDC",
    contextIdentifier: "3335", mappingResource: "DCMR", contextGroupVersion: "20261117",
    contextGroupExtensionFlag: "Y"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(result.context_declaration.state, "CONTEXT_EXTENSION_PROVENANCE_INVALID");
  assert.equal(result.context_declaration.extension.state, "EXTENSION_PROVENANCE_INCOMPLETE");
  assert.equal(result.resolution_status, "REQUIRES_REVIEW");
});

test("Coding Scheme Version and Context Group Version are preserved as independent values", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC",
    codingSchemeVersion: "vendor-scheme-rev-4", ...cid3335
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(result.coding_scheme_version_state, "PRESERVED_NOT_USED_AS_CONTEXT_GROUP_VERSION");
  assert.equal(result.context_declaration.observed_context_group_version, "20261117");
  assert.equal(result.concept_resolution, "REGISTERED_EXACT_CODE");
});

test("mismatched Context Group Version does not erase code identity but requires review", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC",
    mappingResource: "DCMR", contextIdentifier: "3335",
    contextUID: "1.2.840.10008.6.1.62", contextGroupVersion: "20250101",
    contextGroupExtensionFlag: "N"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(result.concept_resolution, "REGISTERED_EXACT_CODE");
  assert.equal(result.context_declaration.state, "CONTEXT_GROUP_VERSION_MISMATCH");
  assert.equal(result.resolution_status, "REQUIRES_REVIEW");
});

test("incomplete explicit Context Group declaration remains separate from code resolution", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC", contextIdentifier: "3335"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(result.concept_resolution, "REGISTERED_EXACT_CODE");
  assert.equal(result.context_declaration.state, "CONTEXT_DECLARATION_INCOMPLETE");
});

test("CID 82 delegates case-sensitive UCUM membership instead of claiming a local complete set", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "uV", codingSchemeDesignator: "UCUM", codeMeaning: "microvolt"
  }, { role: "measurement_units" });
  assert.equal(result.expected_context.context_identifier, "82");
  assert.equal(result.membership_assessment, "UCUM_CASE_SENSITIVE_MEMBERSHIP_NOT_LOCALLY_VALIDATED");
  assert.equal(result.resolution_status, "RESOLVED_WITH_DECLARED_LIMITATIONS");
});

test("measurement units outside UCUM scheme do not satisfy CID 82", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "uv", codingSchemeDesignator: "MDC"
  }, { role: "measurement_units" });
  assert.equal(result.membership_assessment, "CONTEXT_REQUIRES_UCUM_CASE_SENSITIVE_CODE");
});

test("Ambulatory ECG does not inherit CID 3335 by analogy", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.3" });
  assert.equal(result.expected_context, null);
  assert.equal(result.context_declaration.state, "NO_EXPLICIT_OR_IOD_BASELINE_CONTEXT");
  assert.equal(result.membership_assessment, "NO_LOCAL_CONTEXT_MEMBERSHIP_RULE");
});

test("Concept Code and Modifier do not inherit Concept Name CID 3335", () => {
  const concept = resolveDicomCodeEntry({ codeValue: "10:576", codingSchemeDesignator: "MDC" }, {
    role: "concept_value", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1"
  });
  const modifier = resolveDicomCodeEntry({ codeValue: "10:576", codingSchemeDesignator: "MDC" }, {
    role: "modifier", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1"
  });
  assert.equal(concept.expected_context, null);
  assert.equal(modifier.expected_context, null);
});

test("Long Code Value and URN Code Value are preserved without false base-table membership", () => {
  const long = resolveDicomCodeEntry({
    longCodeValue: "vendor-ecg-annotation-concept-value-longer-than-sixteen-chars", codingSchemeDesignator: "99VENDOR"
  }, { role: "concept_name" });
  const urn = resolveDicomCodeEntry({ urnCodeValue: "urn:oid:1.2.3.4.5.6.7.8.9" }, { role: "concept_name" });
  assert.equal(long.code_identity.value_form, "longCodeValue");
  assert.equal(urn.code_identity.value_form, "urnCodeValue");
  assert.equal(long.concept_resolution, "CODE_VALUE_FORM_NOT_SEEDED");
  assert.equal(urn.concept_resolution, "CODE_VALUE_FORM_NOT_SEEDED");
});

test("invalid simultaneous code-value forms are not coerced", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "10:576", longCodeValue: "10:576", codingSchemeDesignator: "MDC"
  }, { role: "concept_name" });
  assert.equal(result.identity_validation, "EXACTLY_ONE_CODE_VALUE_FORM_REQUIRED");
  assert.equal(result.resolution_status, "REQUIRES_REVIEW");
});

test("annotation role resolver keeps contexts independent and does not authorize semantic actions", () => {
  const result = resolveDicomAnnotationTerminology({
    conceptNameCodeSequence: [{ codeValue: "10:576", codingSchemeDesignator: "MDC", ...cid3335 }],
    conceptCodeSequence: [{ codeValue: "X1", codingSchemeDesignator: "99VENDOR" }],
    modifierCodeSequence: [{ codeValue: "M1", codingSchemeDesignator: "99VENDOR" }],
    measurementUnitsCodeSequence: [{ codeValue: "uV", codingSchemeDesignator: "UCUM" }]
  }, { sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(result.role_results.concept_name[0].concept_resolution, "REGISTERED_EXACT_CODE");
  assert.equal(result.role_results.concept_value[0].expected_context, null);
  assert.equal(result.role_results.modifiers[0].expected_context, null);
  assert.equal(result.role_results.measurement_units[0].membership_assessment, "UCUM_CASE_SENSITIVE_MEMBERSHIP_NOT_LOCALLY_VALIDATED");
  assert.equal(result.interpretation_policy.channel_status_transition, "NOT_AUTHORIZED");
});


test("UCUM delegation is a resolved limitation, not a missing-registry failure", () => {
  const result = resolveDicomCodeEntry({
    codeValue: "uV", codingSchemeDesignator: "UCUM"
  }, { role: "measurement_units" });
  assert.equal(result.concept_resolution, "UNREGISTERED_CODE_IN_KNOWN_SCHEME");
  assert.equal(result.membership_assessment, "UCUM_CASE_SENSITIVE_MEMBERSHIP_NOT_LOCALLY_VALIDATED");
  assert.equal(result.resolution_status, "RESOLVED_WITH_DECLARED_LIMITATIONS");
});

test("published base term set is internally unique and anchored to CID 3335 metadata", () => {
  const group = DEFAULT_DICOM_WAVEFORM_ANNOTATION_REGISTRY.context_groups["3335"];
  assert.equal(group.context_uid, "1.2.840.10008.6.1.62");
  assert.equal(group.context_group_version, "20261117");
  assert.equal(group.terms.length, 95);
  assert.equal(new Set(group.terms.map((term) => term.term_id)).size, group.terms.length);
  assert.equal(new Set(group.terms.map((term) => term.code_value)).size, group.terms.length);
});


test("Long Code Value cannot carry a URN and URN Code Value must identify a URN or URL", () => {
  const wrongLong = resolveDicomCodeEntry({
    longCodeValue: "urn:oid:1.2.3.4.5", codingSchemeDesignator: "99VENDOR"
  }, { role: "concept_name" });
  const wrongUrn = resolveDicomCodeEntry({
    urnCodeValue: "plain-text-code"
  }, { role: "concept_name" });
  assert.equal(wrongLong.identity_validation, "URN_OR_URL_MUST_USE_URN_CODE_VALUE");
  assert.equal(wrongUrn.identity_validation, "URN_CODE_VALUE_MUST_BE_URN_OR_URL");
});
