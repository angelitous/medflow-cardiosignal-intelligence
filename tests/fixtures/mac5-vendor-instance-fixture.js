import { readFileSync } from "node:fs";
import { buildDicomWaveformFixture } from "./dicom-waveform-fixture.js";

const profile = JSON.parse(readFileSync(
  new URL("../../profiles/ge-healthcare/mac5-v3.00-sp01.json", import.meta.url),
  "utf8",
));

export function buildMac5VendorDocumentationFixture(overrides = {}) {
  const waveformProfile = profile.waveform_profiles.find(item => item.profile_id === "ge-mac5-12-lead");
  const unit = waveformProfile.channel_sensitivity_unit.value;
  const channels = waveformProfile.channels;

  const waveformGroups = waveformProfile.groups.map(group => ({
    waveformOriginality: group.originality.value,
    channelCount: group.number_of_channels.value,
    sampleCount: group.number_of_samples.value,
    samplingFrequencyHz: group.sampling_frequency_hz.value,
    bitsAllocated: group.waveform_bits_allocated.value,
    bitsStored: group.waveform_bits_stored.value,
    interpretation: group.sample_interpretation.value,
    channelSampleSkew: waveformProfile.channel_sample_skew.value,
  }));

  return buildDicomWaveformFixture({
    transferSyntaxUID: "1.2.840.10008.1.2.1",
    sopClassUID: waveformProfile.sop_class_uid,
    waveformGroups,
    includeChannelSourceSequence: true,
    channelLabels: channels.map(channel => channel.label),
    channelSourceCodeValues: channels.map(channel => channel.source_code.code_value),
    channelSourceCodingSchemes: channels.map(channel => channel.source_code.coding_scheme),
    channelSourceCodingSchemeVersions: channels.map(channel => channel.source_code.coding_scheme_version),
    channelSourceCodeMeanings: channels.map(channel => channel.source_code.code_meaning),
    sensitivity: waveformProfile.channel_sensitivity.value,
    sensitivityUnitCodeValue: unit.code_value,
    sensitivityUnitCodingScheme: unit.coding_scheme_designator,
    sensitivityUnitCodingSchemeVersion: unit.coding_scheme_version,
    sensitivityUnitCodeMeaning: unit.code_meaning,
    sensitivityCorrectionFactor: waveformProfile.channel_sensitivity_correction_factor.value,
    channelBaseline: waveformProfile.channel_baseline.value,
    deviceProvenance: {
      modality: "ECG",
      manufacturer: "GE HealthCare",
      manufacturerModelName: "MAC 5 A5",
      softwareVersions: ["V3.00 SP01"],
    },
    ...overrides,
  });
}
