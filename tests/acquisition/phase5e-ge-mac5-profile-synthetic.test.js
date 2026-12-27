import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { decodeDicomPart10Waveforms } from "../../src/acquisition/dicom-part10/adapter.js";
import { buildDicomWaveformFixture } from "../fixtures/dicom-waveform-fixture.js";

const profile = JSON.parse(readFileSync(new URL("../../profiles/ge-healthcare/mac5-v3.00-sp01.json", import.meta.url), "utf8"));
const waveformProfile = profile.waveform_profiles[0];

function buildProfileDerivedSyntheticFixture() {
  const explicitLittleEndian = profile.interfaces.transfer_syntaxes.find(
    item => item.uid === "1.2.840.10008.1.2.1"
  );
  const unit = waveformProfile.channel_sensitivity_unit.value;

  return buildDicomWaveformFixture({
    transferSyntaxUID: explicitLittleEndian.uid,
    sopClassUID: waveformProfile.sop_class_uid,
    waveformGroups: waveformProfile.groups.map(group => ({
      waveformOriginality: group.originality.value,
      channelCount: group.number_of_channels.value,
      sampleCount: group.number_of_samples.value,
      samplingFrequencyHz: group.sampling_frequency_hz.value,
      bitsAllocated: group.waveform_bits_allocated.value,
      bitsStored: group.waveform_bits_stored.value,
      interpretation: group.sample_interpretation.value
    })),
    includeChannelSourceSequence: true,
    channelLabels: waveformProfile.channels.map(channel => channel.label),
    channelSourceCodeValues: waveformProfile.channels.map(channel => channel.source_code.code_value),
    channelSourceCodingSchemes: waveformProfile.channels.map(channel => channel.source_code.coding_scheme),
    channelSourceCodingSchemeVersions: waveformProfile.channels.map(channel => channel.source_code.coding_scheme_version),
    channelSourceCodeMeanings: waveformProfile.channels.map(channel => channel.source_code.code_meaning),
    sensitivity: waveformProfile.channel_sensitivity.value,
    sensitivityUnitCodeValue: unit.code_value,
    sensitivityUnitCodingScheme: unit.coding_scheme_designator,
    sensitivityUnitCodingSchemeVersion: unit.coding_scheme_version,
    sensitivityUnitCodeMeaning: unit.code_meaning,
    sensitivityCorrectionFactor: waveformProfile.channel_sensitivity_correction_factor.value,
    channelBaseline: waveformProfile.channel_baseline.value,
    channelSampleSkew: waveformProfile.channel_sample_skew.value,
    deviceProvenance: {
      modality: "ECG",
      manufacturer: profile.identity.manufacturer.value,
      manufacturerModelName: "MAC 5 A5",
      softwareVersions: [profile.identity.software_version.value]
    }
  });
}

test("synthetic manufacturer-documentation fixture exercises the 12-channel Part 10 adapter and Phase 3 decoder", () => {
  const bytes = buildProfileDerivedSyntheticFixture();
  const result = decodeDicomPart10Waveforms(bytes);

  assert.equal(result.source.sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(result.fileMeta.transferSyntaxUID, "1.2.840.10008.1.2.1");
  assert.equal(result.dataset.deviceProvenance.manufacturer, "GE HealthCare");
  assert.equal(result.dataset.deviceProvenance.manufacturerModelName, "MAC 5 A5");
  assert.ok([].concat(result.dataset.deviceProvenance.softwareVersions).includes("V3.00 SP01"));
  assert.equal(result.waveformGroups.length, 2);
  assert.deepEqual(
    result.waveformGroups.map(group => group.waveformOriginality),
    ["ORIGINAL", "DERIVED"]
  );

  for (const [groupIndex, group] of result.waveformGroups.entries()) {
    const expectedGroup = waveformProfile.groups[groupIndex];
    assert.equal(group.numberOfChannels, 12);
    assert.equal(group.numberOfSamples, expectedGroup.number_of_samples.value);
    assert.equal(group.samplingFrequencyHz, 1000);
    assert.equal(group.waveformBitsAllocated, 16);
    assert.deepEqual(group.waveformBitsStoredByChannel, Array(12).fill(16));
    assert.equal(group.decoded.channels.length, 12);

    for (const [channelIndex, channel] of group.decoded.channels.entries()) {
      const expectedChannel = waveformProfile.channels[channelIndex];
      assert.equal(channel.metadata.channelLabel, expectedChannel.label);
      assert.equal(channel.raw_samples.length, expectedGroup.number_of_samples.value);
      assert.equal(channel.metadata.channelSourceSequence[0].codeValue, expectedChannel.source_code.code_value);
      assert.equal(channel.metadata.channelSourceSequence[0].codingSchemeDesignator, "SCPECG");
      assert.equal(channel.metadata.channelSourceSequence[0]["00080103"], "1.3");
      assert.equal(channel.physical_calibration.status, "converted_from_dicom_channel_calibration_metadata");
      assert.equal(channel.physical_calibration.output_unit, "mV");
    }
  }

  const firstChannel = result.waveformGroups[0].decoded.channels[0];
  assert.deepEqual(firstChannel.raw_samples.slice(0, 3), [1, -2, 3]);
  assert.ok(Math.abs(firstChannel.physical_calibration.samples_millivolts[0] - 0.00488) < 1e-15);
  assert.ok(Math.abs(firstChannel.physical_calibration.samples_millivolts[1] + 0.00976) < 1e-15);
  assert.ok(Math.abs(firstChannel.physical_calibration.samples_millivolts[2] - 0.01464) < 1e-15);

  assert.equal(result.iodValidation.status, "not_performed");
  assert.equal(result.clinicalInterpretation.status, "not_performed");
  assert.equal(profile.evidence_assessment.actual_device_instance, "NOT_RUN");
  assert.equal(profile.evidence_assessment.physical_calibration, "NOT_ESTABLISHED");
});

test("synthetic profile fixture preserves coded sensitivity unit version and does not imply a real device export", () => {
  const result = decodeDicomPart10Waveforms(buildProfileDerivedSyntheticFixture());
  const group = result.waveformGroups[0];
  const channel = group.decoded.channels[0];
  const unitSequence = channel.metadata.parsedDicomAttributes["003A0211"].value;

  assert.equal(channel.metadata.channelSensitivity, 4.88);
  assert.equal(channel.metadata.channelSensitivityUnits.codeValue, "uV");
  assert.equal(channel.metadata.channelSensitivityUnits.codingSchemeDesignator, "UCUM");
  assert.equal(unitSequence[0]["00080103"], "1.4");
  assert.equal(profile.evidence_assessment.external_device_interoperability, "NOT_RUN");
});
