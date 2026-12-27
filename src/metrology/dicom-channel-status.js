const DEFINED_CHANNEL_STATUSES = new Set([
  "OK", "TEST DATA", "DISCONNECTED", "QUESTIONABLE", "INVALID", "UNCALIBRATED", "UNZEROED",
]);
const CONVERSION_STATUS = new Map([
  ["converted_from_dicom_channel_calibration_metadata", "CONVERSION_APPLIED_FROM_DICOM_METADATA"],
  ["unavailable_incomplete_metadata", "UNAVAILABLE_INCOMPLETE_METADATA"],
  ["unavailable_unsupported_unit", "UNAVAILABLE_UNSUPPORTED_UNIT"],
]);
function normalizeReportedValues(channelStatus) {
  if (channelStatus === undefined || channelStatus === null) return { fieldState: "NOT_REPORTED", values: [], invalidValues: [] };
  let values;
  if (typeof channelStatus === "string") values = channelStatus.split("\\");
  else if (Array.isArray(channelStatus)) values = channelStatus;
  else throw new TypeError("channelStatus must be a string, an array of strings, or null");
  if (values.some((value) => typeof value !== "string")) throw new TypeError("every Channel Status value must be a string");
  const normalized = values.map((value) => value.trim());
  const invalidValues = normalized.filter((value) => value.length === 0);
  return { fieldState: values.length === 0 || invalidValues.length > 0 ? "INVALID" : "PRESENT", values: normalized, invalidValues };
}
function unique(values) { return [...new Set(values)]; }
function deriveChannelDisposition({ fieldState, recognized, unrecognized, consistency }) {
  // Conservative platform policy; the full source value list is always preserved.
  if (recognized.includes("INVALID")) return "REJECT_CHANNEL";
  if (recognized.includes("DISCONNECTED")) return "EXCLUDE_CHANNEL";
  if (recognized.includes("TEST DATA")) return "EXCLUDE_TEST_DATA";
  if (fieldState === "INVALID" || consistency !== "CONSISTENT" || unrecognized.length > 0
    || recognized.includes("QUESTIONABLE") || recognized.includes("UNCALIBRATED") || recognized.includes("UNZEROED")) return "REQUIRES_REVIEW";
  if (recognized.includes("OK")) return "STATUS_OK_ONLY";
  return "NOT_ASSESSED";
}
function deriveMetrologyDisposition({ fieldState, recognized, unrecognized, consistency, conversionStatus }) {
  if (fieldState === "INVALID" || consistency !== "CONSISTENT" || unrecognized.length > 0 || recognized.includes("QUESTIONABLE")) return "REQUIRES_REVIEW";
  if (recognized.includes("UNCALIBRATED")) return "UNCALIBRATED_REPORTED";
  if (recognized.includes("UNZEROED")) return "UNZEROED_REPORTED";
  if (recognized.includes("INVALID") || recognized.includes("DISCONNECTED") || recognized.includes("TEST DATA")) return "NOT_ASSESSED_FOR_CHANNEL_DISPOSITION";
  if (conversionStatus === "CONVERSION_APPLIED_FROM_DICOM_METADATA") return "DICOM_METADATA_CONVERSION_ONLY";
  if (conversionStatus === "UNAVAILABLE_UNSUPPORTED_UNIT") return "PHYSICAL_UNIT_CONVERSION_UNAVAILABLE";
  return "NOT_ESTABLISHED";
}
/**
 * Assess DICOM Waveform Module Channel Status (003A,0205).
 * This is a deterministic data-disposition policy, not an IOD validator,
 * clinical signal-quality classifier, calibration procedure, or device
 * acceptance test. It never edits raw samples or decoder outputs.
 */
export function assessDicomChannelStatus({ channelStatus = null, physicalCalibrationStatus = null } = {}) {
  const parsed = normalizeReportedValues(channelStatus);
  const recognized = parsed.values.filter((value) => DEFINED_CHANNEL_STATUSES.has(value));
  const unrecognized = parsed.values.filter((value) => !DEFINED_CHANNEL_STATUSES.has(value));
  const duplicateValues = parsed.values.filter((value, index) => parsed.values.indexOf(value) !== index);
  const hasOk = recognized.includes("OK");
  const hasNonOk = recognized.some((value) => value !== "OK") || unrecognized.length > 0;
  const consistency = parsed.fieldState === "INVALID" ? "INVALID_VALUE"
    : hasOk && hasNonOk ? "CONFLICTING_OK_WITH_NON_OK"
      : unrecognized.length > 0 ? "UNRECOGNIZED_VALUE" : "CONSISTENT";
  const conversionStatus = CONVERSION_STATUS.get(physicalCalibrationStatus) ?? "NOT_ASSESSED";
  const channelDisposition = deriveChannelDisposition({ fieldState: parsed.fieldState, recognized, unrecognized, consistency });
  const metrologyDisposition = deriveMetrologyDisposition({ fieldState: parsed.fieldState, recognized, unrecognized, consistency, conversionStatus });
  const rationale = [];
  if (parsed.fieldState === "NOT_REPORTED") rationale.push("Channel Status is Type 3 and was not reported; absence is not interpreted as OK.");
  if (hasOk && !hasNonOk) rationale.push("OK is a reported channel status only; it does not establish physical calibration, metrological traceability, or clinical fitness.");
  if (recognized.includes("TEST DATA")) rationale.push("TEST DATA is excluded from patient-signal analysis by this platform policy.");
  if (recognized.includes("DISCONNECTED")) rationale.push("DISCONNECTED is excluded as a usable channel by this platform policy; raw samples remain preserved.");
  if (recognized.includes("QUESTIONABLE")) rationale.push("QUESTIONABLE requires review; no automatic acceptance or repair is performed.");
  if (recognized.includes("INVALID")) rationale.push("INVALID is rejected for downstream channel use by this platform policy; raw samples remain preserved.");
  if (recognized.includes("UNCALIBRATED")) rationale.push("UNCALIBRATED is an explicit metrology limitation; any DICOM metadata conversion remains a numerical conversion, not verified calibration.");
  if (recognized.includes("UNZEROED")) rationale.push("UNZEROED means zero-reference suitability is not established; this status does not trigger an additional zero correction or validate the explicit Channel Baseline value already applied by the decoder.");
  if (unrecognized.length > 0) rationale.push("Unrecognized Channel Status values are preserved and require review; they are not silently mapped to a defined term.");
  if (consistency === "CONFLICTING_OK_WITH_NON_OK") rationale.push("OK appears together with one or more non-OK values; this combination is treated as conflicting and requires review.");
  if (parsed.fieldState === "INVALID") rationale.push("The Channel Status attribute contains an empty or zero-multiplicity value; it is not treated as a valid status declaration.");
  if (conversionStatus === "CONVERSION_APPLIED_FROM_DICOM_METADATA") rationale.push("Physical-unit values were converted using DICOM channel metadata; this assessment does not independently verify acquisition hardware or calibration traceability.");
  rationale.push("This assessment is channel-level. Annotation-based time intervals for status changes are not resolved in this increment; non-OK dispositions conservatively apply to the complete channel pending interval reconciliation.");
  return Object.freeze({
    schema_version: "cardiosignal.dicom-channel-status-assessment/1.0",
    policy_version: "dicom-waveform-channel-status-policy/1.0.0",
    source_attribute: Object.freeze({
      tag: "003A0205", value_representation: "CS", field_state: parsed.fieldState,
      reported_values: Object.freeze([...parsed.values]), invalid_values: Object.freeze([...parsed.invalidValues]),
    }),
    recognized_values: Object.freeze(unique(recognized)),
    unrecognized_values: Object.freeze(unique(unrecognized)),
    duplicate_values: Object.freeze(unique(duplicateValues)),
    status_consistency: consistency,
    channel_disposition: channelDisposition,
    metrology_disposition: metrologyDisposition,
    physical_conversion_status: conversionStatus,
    preservation: Object.freeze({
      raw_samples: "UNCHANGED", decoder_physical_values: "UNCHANGED", padding_mask: "UNCHANGED", physical_calibration_verified: false,
    }),
    rationale: Object.freeze(rationale),
  });
}
