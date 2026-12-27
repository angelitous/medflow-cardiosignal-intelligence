import test from "node:test";
import assert from "node:assert/strict";
import { assessDicomChannelStatus } from "../../src/metrology/dicom-channel-status.js";
const converted = "converted_from_dicom_channel_calibration_metadata";

test("absent Type 3 Channel Status is NOT_ASSESSED, never inferred as OK", () => {
  const a = assessDicomChannelStatus({ channelStatus: null, physicalCalibrationStatus: converted });
  assert.equal(a.source_attribute.field_state, "NOT_REPORTED");
  assert.deepEqual(a.recognized_values, []);
  assert.equal(a.channel_disposition, "NOT_ASSESSED");
  assert.equal(a.metrology_disposition, "DICOM_METADATA_CONVERSION_ONLY");
  assert.ok(a.rationale.some(text => text.includes("absence is not interpreted as OK")));
});
test("OK is a status report, not a physical calibration pass", () => {
  const a = assessDicomChannelStatus({ channelStatus: "OK", physicalCalibrationStatus: converted });
  assert.equal(a.channel_disposition, "STATUS_OK_ONLY");
  assert.equal(a.metrology_disposition, "DICOM_METADATA_CONVERSION_ONLY");
  assert.equal(a.preservation.physical_calibration_verified, false);
});
test("UNCALIBRATED remains a metrology limitation when numerical conversion metadata exists", () => {
  const a = assessDicomChannelStatus({ channelStatus: ["UNCALIBRATED"], physicalCalibrationStatus: converted });
  assert.equal(a.channel_disposition, "REQUIRES_REVIEW");
  assert.equal(a.metrology_disposition, "UNCALIBRATED_REPORTED");
  assert.equal(a.physical_conversion_status, "CONVERSION_APPLIED_FROM_DICOM_METADATA");
});
test("UNZEROED remains a zero-reference limitation when explicit DICOM baseline metadata are applied", () => {
  const a = assessDicomChannelStatus({ channelStatus: "UNZEROED", physicalCalibrationStatus: converted });
  assert.equal(a.channel_disposition, "REQUIRES_REVIEW");
  assert.equal(a.metrology_disposition, "UNZEROED_REPORTED");
  assert.ok(a.rationale.some(text => text.includes("does not trigger an additional zero correction")));
});
test("QUESTIONABLE requires review without changing decoder conversion state", () => {
  const a = assessDicomChannelStatus({ channelStatus: "QUESTIONABLE", physicalCalibrationStatus: "unavailable_incomplete_metadata" });
  assert.equal(a.channel_disposition, "REQUIRES_REVIEW");
  assert.equal(a.metrology_disposition, "REQUIRES_REVIEW");
  assert.equal(a.physical_conversion_status, "UNAVAILABLE_INCOMPLETE_METADATA");
});
test("TEST DATA, DISCONNECTED and INVALID have distinct conservative dispositions", () => {
  assert.equal(assessDicomChannelStatus({ channelStatus: "TEST DATA" }).channel_disposition, "EXCLUDE_TEST_DATA");
  assert.equal(assessDicomChannelStatus({ channelStatus: "DISCONNECTED" }).channel_disposition, "EXCLUDE_CHANNEL");
  assert.equal(assessDicomChannelStatus({ channelStatus: "INVALID" }).channel_disposition, "REJECT_CHANNEL");
});
test("multi-valued Channel Status preserves values and applies deterministic precedence", () => {
  const a = assessDicomChannelStatus({ channelStatus: ["OK", "QUESTIONABLE", "UNCALIBRATED", "VENDOR FLAG"] });
  assert.deepEqual(a.source_attribute.reported_values, ["OK", "QUESTIONABLE", "UNCALIBRATED", "VENDOR FLAG"]);
  assert.deepEqual(a.recognized_values, ["OK", "QUESTIONABLE", "UNCALIBRATED"]);
  assert.deepEqual(a.unrecognized_values, ["VENDOR FLAG"]);
  assert.equal(a.status_consistency, "CONFLICTING_OK_WITH_NON_OK");
  assert.equal(a.channel_disposition, "REQUIRES_REVIEW");
  assert.equal(a.metrology_disposition, "REQUIRES_REVIEW");
});
test("INVALID takes precedence over other terms while preserving the complete status list", () => {
  const a = assessDicomChannelStatus({ channelStatus: "QUESTIONABLE\\INVALID\\UNCALIBRATED" });
  assert.equal(a.channel_disposition, "REJECT_CHANNEL");
  assert.deepEqual(a.recognized_values, ["QUESTIONABLE", "INVALID", "UNCALIBRATED"]);
});
test("unknown terms and empty values require review without being mapped to OK", () => {
  const unknown = assessDicomChannelStatus({ channelStatus: "VENDOR-SPECIFIC" });
  assert.equal(unknown.channel_disposition, "REQUIRES_REVIEW");
  assert.deepEqual(unknown.unrecognized_values, ["VENDOR-SPECIFIC"]);
  const empty = assessDicomChannelStatus({ channelStatus: "" });
  assert.equal(empty.source_attribute.field_state, "INVALID");
  assert.equal(empty.status_consistency, "INVALID_VALUE");
  assert.equal(empty.channel_disposition, "REQUIRES_REVIEW");
  const emptyMultiplicity = assessDicomChannelStatus({ channelStatus: [] });
  assert.equal(emptyMultiplicity.source_attribute.field_state, "INVALID");
  assert.equal(emptyMultiplicity.channel_disposition, "REQUIRES_REVIEW");
});
test("duplicate terms are reported and source order is retained", () => {
  const a = assessDicomChannelStatus({ channelStatus: ["QUESTIONABLE", "QUESTIONABLE"] });
  assert.deepEqual(a.source_attribute.reported_values, ["QUESTIONABLE", "QUESTIONABLE"]);
  assert.deepEqual(a.duplicate_values, ["QUESTIONABLE"]);
});
test("unsupported unit conversion and incomplete metadata remain distinct from status", () => {
  const unsupported = assessDicomChannelStatus({ channelStatus: "OK", physicalCalibrationStatus: "unavailable_unsupported_unit" });
  assert.equal(unsupported.metrology_disposition, "PHYSICAL_UNIT_CONVERSION_UNAVAILABLE");
  assert.equal(unsupported.physical_conversion_status, "UNAVAILABLE_UNSUPPORTED_UNIT");
  const incomplete = assessDicomChannelStatus({ channelStatus: null, physicalCalibrationStatus: "unavailable_incomplete_metadata" });
  assert.equal(incomplete.metrology_disposition, "NOT_ESTABLISHED");
  assert.equal(incomplete.physical_conversion_status, "UNAVAILABLE_INCOMPLETE_METADATA");
});
test("invalid containers and non-string values are rejected instead of coerced", () => {
  assert.throws(() => assessDicomChannelStatus({ channelStatus: 3 }), /must be a string/);
  assert.throws(() => assessDicomChannelStatus({ channelStatus: ["OK", 1] }), /every Channel Status value must be a string/);
});
