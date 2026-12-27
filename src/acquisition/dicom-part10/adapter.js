import { decodeDicomWaveformMultiplex } from "../dicom-waveform/decode.js";
import { parseDicomPart10 } from "./parser.js";
import { assessDicomChannelStatus } from "../../metrology/dicom-channel-status.js";
import { resolveDicomWaveformAnnotations } from "../../metrology/dicom-waveform-annotations.js";

const SIGNED_SAMPLE_INTERPRETATIONS = new Set(["SB", "SS", "SL", "SV"]);

function validatePerChannelStoredRanges(decoded, bitsStoredByChannel, interpretation) {
  if (!decoded || !Array.isArray(decoded.channels) || decoded.channels.length !== bitsStoredByChannel.length) {
    throw new TypeError("waveform decoder must return one decoded channel per Channel Definition Sequence item");
  }
  const signed = SIGNED_SAMPLE_INTERPRETATIONS.has(interpretation);
  for (let channelIndex = 0; channelIndex < bitsStoredByChannel.length; channelIndex += 1) {
    const bitsStored = bitsStoredByChannel[channelIndex];
    const channel = decoded.channels[channelIndex];
    if (!Array.isArray(channel.raw_samples)) {
      throw new TypeError("decoded channel raw_samples must be an array");
    }
    const minimum = signed ? -(2 ** (bitsStored - 1)) : 0;
    const maximum = signed ? (2 ** (bitsStored - 1)) - 1 : (2 ** bitsStored) - 1;
    for (let sampleIndex = 0; sampleIndex < channel.raw_samples.length; sampleIndex += 1) {
      if (channel.padding_mask?.[sampleIndex] === true) continue;
      const value = channel.raw_samples[sampleIndex];
      if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
        throw new RangeError(
          `Decoded channel ${channelIndex} sample ${sampleIndex} (${value}) is outside the ${bitsStored}-bit ${signed ? "signed" : "unsigned"} Waveform Bits Stored range`
        );
      }
    }
  }
}

/**
 * Parse a constrained DICOM Part 10 waveform profile and decode every multiplex
 * group using the existing Phase 3 value decoder. Waveform Bits Stored is
 * validated per channel by this adapter; the Phase 3 decoder remains unchanged.
 *
 * This adapter intentionally does not validate the full SOP Class IOD and does
 * not interpret ECG morphology or clinical meaning.
 */
export function decodeDicomPart10Waveforms(input, options = {}) {
  const { decoder = decodeDicomWaveformMultiplex, ...parserOptions } = options;
  if (typeof decoder !== "function") throw new TypeError("decoder must be a function");
  const parsed = parseDicomPart10(input, parserOptions);
  const annotationAssessment = resolveDicomWaveformAnnotations(
    parsed.waveformAnnotations ?? [],
    parsed.waveformGroups,
    { sopClassUID: parsed.dataset.sopClassUID }
  );
  const groups = parsed.waveformGroups.map((group, index) => {
    const bitsStoredByChannel = group.waveformBitsStoredByChannel;
    const decoderBitsStored = Math.max(...bitsStoredByChannel);
    const rawDecoded = decoder({
      waveformData: group.waveformData,
      numberOfWaveformChannels: group.numberOfWaveformChannels,
      numberOfWaveformSamples: group.numberOfWaveformSamples,
      samplingFrequencyHz: group.samplingFrequencyHz,
      waveformBitsAllocated: group.waveformBitsAllocated,
      // Phase 3 accepts a scalar upper bound; this adapter enforces each channel's
      // exact Type 1 width immediately after decode.
      waveformBitsStored: decoderBitsStored,
      waveformSampleInterpretation: group.waveformSampleInterpretation,
      channelDefinitions: group.channelDefinitions,
      littleEndian: true,
      waveformPaddingValue: group.waveformPaddingValue,
      waveformOriginality: group.waveformOriginality,
    });
    validatePerChannelStoredRanges(rawDecoded, bitsStoredByChannel, group.waveformSampleInterpretation);
    const channelsWithStatusAssessment = Object.freeze(rawDecoded.channels.map((channel, channelIndex) => Object.freeze({
      ...channel,
      channel_status_assessment: assessDicomChannelStatus({
        channelStatus: channel.channel_status,
        physicalCalibrationStatus: channel.physical_calibration?.status ?? null,
      }),
      temporal_annotations: annotationAssessment.by_channel[index][channelIndex],
    })));
    const decoded = Object.freeze({
      ...rawDecoded,
      channels: channelsWithStatusAssessment,
      waveform_bits_stored: group.waveformBitsStored,
      waveform_bits_stored_by_channel: Object.freeze([...bitsStoredByChannel]),
    });

    return Object.freeze({
      multiplexGroupIndex: index,
      multiplexGroupLabel: group.multiplexGroupLabel ?? null,
      waveformOriginality: group.waveformOriginality,
      multiplexGroupTimeOffsetMilliseconds: group.multiplexGroupTimeOffsetMilliseconds,
      triggerTimeOffsetMilliseconds: group.triggerTimeOffsetMilliseconds,
      triggerSamplePosition: group.triggerSamplePosition,
      parsedAttributes: group.parsedAttributes,
      numberOfChannels: group.numberOfWaveformChannels,
      numberOfSamples: group.numberOfWaveformSamples,
      samplingFrequencyHz: group.samplingFrequencyHz,
      waveformBitsAllocated: group.waveformBitsAllocated,
      waveformBitsStored: group.waveformBitsStored,
      waveformBitsStoredByChannel: Object.freeze([...bitsStoredByChannel]),
      waveformBitsStoredDerivation: "read_from_ChannelDefinitionSequence_items_003A021A_per_channel",
      valueField: Object.freeze({
        vr: group.waveformDataVr,
        vrSource: group.waveformDataVrSource,
        byteOffset: group.waveformValueOffset,
        offsetSpace: parsed.dataset.offsetSpace,
        byteLength: group.waveformValueLength,
        sha256: decoded.raw_waveform_data_sha256,
      }),
      decoded,
    });
  });

  return Object.freeze({
    adapter: "cardiosignal-dicom-part10-waveform-adapter/0.1.0",
    format: parsed.format,
    source: parsed.source,
    fileMeta: parsed.fileMeta,
    dataset: parsed.dataset,
    waveformGroups: Object.freeze(groups),
    waveformAnnotations: annotationAssessment.annotations,
    annotationAssessment,
    diagnostics: parsed.diagnostics,
    iodValidation: parsed.iodValidation,
    clinicalInterpretation: Object.freeze({ status: "not_performed", reason: "This adapter decodes acquisition values only; it does not assess ECG quality, morphology, diagnosis or prognosis." }),
  });
}
