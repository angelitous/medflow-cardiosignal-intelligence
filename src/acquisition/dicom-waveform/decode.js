import { createHash } from "node:crypto";

const SAMPLE_INTERPRETATIONS = new Map([
  ["SB", { bits: 8, signed: true }],
  ["UB", { bits: 8, signed: false }],
  ["SS", { bits: 16, signed: true }],
  ["US", { bits: 16, signed: false }],
  ["SL", { bits: 32, signed: true }],
  ["UL", { bits: 32, signed: false }],
  ["SV", { bits: 64, signed: true }],
  ["UV", { bits: 64, signed: false }],
]);

const UCUM_TO_MILLIVOLTS = new Map([
  ["V", 1000],
  ["mV", 1],
  ["uV", 0.001],
  ["nV", 0.000001],
]);

function requirePositiveInteger(value, name) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
}

function requireFinite(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
}

function normalizeBytes(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value) && !(value instanceof DataView) && value.BYTES_PER_ELEMENT === 1) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new TypeError("waveformData must be an ArrayBuffer or a one-byte typed-array view");
}

function decodeInteger(view, byteOffset, interpretation, littleEndian) {
  switch (interpretation) {
    case "SB": return view.getInt8(byteOffset);
    case "UB": return view.getUint8(byteOffset);
    case "SS": return view.getInt16(byteOffset, littleEndian);
    case "US": return view.getUint16(byteOffset, littleEndian);
    case "SL": return view.getInt32(byteOffset, littleEndian);
    case "UL": return view.getUint32(byteOffset, littleEndian);
    case "SV": {
      const value = view.getBigInt64(byteOffset, littleEndian);
      const number = Number(value);
      if (!Number.isSafeInteger(number)) {
        throw new RangeError("64-bit signed waveform sample exceeds JavaScript safe integer precision; preserve and process it with an exact-integer backend");
      }
      return number;
    }
    case "UV": {
      const value = view.getBigUint64(byteOffset, littleEndian);
      const number = Number(value);
      if (!Number.isSafeInteger(number)) {
        throw new RangeError("64-bit unsigned waveform sample exceeds JavaScript safe integer precision; preserve and process it with an exact-integer backend");
      }
      return number;
    }
    default: throw new RangeError(`Unsupported Waveform Sample Interpretation: ${interpretation}`);
  }
}

function validateStoredRange(sample, bitsStored, signed, index) {
  const minimum = signed ? -(2 ** (bitsStored - 1)) : 0;
  const maximum = signed ? (2 ** (bitsStored - 1)) - 1 : (2 ** bitsStored) - 1;
  if (sample < minimum || sample > maximum) {
    throw new RangeError(`Decoded sample ${index} (${sample}) is outside the ${bitsStored}-bit ${signed ? "signed" : "unsigned"} stored-value range; sign extension or metadata is inconsistent`);
  }
}

function channelPhysicalCalibration(definition, rawSamples, paddingMask) {
  const sensitivity = definition.channelSensitivity;
  const units = definition.channelSensitivityUnits;
  const correctionFactor = definition.channelSensitivityCorrectionFactor;
  const baseline = definition.channelBaseline;

  if (sensitivity === undefined || units === undefined || correctionFactor === undefined || baseline === undefined) {
    return Object.freeze({
      status: "unavailable_incomplete_metadata",
      unit_code: units?.codeValue ?? null,
      coding_scheme: units?.codingSchemeDesignator ?? null,
      samples_millivolts: null,
      reason: "DICOM sensitivity, coded units, correction factor and baseline are required for physical-unit conversion",
    });
  }

  requireFinite(sensitivity, "channelDefinition.channelSensitivity");
  requireFinite(correctionFactor, "channelDefinition.channelSensitivityCorrectionFactor");
  requireFinite(baseline, "channelDefinition.channelBaseline");
  if (sensitivity <= 0 || correctionFactor <= 0) {
    throw new RangeError("DICOM channel sensitivity and correction factor must be positive");
  }

  const codeValue = units.codeValue;
  const codingSchemeDesignator = units.codingSchemeDesignator;
  if (codingSchemeDesignator !== "UCUM" || !UCUM_TO_MILLIVOLTS.has(codeValue)) {
    return Object.freeze({
      status: "unavailable_unsupported_unit",
      unit_code: codeValue ?? null,
      coding_scheme: codingSchemeDesignator ?? null,
      samples_millivolts: null,
      reason: "Physical conversion is restricted to explicitly supported UCUM voltage units",
    });
  }

  const unitScale = UCUM_TO_MILLIVOLTS.get(codeValue);
  const calibratedSamples = rawSamples.map((sample, index) => (
    paddingMask?.[index] ? null : (sample * sensitivity * correctionFactor + baseline) * unitScale
  ));
  return Object.freeze({
    status: "converted_from_dicom_channel_calibration_metadata",
    unit_code: codeValue,
    coding_scheme: codingSchemeDesignator,
    sensitivity_per_lsb: sensitivity,
    correction_factor: correctionFactor,
    channel_baseline: baseline,
    output_unit: "mV",
    conversion_formula: "(encoded_sample * ChannelSensitivity * ChannelSensitivityCorrectionFactor + ChannelBaseline) * UCUM_unit_scale_to_mV",
    samples_millivolts: Object.freeze(calibratedSamples),
  });
}

function getChannelStartOffsetSeconds(definition, samplingFrequencyHz) {
  const timeSkew = definition.channelTimeSkew;
  const sampleSkew = definition.channelSampleSkew;
  const hasTimeSkew = timeSkew !== undefined && timeSkew !== null;
  const hasSampleSkew = sampleSkew !== undefined && sampleSkew !== null;

  if (hasTimeSkew) requireFinite(timeSkew, "channelDefinition.channelTimeSkew");
  if (hasSampleSkew) requireFinite(sampleSkew, "channelDefinition.channelSampleSkew");

  // Both DICOM attributes are retained independently. Do not silently choose
  // one as authoritative or align channels when both are supplied.
  if (hasTimeSkew && hasSampleSkew) {
    return Object.freeze({
      seconds: null,
      source: "both_specified_unresolved",
      channel_time_skew_seconds: timeSkew,
      channel_sample_skew: sampleSkew,
      channel_sample_skew_seconds: sampleSkew / samplingFrequencyHz,
      consistency_status: "not_reconciled",
    });
  }
  if (hasTimeSkew) {
    return Object.freeze({
      seconds: timeSkew,
      source: "ChannelTimeSkew",
      channel_time_skew_seconds: timeSkew,
      channel_sample_skew: null,
      channel_sample_skew_seconds: null,
      consistency_status: "single_attribute_available",
    });
  }
  if (hasSampleSkew) {
    return Object.freeze({
      seconds: sampleSkew / samplingFrequencyHz,
      source: "ChannelSampleSkew",
      channel_time_skew_seconds: null,
      channel_sample_skew: sampleSkew,
      channel_sample_skew_seconds: sampleSkew / samplingFrequencyHz,
      consistency_status: "single_attribute_available",
    });
  }
  return Object.freeze({
    seconds: null,
    source: "not_specified",
    channel_time_skew_seconds: null,
    channel_sample_skew: null,
    channel_sample_skew_seconds: null,
    consistency_status: "not_specified",
  });
}

function cloneMetadataValue(value, seen = new WeakMap()) {
  if (value === null || typeof value !== "object") return value;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value;
  if (seen.has(value)) return seen.get(value);

  const output = Array.isArray(value) ? [] : {};
  seen.set(value, output);
  for (const [key, nestedValue] of Object.entries(value)) {
    output[key] = cloneMetadataValue(nestedValue, seen);
  }
  return Object.freeze(output);
}

function cloneOptionalMetadata(definition) {
  // Preserve every enumerable attribute supplied by the DICOM parser, including
  // nested derivation, source-waveform, filter and impedance sequences.
  return cloneMetadataValue(definition);
}

/**
 * Decode a DICOM Waveform Data value from one already-parsed multiplex group.
 * This is deliberately not a DICOM Part 10 file parser: the caller must supply
 * the parsed Waveform Sequence metadata and the Waveform Data value bytes.
 *
 * Supports linear SB/UB/SS/US/SL/UL/SV/UV samples. MB/AB companding is rejected.
 * Samples are de-interleaved by channel in the DICOM-specified sample-major order.
 * Physical mV conversion is performed only with explicit UCUM voltage metadata.
 */
export function decodeDicomWaveformMultiplex({
  waveformData,
  numberOfWaveformChannels,
  numberOfWaveformSamples,
  samplingFrequencyHz,
  waveformBitsAllocated,
  waveformBitsStored,
  waveformSampleInterpretation,
  channelDefinitions,
  littleEndian,
  waveformPaddingValue,
  waveformOriginality = "unknown",
}) {
  const bytes = normalizeBytes(waveformData);
  requirePositiveInteger(numberOfWaveformChannels, "numberOfWaveformChannels");
  requirePositiveInteger(numberOfWaveformSamples, "numberOfWaveformSamples");
  requireFinite(samplingFrequencyHz, "samplingFrequencyHz");
  if (samplingFrequencyHz <= 0) throw new RangeError("samplingFrequencyHz must be positive");
  if (typeof littleEndian !== "boolean") throw new TypeError("littleEndian must be explicitly supplied from the DICOM Transfer Syntax");
  if (!["ORIGINAL", "DERIVED", "unknown"].includes(waveformOriginality)) throw new RangeError("waveformOriginality must be ORIGINAL, DERIVED or unknown");
  if (!Array.isArray(channelDefinitions) || channelDefinitions.length !== numberOfWaveformChannels) {
    throw new RangeError("channelDefinitions length must equal NumberOfWaveformChannels and preserve DICOM sequence order");
  }
  if (![8, 16, 32, 64].includes(waveformBitsAllocated)) {
    throw new RangeError("waveformBitsAllocated must be one of 8, 16, 32 or 64");
  }
  if (!Number.isSafeInteger(waveformBitsStored) || waveformBitsStored < 1 || waveformBitsStored > waveformBitsAllocated) {
    throw new RangeError("waveformBitsStored must be between 1 and waveformBitsAllocated");
  }
  const interpretation = SAMPLE_INTERPRETATIONS.get(waveformSampleInterpretation);
  if (!interpretation) {
    throw new RangeError(`Unsupported linear waveform sample interpretation: ${waveformSampleInterpretation}; companded MB/AB values require a dedicated decoder`);
  }
  if (interpretation.bits !== waveformBitsAllocated) {
    throw new RangeError(`Waveform Sample Interpretation ${waveformSampleInterpretation} requires ${interpretation.bits} allocated bits`);
  }
  const hasWaveformPaddingValue = waveformPaddingValue !== undefined && waveformPaddingValue !== null;
  if (hasWaveformPaddingValue) {
    if (!Number.isSafeInteger(waveformPaddingValue)) {
      throw new TypeError("waveformPaddingValue must be a safe integer when supplied");
    }
    validateStoredRange(waveformPaddingValue, waveformBitsStored, interpretation.signed, "WaveformPaddingValue");
  }

  const totalSamples = numberOfWaveformChannels * numberOfWaveformSamples;
  if (!Number.isSafeInteger(totalSamples)) throw new RangeError("Total waveform sample count exceeds safe integer range");
  const bytesPerSample = waveformBitsAllocated / 8;
  const expectedBytes = totalSamples * bytesPerSample;
  if (!Number.isSafeInteger(expectedBytes)) throw new RangeError("Waveform byte length exceeds safe integer range");

  let hasEvenLengthPaddingByte = false;
  if (bytes.byteLength !== expectedBytes) {
    if (expectedBytes % 2 === 1 && bytes.byteLength === expectedBytes + 1 && bytes[bytes.byteLength - 1] === 0) {
      hasEvenLengthPaddingByte = true;
    } else {
      throw new RangeError(`Waveform Data byte length mismatch: expected ${expectedBytes}${expectedBytes % 2 === 1 ? " or " + (expectedBytes + 1) + " with one trailing zero value-padding byte" : ""}, received ${bytes.byteLength}`);
    }
  }

  const sourceSha256 = createHash("sha256").update(bytes).digest("hex");
  const view = new DataView(bytes.buffer, bytes.byteOffset, expectedBytes);
  const rawChannels = Array.from({ length: numberOfWaveformChannels }, () => []);
  for (let sampleIndex = 0; sampleIndex < numberOfWaveformSamples; sampleIndex += 1) {
    for (let channelIndex = 0; channelIndex < numberOfWaveformChannels; channelIndex += 1) {
      const flatIndex = sampleIndex * numberOfWaveformChannels + channelIndex;
      const byteOffset = flatIndex * bytesPerSample;
      const value = decodeInteger(view, byteOffset, waveformSampleInterpretation, littleEndian);
      validateStoredRange(value, waveformBitsStored, interpretation.signed, flatIndex);
      rawChannels[channelIndex].push(value);
    }
  }

  const channels = channelDefinitions.map((definition, channelIndex) => {
    if (definition === null || typeof definition !== "object" || Array.isArray(definition)) {
      throw new TypeError(`channelDefinitions[${channelIndex}] must be an object`);
    }
    const rawSamples = Object.freeze(rawChannels[channelIndex]);
    const paddingMask = !hasWaveformPaddingValue
      ? null
      : Object.freeze(rawSamples.map((value) => value === waveformPaddingValue));
    const physicalCalibration = channelPhysicalCalibration(definition, rawSamples, paddingMask);
    const startOffset = getChannelStartOffsetSeconds(definition, samplingFrequencyHz);
    return Object.freeze({
      channel_index: channelIndex,
      raw_samples: rawSamples,
      raw_sample_representation: waveformSampleInterpretation,
      raw_unit: "encoded_sample_value",
      sampling_frequency_hz: samplingFrequencyHz,
      channel_start_offset_seconds: startOffset.seconds,
      channel_start_offset_source: startOffset.source,
      channel_time_skew_seconds: startOffset.channel_time_skew_seconds,
      channel_sample_skew_seconds: startOffset.channel_sample_skew_seconds,
      channel_skew_consistency_status: startOffset.consistency_status,
      declared_channel_time_skew_seconds: definition.channelTimeSkew ?? null,
      declared_channel_sample_skew: definition.channelSampleSkew ?? null,
      channel_offset_seconds: definition.channelOffset ?? null,
      channel_status: definition.channelStatus ?? null,
      padding_mask: paddingMask,
      physical_calibration: physicalCalibration,
      metadata: Object.freeze(cloneOptionalMetadata(definition)),
    });
  });

  return Object.freeze({
    decoder: "cardiosignal-dicom-waveform-value/0.1.1",
    scope: "waveform_data_value_only_not_dicom_part10_file_parser",
    waveform_originality: waveformOriginality,
    number_of_channels: numberOfWaveformChannels,
    number_of_samples: numberOfWaveformSamples,
    sampling_frequency_hz: samplingFrequencyHz,
    duration_seconds: numberOfWaveformSamples / samplingFrequencyHz,
    waveform_bits_allocated: waveformBitsAllocated,
    waveform_bits_stored: waveformBitsStored,
    waveform_sample_interpretation: waveformSampleInterpretation,
    little_endian: littleEndian,
    waveform_padding_value: waveformPaddingValue ?? null,
    raw_waveform_data_sha256: sourceSha256,
    raw_waveform_data_byte_length: bytes.byteLength,
    decoded_waveform_data_byte_length: expectedBytes,
    even_length_padding_byte_present: hasEvenLengthPaddingByte,
    interleaving: "sample_major_channel_minor",
    channels: Object.freeze(channels),
    channel_status_policy: "status_is_preserved_not_silently_corrected",
    time_alignment_policy: "skew_and_offset_are_preserved_no_resampling_or_alignment_applied",
    physical_conversion_policy: "per_channel_only_when_complete_supported_ucum_voltage_metadata_is_present",
  });
}