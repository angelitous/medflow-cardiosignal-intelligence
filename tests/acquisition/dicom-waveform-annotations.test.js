import test from "node:test";
import assert from "node:assert/strict";
import { parseDicomPart10 } from "../../src/acquisition/dicom-part10/parser.js";
import { decodeDicomPart10Waveforms } from "../../src/acquisition/dicom-part10/adapter.js";
import { resolveDicomWaveformAnnotations } from "../../src/metrology/dicom-waveform-annotations.js";
import { resolveDicomCodeEntry, DEFAULT_DICOM_WAVEFORM_ANNOTATION_REGISTRY } from "../../src/terminology/dicom-annotation-terminology.js";
import { buildDicomWaveformFixture } from "../fixtures/dicom-waveform-fixture.js";

const annotation = (overrides = {}) => ({
  annotationIndex: 0, unformattedTextValue: null, conceptNameCodeSequence: [], conceptCodeSequence: [],
  referencedWaveformChannels: [1, 1], temporalRangeType: "SEGMENT", referencedSamplePositions: [2, 3],
  referencedTimeOffsetsSeconds: [], referencedDateTimes: [], annotationGroupNumber: null, ...overrides,
});
const group = (numberOfWaveformChannels = 2, numberOfWaveformSamples = 4, samplingFrequencyHz = 500) => ({
  numberOfWaveformChannels, numberOfWaveformSamples, samplingFrequencyHz,
});

test("Part 10 parser preserves Waveform Annotation Sequence fields and one-based coordinates", () => {
  const parsed = parseDicomPart10(buildDicomWaveformFixture({
    channelCount: 2, sampleCount: 4,
    waveformAnnotations: [{ channels: [[1, 2]], temporalRangeType: "SEGMENT", samplePositions: [2, 4], text: "motion artifact", annotationGroupNumber: 7 }],
  }));
  assert.equal(parsed.waveformAnnotations.length, 1);
  assert.deepEqual(parsed.waveformAnnotations[0].referencedWaveformChannels, [1, 2]);
  assert.deepEqual(parsed.waveformAnnotations[0].referencedSamplePositions, [2, 4]);
  assert.equal(parsed.waveformAnnotations[0].unformattedTextValue, "motion artifact");
  assert.equal(parsed.waveformAnnotations[0].annotationGroupNumber, 7);
});

test("sample SEGMENT preserves one-based endpoints on its referenced channel only", () => {
  const result = resolveDicomWaveformAnnotations([annotation()], [group()]);
  const item = result.by_channel[0][0][0];
  assert.equal(result.by_channel[0][1].length, 0);
  assert.equal(item.resolution_status, "RESOLVED");
  assert.equal(item.temporal_extent.coordinate_system, "SAMPLE_POSITION_1_BASED");
  assert.deepEqual(item.temporal_extent.segments, [{ start: { samplePosition: 2 }, end: { samplePosition: 3 }, boundarySemantics: "DICOM_TEMPORAL_POINTS_PRESERVED" }]);
});

test("channel number zero expands annotation to every channel in its multiplex group", () => {
  const result = resolveDicomWaveformAnnotations([annotation({ referencedWaveformChannels: [1, 0] })], [group()]);
  assert.equal(result.by_channel[0][0].length, 1);
  assert.equal(result.by_channel[0][1].length, 1);
});

test("MULTISEGMENT, MULTIPOINT and POINT preserve their DICOM coordinate cardinalities", () => {
  const result = resolveDicomWaveformAnnotations([
    annotation({ temporalRangeType: "MULTISEGMENT", referencedSamplePositions: [1, 2, 3, 4] }),
    annotation({ temporalRangeType: "MULTIPOINT", referencedSamplePositions: [1, 3] }),
    annotation({ temporalRangeType: "POINT", referencedSamplePositions: [4] }),
  ], [group()]);
  assert.deepEqual(result.annotations[0].temporal_extent.segments.map((s) => [s.start.samplePosition, s.end.samplePosition]), [[1, 2], [3, 4]]);
  assert.deepEqual(result.annotations[1].temporal_extent.points.map((p) => p.samplePosition), [1, 3]);
  assert.deepEqual(result.annotations[2].temporal_extent.points.map((p) => p.samplePosition), [4]);
});

test("BEGIN and END preserve open-ended temporal bounds", () => {
  const result = resolveDicomWaveformAnnotations([
    annotation({ temporalRangeType: "BEGIN", referencedSamplePositions: [2] }),
    annotation({ temporalRangeType: "END", referencedSamplePositions: [3] }),
  ], [group()]);
  assert.deepEqual(result.annotations[0].temporal_extent.segments[0], { start: { samplePosition: 2 }, end: null, boundarySemantics: "FROM_REFERENCED_POINT_TO_ACQUISITION_END" });
  assert.deepEqual(result.annotations[1].temporal_extent.segments[0], { start: null, end: { samplePosition: 3 }, boundarySemantics: "FROM_ACQUISITION_START_THROUGH_REFERENCED_POINT" });
});

test("sample positions spanning multiple multiplex groups remain unresolved", () => {
  const result = resolveDicomWaveformAnnotations([annotation({ referencedWaveformChannels: [1, 1, 2, 1] })], [group(), group(1)]);
  assert.equal(result.annotations[0].resolution_status, "REQUIRES_REVIEW");
  assert.equal(result.annotations[0].resolution_reason, "SAMPLE_POSITIONS_CANNOT_SPAN_MULTIPLE_MULTIPLEX_GROUPS");
  assert.equal(result.by_channel[0][0].length, 0);
  assert.equal(result.by_channel[1][0].length, 0);
});

test("time offsets remain exact seconds rather than being rounded to samples", () => {
  const result = resolveDicomWaveformAnnotations([annotation({ referencedSamplePositions: [], referencedTimeOffsetsSeconds: [0.001, 0.004] })], [group()]);
  assert.equal(result.annotations[0].temporal_extent.coordinate_system, "TIME_OFFSET_SECONDS");
  assert.deepEqual(result.annotations[0].temporal_extent.segments[0], { start: { timeOffsetSeconds: 0.001 }, end: { timeOffsetSeconds: 0.004 }, boundarySemantics: "DICOM_TEMPORAL_POINTS_PRESERVED" });
});

test("absolute DICOM DateTime is retained without conversion to sample indices", () => {
  const result = resolveDicomWaveformAnnotations([annotation({ referencedSamplePositions: [], referencedDateTimes: ["20261227010100", "20261227010101"] })], [group()]);
  assert.equal(result.annotations[0].temporal_extent.coordinate_system, "ABSOLUTE_DICOM_DATETIME");
  assert.equal(result.annotations[0].temporal_extent.segments[0].start.dicomDateTime, "20261227010100");
});

test("out-of-range coordinates and malformed multiplicity require review without attachment", () => {
  const outside = resolveDicomWaveformAnnotations([annotation({ referencedSamplePositions: [1, 5] })], [group()]);
  assert.equal(outside.annotations[0].resolution_reason, "REFERENCED_SAMPLE_POSITION_OUT_OF_RANGE");
  const malformed = resolveDicomWaveformAnnotations([annotation({ referencedSamplePositions: [2] })], [group()]);
  assert.equal(malformed.annotations[0].resolution_reason, "TEMPORAL_COORDINATE_VALUE_MULTIPLICITY_MISMATCH");
  assert.equal(malformed.by_channel[0][0].length, 0);
});

test("invalid channel references do not partially attach an annotation", () => {
  const result = resolveDicomWaveformAnnotations([annotation({ referencedWaveformChannels: [1, 1, 9, 1] })], [group()]);
  assert.equal(result.annotations[0].resolution_reason, "REFERENCED_MULTIPLEX_GROUP_OUT_OF_RANGE");
  assert.equal(result.by_channel[0][0].length, 0);
});

test("explicit status-text convention yields a review candidate and no automatic transition", () => {
  const result = resolveDicomWaveformAnnotations([
    annotation({ unformattedTextValue: "CHANNEL STATUS: DISCONNECTED" }),
    annotation({ annotationIndex: 1, unformattedTextValue: "DISCONNECTED" }),
  ], [group()]);
  const candidate = result.annotations[0];
  assert.equal(candidate.channel_status_candidate.reportedValue, "DISCONNECTED");
  assert.equal(candidate.channel_status_candidate.proposedChannelDisposition, "EXCLUDE_CHANNEL");
  assert.equal(candidate.channel_status_candidate.appliedAutomatically, false);
  assert.equal(candidate.effective_channel_disposition, "UNCHANGED");
  assert.equal(result.annotations[1].channel_status_candidate, null);
});

test("adapter attaches temporal evidence to the exact channel without changing raw samples or Channel Status", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({
    channelCount: 2, sampleCount: 4, waveformSamples: [1, 10, 2, 20, 3, 30, 4, 40], channelStatus: "OK",
    waveformAnnotations: [{ channels: [[1, 2]], temporalRangeType: "SEGMENT", samplePositions: [2, 3], text: "CHANNEL STATUS: DISCONNECTED" }],
  }));
  const first = result.waveformGroups[0].decoded.channels[0];
  const second = result.waveformGroups[0].decoded.channels[1];
  assert.equal(first.temporal_annotations.length, 0);
  assert.equal(second.temporal_annotations.length, 1);
  assert.equal(second.temporal_annotations[0].channel_status_candidate.reportedValue, "DISCONNECTED");
  assert.equal(second.channel_status_assessment.channel_disposition, "STATUS_OK_ONLY");
  assert.deepEqual(second.raw_samples, [10, 20, 30, 40]);
  assert.equal(result.annotationAssessment.invariants.automatic_status_transition, false);
});

test("Implicit VR Little Endian recognizes the Waveform Annotation Sequence", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({
    transferSyntaxUID: "1.2.840.10008.1.2",
    waveformAnnotations: [{ channels: [[1, 1]], temporalRangeType: "POINT", samplePositions: [2], text: "motion artifact" }],
  }));
  assert.equal(result.waveformAnnotations.length, 1);
  assert.equal(result.waveformGroups[0].decoded.channels[0].temporal_annotations.length, 1);
});


const cid3335Context = {
  mappingResource: "DCMR",
  contextIdentifier: "3335",
  contextUID: "1.2.840.10008.6.1.62",
  contextGroupVersion: "20261117",
  contextGroupExtensionFlag: "N"
};

test("CID 3335 resolves exact MDC code identity and keeps Code Meaning display-only", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "10:576",
    codingSchemeDesignator: "MDC",
    codeMeaning: "vendor-specific paraphrase",
    ...cid3335Context
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(a.concept_resolution, "REGISTERED_EXACT_CODE");
  assert.equal(a.registered_concept.canonical_meaning, "R wave");
  assert.equal(a.source.code_meaning, "vendor-specific paraphrase");
  assert.equal(a.code_meaning_policy, "SOURCE_TEXT_PRESERVED_DISPLAY_ONLY_NOT_IDENTITY");
  assert.equal(a.membership_assessment, "BASE_SNAPSHOT_MEMBER");
  assert.equal(a.context_declaration.state, "EXPLICIT_CONTEXT_DECLARATION_MATCH");
});

test("unlisted MDC code in extensible CID 3335 is preserved, not rejected as invalid", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "10:999999",
    codingSchemeDesignator: "MDC",
    codeMeaning: "unlisted manufacturer concept",
    ...cid3335Context,
    contextGroupExtensionFlag: "Y",
    contextGroupLocalVersion: "20261227",
    contextGroupExtensionCreatorUID: "1.2.826.0.1.3680043.10.999.1"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(a.concept_resolution, "UNREGISTERED_CODE_IN_KNOWN_SCHEME");
  assert.equal(a.membership_assessment, "NOT_IN_BASE_SNAPSHOT_EXTENSIBLE_CONTEXT");
  assert.equal(a.context_declaration.extension.state, "PRIVATE_EXTENSION_DECLARED_UNVERIFIED");
  assert.equal(a.resolution_status, "UNREGISTERED_OR_UNVERIFIED");
});

test("a declared private extension without creator and local version remains incomplete", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "10:999998",
    codingSchemeDesignator: "MDC",
    contextIdentifier: "3335",
    mappingResource: "DCMR",
    contextGroupVersion: "20261117",
    contextGroupExtensionFlag: "Y"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(a.context_declaration.state, "CONTEXT_EXTENSION_PROVENANCE_INVALID");
  assert.equal(a.context_declaration.extension.state, "EXTENSION_PROVENANCE_INCOMPLETE");
  assert.equal(a.resolution_status, "REQUIRES_REVIEW");
});

test("Context Group Version and Coding Scheme Version remain distinct", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "10:576",
    codingSchemeDesignator: "MDC",
    codingSchemeVersion: "vendor-scheme-rev-4",
    contextIdentifier: "3335",
    mappingResource: "DCMR",
    contextGroupVersion: "20261117",
    contextUID: "1.2.840.10008.6.1.62",
    contextGroupExtensionFlag: "N"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(a.coding_scheme_version_state, "PRESERVED_NOT_USED_AS_CONTEXT_GROUP_VERSION");
  assert.equal(a.context_declaration.observed_context_group_version, "20261117");
  assert.equal(a.concept_resolution, "REGISTERED_EXACT_CODE");
});

test("explicit mismatch of Context Group Version is separate from code identity", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC", ...cid3335Context,
    contextGroupVersion: "20250101"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(a.concept_resolution, "REGISTERED_EXACT_CODE");
  assert.equal(a.context_declaration.state, "CONTEXT_GROUP_VERSION_MISMATCH");
  assert.equal(a.resolution_status, "REQUIRES_REVIEW");
});

test("an unpinned context declaration is retained as incomplete provenance", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC", contextIdentifier: "3335"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(a.context_declaration.state, "CONTEXT_DECLARATION_INCOMPLETE");
  assert.equal(a.registered_concept.term_id, "MDC:10:576");
});

test("CID 82 delegates exact case-sensitive UCUM membership instead of claiming local completeness", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "uV",
    codingSchemeDesignator: "UCUM",
    codeMeaning: "microvolt"
  }, { role: "measurement_units", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(a.expected_context.context_identifier, "82");
  assert.equal(a.membership_assessment, "UCUM_CASE_SENSITIVE_MEMBERSHIP_NOT_LOCALLY_VALIDATED");
  assert.equal(a.resolution_status, "RESOLVED_WITH_DECLARED_LIMITATIONS");
});

test("an unlisted code in CID 82 with non-UCUM scheme requires review", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "uv", codingSchemeDesignator: "MDC"
  }, { role: "measurement_units" });
  assert.equal(a.membership_assessment, "CONTEXT_REQUIRES_UCUM_CASE_SENSITIVE_CODE");
});

test("Ambulatory ECG does not inherit the CID 3335 constraint by analogy", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC"
  }, { role: "concept_name", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.3" });
  assert.equal(a.expected_context, null);
  assert.equal(a.context_declaration.state, "NO_EXPLICIT_OR_IOD_BASELINE_CONTEXT");
  assert.equal(a.membership_assessment, "NO_LOCAL_CONTEXT_MEMBERSHIP_RULE");
});

test("Concept Code and Modifier roles do not inherit the Concept Name CID 3335 constraint", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC"
  }, { role: "concept_value", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  const b = resolveDicomCodeEntry({
    codeValue: "10:576", codingSchemeDesignator: "MDC"
  }, { role: "modifier", sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1" });
  assert.equal(a.expected_context, null);
  assert.equal(b.expected_context, null);
});

test("Long Code Value and URN Code Value are preserved without false CID 3335 membership", () => {
  const long = resolveDicomCodeEntry({
    longCodeValue: "vendor-ecg-annotation-concept-value-longer-than-sixteen-chars",
    codingSchemeDesignator: "99VENDOR"
  }, { role: "concept_name" });
  const urn = resolveDicomCodeEntry({
    urnCodeValue: "urn:oid:1.2.3.4.5.6.7.8.9"
  }, { role: "concept_name" });
  assert.equal(long.code_identity.value_form, "longCodeValue");
  assert.equal(urn.code_identity.value_form, "urnCodeValue");
  assert.equal(long.concept_resolution, "CODE_VALUE_FORM_NOT_SEEDED");
  assert.equal(urn.concept_resolution, "CODE_VALUE_FORM_NOT_SEEDED");
});

test("invalid multiple code-value forms are not coerced", () => {
  const a = resolveDicomCodeEntry({
    codeValue: "10:576", longCodeValue: "10:576", codingSchemeDesignator: "MDC"
  }, { role: "concept_name" });
  assert.equal(a.identity_validation, "EXACTLY_ONE_CODE_VALUE_FORM_REQUIRED");
  assert.equal(a.resolution_status, "REQUIRES_REVIEW");
});

test("adapter returns role-specific terminology evidence and does not change samples", () => {
  const result = decodeDicomPart10Waveforms(buildDicomWaveformFixture({
    channelCount: 1,
    sampleCount: 4,
    waveformAnnotations: [{
      channels: [[1, 1]],
      temporalRangeType: "SEGMENT",
      samplePositions: [1, 2],
      conceptNameCode: {
        codeValue: "10:576",
        codingSchemeDesignator: "MDC",
        codeMeaning: "R Wave",
        mappingResource: "DCMR",
        contextIdentifier: "3335",
        contextUID: "1.2.840.10008.6.1.62",
        contextGroupVersion: "20261117",
        contextGroupExtensionFlag: "N"
      },
      conceptCode: {
        codeValue: "X1",
        codingSchemeDesignator: "99VENDOR",
        codeMeaning: "sample value"
      },
      modifierCodes: [{
        codeValue: "M1",
        codingSchemeDesignator: "99VENDOR",
        codeMeaning: "sample modifier"
      }],
      measurementUnitCode: {
        codeValue: "uV",
        codingSchemeDesignator: "UCUM",
        codeMeaning: "microvolt"
      }
    }]
  }));
  const annotation = result.waveformAnnotations[0];
  assert.equal(annotation.terminology_assessment.role_results.concept_name[0].concept_resolution, "REGISTERED_EXACT_CODE");
  assert.equal(annotation.terminology_assessment.role_results.concept_value[0].expected_context, null);
  assert.equal(annotation.terminology_assessment.role_results.modifiers[0].expected_context, null);
  assert.equal(annotation.terminology_assessment.role_results.measurement_units[0].membership_assessment, "UCUM_CASE_SENSITIVE_MEMBERSHIP_NOT_LOCALLY_VALIDATED");
  assert.equal(result.waveformGroups[0].decoded.channels[0].temporal_annotations[0].effective_channel_disposition, "UNCHANGED");
});

test("parser preserves enhanced Code Sequence Macro context and equivalence fields", () => {
  const result = parseDicomPart10(buildDicomWaveformFixture({
    channelCount: 1,
    sampleCount: 4,
    waveformAnnotations: [{
      channels: [[1, 1]],
      temporalRangeType: "POINT",
      samplePositions: [2],
      conceptNameCode: {
        codeValue: "10:576",
        codingSchemeDesignator: "MDC",
        codeMeaning: "R wave",
        mappingResource: "DCMR",
        contextIdentifier: "3335",
        contextUID: "1.2.840.10008.6.1.62",
        contextGroupVersion: "20261117",
        contextGroupExtensionFlag: "N",
        equivalentCodes: [{
          codeValue: "R",
          codingSchemeDesignator: "99LOCAL",
          codeMeaning: "local synonym"
        }]
      }
    }]
  }));
  const code = result.waveformAnnotations[0].conceptNameCodeSequence[0];
  assert.equal(code.contextIdentifier, "3335");
  assert.equal(code.contextGroupVersion, "20261117");
  assert.equal(code.contextUID, "1.2.840.10008.6.1.62");
  assert.equal(code.equivalentCodeSequence[0].codeValue, "R");
});
