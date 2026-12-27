import { createHash } from "node:crypto";
import { resolveManufacturerDocumentedCode } from "../terminology/device-profile-coded-values.js";
import { validateDeviceProfileV2 } from "../contracts/device-profile-v2.js";

const ALLOWED_ATTESTATIONS = new Set(["NOT_PROVIDED", "USER_ATTESTED_EXPORT"]);

function scalarString(value) {
  if (Array.isArray(value)) return value.length === 1 ? String(value[0]) : "";
  return typeof value === "string" ? value : "";
}

function numberMatches(actual, expected) {
  return typeof actual === "number" && Number.isFinite(actual)
    && Math.abs(actual - expected) <= Math.max(1e-12, Math.abs(expected) * 1e-9);
}

function hashSamples(samples) {
  if (!Array.isArray(samples)) return null;
  const canonical = Buffer.alloc(samples.length * 8);
  for (let index = 0; index < samples.length; index += 1) {
    if (!Number.isSafeInteger(samples[index])) return null;
    canonical.writeBigInt64LE(BigInt(samples[index]), index * 8);
  }
  return createHash("sha256").update(canonical).digest("hex");
}

function check(checks, code, passed, location, statusWhenFalse = "FAIL") {
  checks.push(Object.freeze({
    code,
    status: passed ? "PASS" : statusWhenFalse,
    location,
  }));
}

function codedUnitVersion(channel) {
  const unitItems = channel?.metadata?.parsedDicomAttributes?.["003A0211"]?.value;
  if (!Array.isArray(unitItems) || unitItems.length !== 1) return null;
  const item = unitItems[0];
  return item && typeof item === "object" ? item["00080103"] ?? null : null;
}

function channelCode(channel) {
  const values = channel?.metadata?.channelSourceSequence;
  if (!Array.isArray(values) || values.length !== 1) return null;
  const source = values[0];
  if (!source || typeof source !== "object") return null;
  return {
    ...source,
    codingSchemeVersion: source.codingSchemeVersion ?? source["00080103"] ?? null,
  };
}

function channelUnit(channel) {
  return channel?.metadata?.channelSensitivityUnits ?? null;
}

function buildCrossParserAssessment(decoded, preflight) {
  if (!preflight || preflight.status !== "PASS" || !preflight.result) {
    return Object.freeze({
      status: "NOT_RUN",
      reason: preflight?.status === "FAILED"
        ? "INDEPENDENT_PARSER_PREFLIGHT_FAILED"
        : "INDEPENDENT_PARSER_UNAVAILABLE",
      compared_fields: Object.freeze([]),
    });
  }

  const independent = preflight.result;
  const comparisons = [];
  const compare = (code, same) => comparisons.push({ code, same: same === true });

  compare("SOURCE_FILE_SHA256", independent.source?.sha256 === decoded.source.sha256);
  compare("SOURCE_FILE_BYTE_LENGTH", independent.source?.byte_length === decoded.source.byteLength);
  compare("SOP_CLASS_UID", independent.dataset?.sop_class_uid === decoded.dataset.sopClassUID);
  compare("TRANSFER_SYNTAX_UID", independent.file_meta?.transfer_syntax_uid === decoded.fileMeta.transferSyntaxUID);

  const independentGroups = independent.waveform_groups;
  compare("WAVEFORM_GROUP_COUNT", Array.isArray(independentGroups) && independentGroups.length === decoded.waveformGroups.length);

  if (Array.isArray(independentGroups) && independentGroups.length === decoded.waveformGroups.length) {
    decoded.waveformGroups.forEach((group, groupIndex) => {
      const other = independentGroups[groupIndex];
      compare(`GROUP_${groupIndex}_WAVEFORM_DATA_SHA256`, other?.waveform_data_sha256 === group.valueField.sha256);
      compare(`GROUP_${groupIndex}_CHANNEL_COUNT`, other?.number_of_channels === group.numberOfChannels);
      compare(`GROUP_${groupIndex}_SAMPLE_COUNT`, other?.number_of_samples === group.numberOfSamples);
      compare(`GROUP_${groupIndex}_SAMPLE_FREQUENCY`, numberMatches(other?.sampling_frequency_hz, group.samplingFrequencyHz));

      const independentChannelHashes = other?.channel_sample_sha256;
      compare(
        `GROUP_${groupIndex}_CHANNEL_SAMPLE_HASH_COUNT`,
        Array.isArray(independentChannelHashes) && independentChannelHashes.length === group.decoded.channels.length,
      );
      if (Array.isArray(independentChannelHashes) && independentChannelHashes.length === group.decoded.channels.length) {
        group.decoded.channels.forEach((channel, channelIndex) => {
          compare(
            `GROUP_${groupIndex}_CHANNEL_${channelIndex}_SAMPLE_SHA256`,
            independentChannelHashes[channelIndex] === hashSamples(channel.raw_samples),
          );
        });
      }
    });
  }

  const allMatched = comparisons.every(item => item.same);
  return Object.freeze({
    status: allMatched ? "PASS" : "MISMATCH",
    reason: allMatched
      ? "INDEPENDENT_PYDICOM_PARSE_AND_PER_CHANNEL_SAMPLE_HASHES_MATCH"
      : "INDEPENDENT_PARSER_OUTPUT_DIFFERS",
    compared_fields: Object.freeze(comparisons.map(({ code, same }) => Object.freeze({
      code,
      status: same ? "PASS" : "FAIL",
    }))),
    validator: independent.validator ?? "pydicom",
    validator_version: independent.pydicom_version ?? null,
  });
}

/**
 * Evaluate a parsed MAC 5 12-lead ECG instance against the manufacturer's
 * documented profile. The result is a documentation-profile assessment only.
 * It does not authenticate the physical device, validate the complete IOD,
 * establish physical calibration, or assess clinical suitability.
 */
export function assessMac5VendorInstance({
  decoded,
  profile,
  sourceAttestation = "NOT_PROVIDED",
  independentPreflight = null,
} = {}) {
  if (!decoded || typeof decoded !== "object") throw new TypeError("decoded must be a Part 10 adapter result");
  validateDeviceProfileV2(profile);
  if (!ALLOWED_ATTESTATIONS.has(sourceAttestation)) throw new RangeError("sourceAttestation is unsupported");

  const waveformProfile = profile.waveform_profiles.find(item => item.profile_id === "ge-mac5-12-lead");
  if (!waveformProfile) throw new TypeError("The selected profile does not contain the documented MAC 5 12-lead waveform profile");

  const checks = [];
  const identity = profile.identity;
  const provenance = decoded.dataset.deviceProvenance ?? {};
  const manufacturer = scalarString(provenance.manufacturer);
  const model = scalarString(provenance.manufacturerModelName);
  const softwareVersions = Array.isArray(provenance.softwareVersions)
    ? provenance.softwareVersions.map(value => String(value))
    : typeof provenance.softwareVersions === "string"
      ? provenance.softwareVersions.split("\\")
      : [];

  const identityMatches = identity.manufacturer?.status === "PRESENT"
    && identity.model_names?.status === "PRESENT"
    && identity.software_version?.status === "PRESENT"
    && manufacturer === identity.manufacturer.value
    && identity.model_names.value.includes(model)
    && softwareVersions.includes(identity.software_version.value);

  check(checks, "MANUFACTURER_EXACT_MATCH", manufacturer === identity.manufacturer.value, "DataSet.Manufacturer");
  check(checks, "MODEL_EXACT_MATCH", identity.model_names.value.includes(model), "DataSet.ManufacturerModelName");
  check(checks, "SOFTWARE_VERSION_EXACT_MATCH", softwareVersions.includes(identity.software_version.value), "DataSet.SoftwareVersions");

  const expectedSop = waveformProfile.sop_class_uid;
  check(checks, "SOP_CLASS_MATCHES_DOCUMENTED_12_LEAD_PROFILE",
    decoded.dataset.sopClassUID === expectedSop
      && decoded.fileMeta.mediaStorageSOPClassUID === expectedSop,
    "FileMeta.MediaStorageSOPClassUID/DataSet.SOPClassUID");

  const transferSyntax = profile.interfaces.transfer_syntaxes.find(item => item.uid === decoded.fileMeta.transferSyntaxUID);
  check(checks, "TRANSFER_SYNTAX_DECLARED_BY_MANUFACTURER",
    transferSyntax?.device_support?.status === "PRESENT" && transferSyntax.device_support.value === true,
    "FileMeta.TransferSyntaxUID");
  check(checks, "TRANSFER_SYNTAX_SUPPORTED_BY_CARDIOSIGNAL_PARSER",
    transferSyntax?.cardiosignal_parser_support === "SUPPORTED",
    "CardioSignalParser.TransferSyntaxSupport");

  const groups = decoded.waveformGroups;
  check(checks, "WAVEFORM_GROUP_CARDINALITY",
    Array.isArray(groups) && groups.length === waveformProfile.groups.length,
    "DataSet.WaveformSequence");

  const codeAssessmentCounts = { exact: 0, version_unconfirmed: 0, mismatch: 0, not_documented: 0 };
  const meaningDifferences = [];
  const channelGroupSummaries = [];

  if (Array.isArray(groups)) {
    groups.forEach((group, groupIndex) => {
      const expected = waveformProfile.groups[groupIndex];
      if (!expected) {
        check(checks, `GROUP_${groupIndex}_NOT_DOCUMENTED`, false, `DataSet.WaveformSequence[${groupIndex}]`);
        return;
      }
      const path = `DataSet.WaveformSequence[${groupIndex}]`;
      check(checks, `GROUP_${groupIndex}_ORIGINALITY`,
        group.waveformOriginality === expected.originality.value, `${path}.WaveformOriginality`);
      check(checks, `GROUP_${groupIndex}_CHANNEL_COUNT`,
        group.numberOfChannels === expected.number_of_channels.value, `${path}.NumberOfWaveformChannels`);
      check(checks, `GROUP_${groupIndex}_SAMPLE_COUNT`,
        group.numberOfSamples === expected.number_of_samples.value, `${path}.NumberOfWaveformSamples`);
      check(checks, `GROUP_${groupIndex}_SAMPLING_FREQUENCY`,
        numberMatches(group.samplingFrequencyHz, expected.sampling_frequency_hz.value), `${path}.SamplingFrequency`);
      check(checks, `GROUP_${groupIndex}_BITS_ALLOCATED`,
        group.waveformBitsAllocated === expected.waveform_bits_allocated.value, `${path}.WaveformBitsAllocated`);
      check(checks, `GROUP_${groupIndex}_BITS_STORED`,
        Array.isArray(group.waveformBitsStoredByChannel)
          && group.waveformBitsStoredByChannel.length === expected.number_of_channels.value
          && group.waveformBitsStoredByChannel.every(value => value === expected.waveform_bits_stored.value),
        `${path}.ChannelDefinitionSequence.WaveformBitsStored`);
      check(checks, `GROUP_${groupIndex}_SAMPLE_INTERPRETATION`,
        group.decoded.waveform_sample_interpretation === expected.sample_interpretation.value,
        `${path}.WaveformSampleInterpretation`);

      const channels = group.decoded.channels;
      const channelHashes = [];
      check(checks, `GROUP_${groupIndex}_CHANNEL_DEFINITION_CARDINALITY`,
        Array.isArray(channels) && channels.length === expected.number_of_channels.value,
        `${path}.ChannelDefinitionSequence`);

      if (Array.isArray(channels)) {
        channels.forEach((channel, channelIndex) => {
          const expectedChannel = waveformProfile.channels[channelIndex];
          const channelPath = `${path}.ChannelDefinitionSequence[${channelIndex}]`;
          if (!expectedChannel) {
            check(checks, `GROUP_${groupIndex}_CHANNEL_${channelIndex}_NOT_DOCUMENTED`, false, channelPath);
            return;
          }

          const source = channelCode(channel);
          const sourceExact = source
            && source.codeValue === expectedChannel.source_code.code_value
            && source.codingSchemeDesignator === expectedChannel.source_code.coding_scheme
            && source.codingSchemeVersion === expectedChannel.source_code.coding_scheme_version;
          check(checks, `GROUP_${groupIndex}_CHANNEL_${channelIndex}_SOURCE_IDENTITY`,
            sourceExact === true, `${channelPath}.ChannelSourceSequence`);

          let resolution = null;
          if (identityMatches && source) {
            resolution = resolveManufacturerDocumentedCode({
              profile,
              deviceIdentity: {
                manufacturer,
                model,
                softwareVersion: identity.software_version.value,
              },
              sequenceTag: "003A0208",
              codeValue: source.codeValue,
              codingSchemeDesignator: source.codingSchemeDesignator,
              codingSchemeVersion: source.codingSchemeVersion,
              codeMeaning: source.codeMeaning,
            });
          }
          if (resolution?.status === "DOCUMENTED_EXACT_MATCH") codeAssessmentCounts.exact += 1;
          else if (resolution?.status === "DOCUMENTED_MATCH_VERSION_UNCONFIRMED") codeAssessmentCounts.version_unconfirmed += 1;
          else if (resolution?.status === "CODE_NOT_IN_DOCUMENTED_SET") codeAssessmentCounts.not_documented += 1;
          else if (resolution) codeAssessmentCounts.mismatch += 1;

          if (source && source.codeMeaning !== expectedChannel.source_code.code_meaning) {
            meaningDifferences.push({ group_index: groupIndex, channel_index: channelIndex });
          }

          const unit = channelUnit(channel);
          const unitVersion = codedUnitVersion(channel);
          const unitResolution = identityMatches && unit
            ? resolveManufacturerDocumentedCode({
                profile,
                deviceIdentity: {
                  manufacturer,
                  model,
                  softwareVersion: identity.software_version.value,
                },
                sequenceTag: "003A0211",
                codeValue: unit.codeValue,
                codingSchemeDesignator: unit.codingSchemeDesignator,
                codingSchemeVersion: unitVersion,
                codeMeaning: unit.codeMeaning,
              })
            : null;
          check(checks, `GROUP_${groupIndex}_CHANNEL_${channelIndex}_SENSITIVITY_UNIT`,
            unitResolution?.status === "DOCUMENTED_EXACT_MATCH",
            `${channelPath}.ChannelSensitivityUnitsSequence`);

          const metadata = channel.metadata ?? {};
          check(checks, `GROUP_${groupIndex}_CHANNEL_${channelIndex}_SENSITIVITY`,
            numberMatches(metadata.channelSensitivity, waveformProfile.channel_sensitivity.value),
            `${channelPath}.ChannelSensitivity`);
          check(checks, `GROUP_${groupIndex}_CHANNEL_${channelIndex}_CORRECTION_FACTOR`,
            numberMatches(metadata.channelSensitivityCorrectionFactor, waveformProfile.channel_sensitivity_correction_factor.value),
            `${channelPath}.ChannelSensitivityCorrectionFactor`);
          check(checks, `GROUP_${groupIndex}_CHANNEL_${channelIndex}_BASELINE`,
            numberMatches(metadata.channelBaseline, waveformProfile.channel_baseline.value),
            `${channelPath}.ChannelBaseline`);
          check(checks, `GROUP_${groupIndex}_CHANNEL_${channelIndex}_SAMPLE_SKEW`,
            numberMatches(metadata.channelSampleSkew, waveformProfile.channel_sample_skew.value),
            `${channelPath}.ChannelSampleSkew`);

          channelHashes.push(hashSamples(channel.raw_samples));
        });
      }

      channelGroupSummaries.push(Object.freeze({
        group_index: groupIndex,
        originality_matches: group.waveformOriginality === expected.originality.value,
        channel_count: group.numberOfChannels,
        sample_count: group.numberOfSamples,
        sampling_frequency_hz: group.samplingFrequencyHz,
        waveform_data_sha256: group.valueField.sha256,
        channel_sample_sha256: Object.freeze(channelHashes),
      }));
    });
  }

  const independentConcordance = buildCrossParserAssessment(decoded, independentPreflight);
  const failedChecks = checks.filter(item => item.status === "FAIL");
  const reviewChecks = checks.filter(item => item.status === "REQUIRES_REVIEW");
  const outcome = failedChecks.length > 0
    ? "DOCUMENTATION_PROFILE_DEVIATION"
    : reviewChecks.length > 0
      ? "REQUIRES_REVIEW"
      : "PROFILE_CONSISTENT_ORIGIN_UNVERIFIED";

  return Object.freeze({
    schema_version: "cardiosignal.mac5-vendor-instance-assessment/1.0",
    profile_id: profile.profile_id,
    outcome,
    source: Object.freeze({
      byte_length: decoded.source.byteLength,
      sha256: decoded.source.sha256,
      digest_scope: "ENTIRE_RECEIVED_DICOM_PART10_FILE",
    }),
    reported_device_identity: Object.freeze({
      manufacturer_matches_profile: manufacturer === identity.manufacturer.value,
      model_matches_profile: identity.model_names.value.includes(model),
      software_version_matches_profile: softwareVersions.includes(identity.software_version.value),
      exact_profile_identity_match: identityMatches,
      identity_authenticity: "NOT_VERIFIED",
    }),
    dicom: Object.freeze({
      sop_class_uid: decoded.dataset.sopClassUID,
      transfer_syntax_uid: decoded.fileMeta.transferSyntaxUID,
      transfer_syntax_device_support: transferSyntax?.device_support?.value === true ? "DOCUMENTED_SUPPORTED" : "NOT_DOCUMENTED_SUPPORTED",
      transfer_syntax_parser_support: transferSyntax?.cardiosignal_parser_support ?? "NOT_ASSESSED",
      waveform_group_count: groups.length,
    }),
    waveform_groups: Object.freeze(channelGroupSummaries),
    coded_value_assessment: Object.freeze({
      channel_source_exact_matches: codeAssessmentCounts.exact,
      channel_source_version_unconfirmed: codeAssessmentCounts.version_unconfirmed,
      channel_source_not_documented: codeAssessmentCounts.not_documented,
      channel_source_resolution_review: codeAssessmentCounts.mismatch,
      display_meaning_differences: meaningDifferences.length,
      display_meaning_differences_do_not_change_code_identity: true,
    }),
    checks: Object.freeze(checks),
    independent_parser_concordance: independentConcordance,
    evidence_assessment: Object.freeze({
      manufacturer_documentation_profile_consistency: failedChecks.length === 0 ? "PASS" : "FAIL",
      source_file_sha256_calculated: "PASS",
      independent_parser_concordance: independentConcordance.status,
      actual_device_instance: "NOT_INDEPENDENTLY_VERIFIED",
      full_iod_conformance: "NOT_CLAIMED",
      physical_calibration: "NOT_ESTABLISHED",
      metrology: "NOT_ESTABLISHED",
      clinical_validation: "NOT_ESTABLISHED",
    }),
    provenance_attestation: Object.freeze({
      status: sourceAttestation,
      meaning: sourceAttestation === "USER_ATTESTED_EXPORT"
        ? "USER_ATTESTED_NOT_INDEPENDENTLY_VERIFIED"
        : "NOT_PROVIDED",
    }),
    limitations: Object.freeze([
      "This assessment covers only the GE MAC 5 V3.00 SP01 12-lead ECG waveform profile documented in DOC3354165 Rev. 1.",
      "Manufacturer/model/software values are self-reported DICOM metadata and do not authenticate the physical device.",
      "The independent pydicom comparison establishes parser and waveform-sample hash concordance only; it is not a complete SOP Class IOD validation.",
      "The SCPECG 1.3 coding scheme is preserved as declared by the manufacturer; current-edition Context Group conformance is not adjudicated by this assessment.",
      "Filter alternatives in the manufacturer statement are selectable configuration options and are not validated as active acquisition settings.",
      "DICOM metadata conversion is not physical calibration or metrological traceability.",
      "No clinical quality, morphology, diagnosis, prognosis or treatment decision is assessed.",
    ]),
  });
}
