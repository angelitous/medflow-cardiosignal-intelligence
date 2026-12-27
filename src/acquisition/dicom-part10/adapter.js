import { decodeDicomWaveformMultiplex } from "../dicom-waveform/decode.js";
import { parseDicomPart10 } from "./parser.js";

/**
 * Parse a constrained DICOM Part 10 waveform profile and decode every multiplex
 * group using the existing, independently tested Phase 3 value decoder.
 *
 * This adapter intentionally does not validate the full SOP Class IOD and does
 * not interpret ECG morphology or clinical meaning.
 */
export function decodeDicomPart10Waveforms(input, options = {}) {
  const { decoder = decodeDicomWaveformMultiplex, ...parserOptions } = options;
  if (typeof decoder !== "function") throw new TypeError("decoder must be a function");
  const parsed = parseDicomPart10(input, parserOptions);
  const groups = parsed.waveformGroups.map((group, index) => {
    const decoded = decoder({
      waveformData: group.waveformData,
      numberOfWaveformChannels: group.numberOfWaveformChannels,
      numberOfWaveformSamples: group.numberOfWaveformSamples,
      samplingFrequencyHz: group.samplingFrequencyHz,
      waveformBitsAllocated: group.waveformBitsAllocated,
      waveformBitsStored: group.waveformBitsStored,
      waveformSampleInterpretation: group.waveformSampleInterpretation,
      channelDefinitions: group.channelDefinitions,
      littleEndian: true,
      waveformPaddingValue: group.waveformPaddingValue,
      waveformOriginality: group.waveformOriginality,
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
      waveformBitsStoredDerivation: "read_from_DICOM_attribute_003A021A_Waveform_Bits_Stored",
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
    diagnostics: parsed.diagnostics,
    iodValidation: parsed.iodValidation,
    clinicalInterpretation: Object.freeze({ status: "not_performed", reason: "This adapter decodes acquisition values only; it does not assess ECG quality, morphology, diagnosis or prognosis." }),
  });
}
