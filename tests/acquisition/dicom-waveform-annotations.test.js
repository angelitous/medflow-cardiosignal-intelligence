import test from "node:test";
import assert from "node:assert/strict";
import { parseDicomPart10 } from "../../src/acquisition/dicom-part10/parser.js";
import { decodeDicomPart10Waveforms } from "../../src/acquisition/dicom-part10/adapter.js";
import { resolveDicomWaveformAnnotations } from "../../src/metrology/dicom-waveform-annotations.js";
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
