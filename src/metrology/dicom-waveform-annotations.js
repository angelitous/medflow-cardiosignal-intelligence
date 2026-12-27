const PROPOSED_DISPOSITION = new Map([
  ["OK", "STATUS_OK_ONLY"], ["TEST DATA", "EXCLUDE_TEST_DATA"], ["DISCONNECTED", "EXCLUDE_CHANNEL"],
  ["QUESTIONABLE", "REQUIRES_REVIEW"], ["INVALID", "REJECT_CHANNEL"],
  ["UNCALIBRATED", "REQUIRES_REVIEW"], ["UNZEROED", "REQUIRES_REVIEW"],
]);
import { resolveDicomAnnotationTerminology } from "../terminology/dicom-annotation-terminology.js";

function asArray(value) { return value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]; }

function resolveChannelReferences(annotation, waveformGroups) {
  const raw = asArray(annotation.referencedWaveformChannels);
  if (raw.length === 0 || raw.length % 2 !== 0 || raw.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    return { status: "REQUIRES_REVIEW", reason: "INVALID_REFERENCED_WAVEFORM_CHANNEL_PAIRS", targets: [], groupNumbers: [] };
  }
  const pairs = [];
  const groupNumbers = new Set();
  for (let offset = 0; offset < raw.length; offset += 2) {
    const multiplexGroupNumber = raw[offset];
    const channelNumber = raw[offset + 1];
    if (multiplexGroupNumber < 1 || multiplexGroupNumber > waveformGroups.length) {
      return { status: "REQUIRES_REVIEW", reason: "REFERENCED_MULTIPLEX_GROUP_OUT_OF_RANGE", targets: [], groupNumbers: [] };
    }
    const group = waveformGroups[multiplexGroupNumber - 1];
    if (channelNumber > group.numberOfWaveformChannels) {
      return { status: "REQUIRES_REVIEW", reason: "REFERENCED_CHANNEL_OUT_OF_RANGE", targets: [], groupNumbers: [] };
    }
    groupNumbers.add(multiplexGroupNumber);
    pairs.push({ multiplexGroupNumber, channelNumber });
  }
  const targets = [];
  for (const pair of pairs) {
    const group = waveformGroups[pair.multiplexGroupNumber - 1];
    const first = pair.channelNumber === 0 ? 1 : pair.channelNumber;
    const last = pair.channelNumber === 0 ? group.numberOfWaveformChannels : pair.channelNumber;
    for (let channelNumber = first; channelNumber <= last; channelNumber += 1) {
      targets.push({ multiplexGroupNumber: pair.multiplexGroupNumber, channelNumber, channelIndex: channelNumber - 1 });
    }
  }
  return { status: "RESOLVED", reason: null, targets, groupNumbers: [...groupNumbers] };
}

function temporalCoordinates(annotation, groups, groupNumbers) {
  const type = annotation.temporalRangeType;
  const samples = asArray(annotation.referencedSamplePositions);
  const offsets = asArray(annotation.referencedTimeOffsetsSeconds);
  const datetimes = asArray(annotation.referencedDateTimes);
  const present = [samples.length > 0, offsets.length > 0, datetimes.length > 0].filter(Boolean).length;
  if (!type && present === 0) return { coordinateSystem: "FULL_CHANNEL", temporalRangeType: null, points: [], segments: [], reason: null };
  if (!type || present !== 1) return { coordinateSystem: null, temporalRangeType: type ?? null, points: [], segments: [], reason: "TEMPORAL_RANGE_TYPE_OR_COORDINATE_SOURCE_MISMATCH" };
  const coordinateSystem = samples.length ? "SAMPLE_POSITION_1_BASED" : offsets.length ? "TIME_OFFSET_SECONDS" : "ABSOLUTE_DICOM_DATETIME";
  const values = samples.length ? samples : offsets.length ? offsets : datetimes;
  const expectedCounts = {
    POINT: (n) => n === 1, MULTIPOINT: (n) => n >= 2, SEGMENT: (n) => n === 2,
    MULTISEGMENT: (n) => n >= 2 && n % 2 === 0, BEGIN: (n) => n === 1, END: (n) => n === 1,
  };
  if (!expectedCounts[type] || !expectedCounts[type](values.length)) {
    return { coordinateSystem, temporalRangeType: type, points: [], segments: [], reason: "TEMPORAL_COORDINATE_VALUE_MULTIPLICITY_MISMATCH" };
  }
  if (coordinateSystem === "SAMPLE_POSITION_1_BASED" && groupNumbers.length !== 1) {
    return { coordinateSystem, temporalRangeType: type, points: [], segments: [], reason: "SAMPLE_POSITIONS_CANNOT_SPAN_MULTIPLE_MULTIPLEX_GROUPS" };
  }
  if (coordinateSystem === "SAMPLE_POSITION_1_BASED") {
    const group = groups[groupNumbers[0] - 1];
    if (values.some((value) => !Number.isSafeInteger(value) || value < 1 || value > group.numberOfWaveformSamples)) {
      return { coordinateSystem, temporalRangeType: type, points: [], segments: [], reason: "REFERENCED_SAMPLE_POSITION_OUT_OF_RANGE" };
    }
  } else if (coordinateSystem === "TIME_OFFSET_SECONDS") {
    if (values.some((value) => typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
      return { coordinateSystem, temporalRangeType: type, points: [], segments: [], reason: "INVALID_REFERENCED_TIME_OFFSET" };
    }
    for (const groupNumber of groupNumbers) {
      const group = groups[groupNumber - 1];
      const lastSampleOffset = (group.numberOfWaveformSamples - 1) / group.samplingFrequencyHz;
      if (values.some((value) => value > lastSampleOffset + 1e-9)) {
        return { coordinateSystem, temporalRangeType: type, points: [], segments: [], reason: "REFERENCED_TIME_OFFSET_OUT_OF_RANGE" };
      }
    }
  } else if (values.some((value) => typeof value !== "string" || value.trim() === "")) {
    return { coordinateSystem, temporalRangeType: type, points: [], segments: [], reason: "INVALID_REFERENCED_DATETIME" };
  }
  const makePoint = (value) => coordinateSystem === "SAMPLE_POSITION_1_BASED" ? { samplePosition: value }
    : coordinateSystem === "TIME_OFFSET_SECONDS" ? { timeOffsetSeconds: value } : { dicomDateTime: value };
  const points = [];
  const segments = [];
  if (type === "POINT" || type === "MULTIPOINT") points.push(...values.map(makePoint));
  else if (type === "SEGMENT" || type === "MULTISEGMENT") {
    for (let i = 0; i < values.length; i += 2) {
      if (coordinateSystem !== "ABSOLUTE_DICOM_DATETIME" && values[i] >= values[i + 1]) {
        return { coordinateSystem, temporalRangeType: type, points: [], segments: [], reason: "SEGMENT_COORDINATES_NOT_STRICTLY_INCREASING" };
      }
      segments.push({ start: makePoint(values[i]), end: makePoint(values[i + 1]), boundarySemantics: "DICOM_TEMPORAL_POINTS_PRESERVED" });
    }
  } else if (type === "BEGIN") segments.push({ start: makePoint(values[0]), end: null, boundarySemantics: "FROM_REFERENCED_POINT_TO_ACQUISITION_END" });
  else if (type === "END") segments.push({ start: null, end: makePoint(values[0]), boundarySemantics: "FROM_ACQUISITION_START_THROUGH_REFERENCED_POINT" });
  return { coordinateSystem, temporalRangeType: type, points, segments, reason: null };
}

function statusCandidate(text) {
  if (typeof text !== "string") return null;
  const match = /^CHANNEL STATUS:\s*(OK|TEST DATA|DISCONNECTED|QUESTIONABLE|INVALID|UNCALIBRATED|UNZEROED)$/i.exec(text.trim());
  if (!match) return null;
  const value = match[1].toUpperCase();
  return Object.freeze({
    source: "CARDIOSIGNAL_EXPLICIT_TEXT_CONVENTION",
    reportedValue: value,
    proposedChannelDisposition: PROPOSED_DISPOSITION.get(value),
    requiresManualReview: true,
    appliedAutomatically: false,
  });
}

/** Resolve annotation references and preserve DICOM coordinates without applying status changes. */
export function resolveDicomWaveformAnnotations(annotations, waveformGroups, options = {}) {
  if (!Array.isArray(annotations)) throw new TypeError("annotations must be an array");
  if (!Array.isArray(waveformGroups)) throw new TypeError("waveformGroups must be an array");
  const byChannel = waveformGroups.map((group) => {
    if (!Number.isSafeInteger(group.numberOfWaveformChannels) || group.numberOfWaveformChannels < 1) {
      throw new TypeError("each waveform group must have a positive numberOfWaveformChannels");
    }
    return Array.from({ length: group.numberOfWaveformChannels }, () => []);
  });
  const assessments = annotations.map((annotation, index) => {
    const references = resolveChannelReferences(annotation, waveformGroups);
    const temporal = references.status === "RESOLVED"
      ? temporalCoordinates(annotation, waveformGroups, references.groupNumbers)
      : { coordinateSystem: null, temporalRangeType: annotation.temporalRangeType ?? null, points: [], segments: [], reason: references.reason };
    const resolved = references.status === "RESOLVED" && temporal.reason === null;
    const candidate = statusCandidate(annotation.unformattedTextValue);
    const terminologyAssessment = resolveDicomAnnotationTerminology(annotation, { sopClassUID: options.sopClassUID ?? null, registry: options.registry });
    const assessment = Object.freeze({
      schema_version: "cardiosignal.dicom-waveform-annotation-assessment/1.0",
      annotation_index: Number.isSafeInteger(annotation.annotationIndex) ? annotation.annotationIndex : index,
      source: Object.freeze({
        unformatted_text_value: annotation.unformattedTextValue ?? null,
        concept_name_code_sequence: annotation.conceptNameCodeSequence ?? [],
        concept_code_sequence: annotation.conceptCodeSequence ?? [],
        annotation_group_number: annotation.annotationGroupNumber ?? null,
      }),
      referenced_channels: Object.freeze(references.targets.map((target) => Object.freeze({ ...target }))),
      resolution_status: resolved ? "RESOLVED" : "REQUIRES_REVIEW",
      resolution_reason: references.reason ?? temporal.reason,
      temporal_extent: Object.freeze({
        coordinate_system: temporal.coordinateSystem,
        temporal_range_type: temporal.temporalRangeType,
        points: Object.freeze(temporal.points),
        segments: Object.freeze(temporal.segments),
      }),
      channel_status_candidate: candidate,
      terminology_assessment: terminologyAssessment,
      disposition: candidate ? "STATUS_CANDIDATE_REQUIRES_MANUAL_REVIEW" : resolved ? "ANNOTATION_EVIDENCE_ONLY" : "UNRESOLVED_REQUIRES_REVIEW",
      effective_channel_disposition: "UNCHANGED",
    });
    if (resolved) for (const target of references.targets) byChannel[target.multiplexGroupNumber - 1][target.channelIndex].push(assessment);
    return assessment;
  });
  return Object.freeze({
    schema_version: "cardiosignal.dicom-waveform-annotation-assessment/1.0",
    policy_version: "dicom-waveform-annotation-temporal-policy/1.0.0",
    annotations: Object.freeze(assessments),
    by_channel: Object.freeze(byChannel.map((group) => Object.freeze(group.map((items) => Object.freeze(items))))),
    invariants: Object.freeze({
      raw_waveform_samples: "UNCHANGED",
      decoder_physical_values: "UNCHANGED",
      channel_status_assessment: "UNCHANGED",
      annotation_content: "PRESERVED",
      automatic_status_transition: false,
    }),
  });
}
