import { deflateRawSync } from "node:zlib";

const TEXT_VR = new Set(["AE", "AS", "CS", "DA", "DS", "DT", "IS", "LO", "LT", "PN", "SH", "ST", "TM", "UC", "UI", "UR", "UT"]);
const NULL_PAD_VR = new Set(["OB", "OD", "OF", "OL", "OV", "OW", "UN", "UI"]);
const LONG_VR = new Set(["OB", "OD", "OF", "OL", "OV", "OW", "SQ", "UC", "UR", "UT", "UN"]);
const SAMPLE_WIDTHS = Object.freeze({ SB: 8, UB: 8, SS: 16, US: 16, SL: 32, UL: 32, SV: 64, UV: 64 });

function tagBytes(tag) {
  const group = Number.parseInt(tag.slice(0, 4), 16);
  const element = Number.parseInt(tag.slice(4, 8), 16);
  const out = Buffer.alloc(4);
  out.writeUInt16LE(group, 0);
  out.writeUInt16LE(element, 2);
  return out;
}

function padValue(vr, value) {
  const buffer = Buffer.from(value);
  if (buffer.length % 2 === 0) return buffer;
  const padByte = NULL_PAD_VR.has(vr) || !TEXT_VR.has(vr) ? 0 : 0x20;
  return Buffer.concat([buffer, Buffer.from([padByte])]);
}

function element(tag, vr, value, explicitVr) {
  const bytes = padValue(vr, value);
  const head = tagBytes(tag);
  if (!explicitVr) {
    const length = Buffer.alloc(4);
    length.writeUInt32LE(bytes.length, 0);
    return Buffer.concat([head, length, bytes]);
  }
  const vrBytes = Buffer.from(vr, "ascii");
  if (LONG_VR.has(vr)) {
    const reserved = Buffer.from([0, 0]);
    const length = Buffer.alloc(4);
    length.writeUInt32LE(bytes.length, 0);
    return Buffer.concat([head, vrBytes, reserved, length, bytes]);
  }
  const length = Buffer.alloc(2);
  length.writeUInt16LE(bytes.length, 0);
  return Buffer.concat([head, vrBytes, length, bytes]);
}

function elementTagNumber(encodedElement) {
  const group = encodedElement.readUInt16LE(0);
  const element = encodedElement.readUInt16LE(2);
  return group * 0x10000 + element;
}

function sortDataSetElements(elements) {
  return [...elements].sort((left, right) => elementTagNumber(left) - elementTagNumber(right));
}

function codeSequenceItem(explicitVr, code = {}) {
  const values = [
    ...(code.codeValue === undefined ? [] : [element("00080100", "SH", text(code.codeValue), explicitVr)]),
    ...(code.codingSchemeDesignator === undefined ? [] : [element("00080102", "SH", text(code.codingSchemeDesignator), explicitVr)]),
    ...(code.codingSchemeVersion === undefined ? [] : [element("00080103", "SH", text(code.codingSchemeVersion), explicitVr)]),
    ...(code.codeMeaning === undefined ? [] : [element("00080104", "LO", text(code.codeMeaning), explicitVr)]),
    ...(code.mappingResource === undefined ? [] : [element("00080105", "CS", text(code.mappingResource), explicitVr)]),
    ...(code.contextGroupVersion === undefined ? [] : [element("00080106", "DT", text(code.contextGroupVersion), explicitVr)]),
    ...(code.contextGroupLocalVersion === undefined ? [] : [element("00080107", "DT", text(code.contextGroupLocalVersion), explicitVr)]),
    ...(code.contextGroupExtensionFlag === undefined ? [] : [element("0008010B", "CS", text(code.contextGroupExtensionFlag), explicitVr)]),
    ...(code.contextGroupExtensionCreatorUID === undefined ? [] : [element("0008010D", "UI", text(code.contextGroupExtensionCreatorUID), explicitVr)]),
    ...(code.contextIdentifier === undefined ? [] : [element("0008010F", "CS", text(code.contextIdentifier), explicitVr)]),
    ...(code.contextUID === undefined ? [] : [element("00080117", "UI", text(code.contextUID), explicitVr)]),
    ...(code.mappingResourceUID === undefined ? [] : [element("00080118", "UI", text(code.mappingResourceUID), explicitVr)]),
    ...(code.longCodeValue === undefined ? [] : [element("00080119", "UC", text(code.longCodeValue), explicitVr)]),
    ...(code.urnCodeValue === undefined ? [] : [element("00080120", "UR", text(code.urnCodeValue), explicitVr)]),
    ...(code.mappingResourceName === undefined ? [] : [element("00080122", "LO", text(code.mappingResourceName), explicitVr)]),
    ...(Array.isArray(code.equivalentCodes) && code.equivalentCodes.length
      ? [sequence("00080121", code.equivalentCodes.map((item) => codeSequenceItem(explicitVr, item)), explicitVr)]
      : [])
  ];
  return Buffer.concat(sortDataSetElements(values));
}

function codeItem(explicitVr, codeValue, codingSchemeDesignator, codeMeaning, codingSchemeVersion = undefined) {
  return codeSequenceItem(explicitVr, {
    codeValue,
    codingSchemeDesignator,
    codeMeaning,
    ...(codingSchemeVersion === undefined ? {} : { codingSchemeVersion })
  });
}

function twelveLeadAcquisitionContext(explicitVr) {
  const conceptName = sequence("0040A043", [
    codeItem(explicitVr, "10:11264", "MDC", "Lead System"),
  ], explicitVr);
  const conceptValue = sequence("0040A168", [
    codeItem(explicitVr, "10:11265", "MDC", "Standard 12-lead positions, electrodes placed individually"),
  ], explicitVr);
  const itemData = Buffer.concat([
    element("0040A040", "CS", text("CODE"), explicitVr),
    conceptName,
    conceptValue,
  ]);
  return sequence("00400555", [itemData], explicitVr);
}

const ECG_WAVEFORM_SOP_CLASS_UIDS = Object.freeze({
  "12_LEAD": "1.2.840.10008.5.1.4.1.1.9.1.1",
  "GENERAL": "1.2.840.10008.5.1.4.1.1.9.1.2",
  "AMBULATORY": "1.2.840.10008.5.1.4.1.1.9.1.3",
  "GENERAL_32_BIT": "1.2.840.10008.5.1.4.1.1.9.1.4",
});

function u16(value) { const b = Buffer.alloc(2); b.writeUInt16LE(value, 0); return b; }
function u32(value) { const b = Buffer.alloc(4); b.writeUInt32LE(value, 0); return b; }
function text(value) { return Buffer.from(String(value), "ascii"); }

function encodeSamples(values, interpretation) {
  const bits = SAMPLE_WIDTHS[interpretation];
  if (!bits) throw new RangeError("Unsupported fixture sample interpretation " + interpretation);
  const width = bits / 8;
  const output = Buffer.alloc(values.length * width);
  values.forEach((raw, index) => {
    const offset = index * width;
    const value = bits === 64 ? BigInt(raw) : Number(raw);
    switch (interpretation) {
      case "SB": output.writeInt8(value, offset); break;
      case "UB": output.writeUInt8(value, offset); break;
      case "SS": output.writeInt16LE(value, offset); break;
      case "US": output.writeUInt16LE(value, offset); break;
      case "SL": output.writeInt32LE(value, offset); break;
      case "UL": output.writeUInt32LE(value, offset); break;
      case "SV": output.writeBigInt64LE(value, offset); break;
      case "UV": output.writeBigUInt64LE(value, offset); break;
      default: throw new RangeError("Unsupported fixture sample interpretation " + interpretation);
    }
  });
  return output;
}

function item(data, undefinedLength = false) {
  const header = Buffer.concat([tagBytes("FFFEE000"), u32(undefinedLength ? 0xffffffff : data.length)]);
  return undefinedLength
    ? Buffer.concat([header, data, tagBytes("FFFEE00D"), u32(0)])
    : Buffer.concat([header, data]);
}

function sequence(tag, items, explicitVr, undefinedLength = false) {
  const body = Buffer.concat(items.map((entry) => item(entry, undefinedLength)));
  if (undefinedLength) {
    return Buffer.concat([
      tagBytes(tag),
      ...(explicitVr ? [Buffer.from("SQ", "ascii"), Buffer.from([0, 0])] : []),
      u32(0xffffffff),
      body,
      tagBytes("FFFEE0DD"),
      u32(0),
    ]);
  }
  return element(tag, "SQ", body, explicitVr);
}

function codedUnits(explicitVr, options = {}) {
  const code = Buffer.concat([
    element("00080100", "SH", text(options.sensitivityUnitCodeValue ?? "mV"), explicitVr),
    element("00080102", "SH", text(options.sensitivityUnitCodingScheme ?? "UCUM"), explicitVr),
    ...(options.sensitivityUnitCodingSchemeVersion === undefined ? [] : [element("00080103", "SH", text(options.sensitivityUnitCodingSchemeVersion), explicitVr)]),
    element("00080104", "LO", text(options.sensitivityUnitCodeMeaning ?? (options.sensitivityUnitCodeValue === "uV" ? "microvolt" : "millivolt"), explicitVr), explicitVr),
  ]);
  return sequence("003A0211", [code], explicitVr);
}

function channelSource(explicitVr, options, channelIndex) {
  const codeValue = options.channelSourceCodeValues?.[channelIndex]
    ?? options.channelSourceCodeValue
    ?? (channelIndex === 0 ? "2:2" : "2:1");
  const codeMeaning = options.channelSourceCodeMeanings?.[channelIndex]
    ?? options.channelSourceCodeMeaning
    ?? (channelIndex === 0 ? "Lead II" : "Lead I");
  const codingScheme = options.channelSourceCodingSchemes?.[channelIndex]
    ?? options.channelSourceCodingScheme
    ?? "MDC";
  const codingSchemeVersion = options.channelSourceCodingSchemeVersions?.[channelIndex]
    ?? options.channelSourceCodingSchemeVersion;
  const sourceCode = Buffer.concat([
    element("00080100", "SH", text(codeValue), explicitVr),
    element("00080102", "SH", text(codingScheme), explicitVr),
    ...(codingSchemeVersion === undefined ? [] : [element("00080103", "SH", text(codingSchemeVersion), explicitVr)]),
    element("00080104", "LO", text(codeMeaning), explicitVr),
  ]);
  return sequence("003A0208", [sourceCode], explicitVr, options.undefinedNestedSequence === true);
}

function channelDefinition(explicitVr, options, channelIndex) {
  const bitsAllocated = options.bitsAllocated ?? SAMPLE_WIDTHS[options.interpretation ?? "SS"];
  const channelLabelBytes = options.channelLabelBytes?.[channelIndex];
  const channelLabel = options.channelLabels?.[channelIndex] ?? (channelIndex === 0 ? "II" : "CH" + (channelIndex + 1));
  const channelLabelValue = channelLabelBytes
    ? Buffer.from(channelLabelBytes)
    : Buffer.from(channelLabel, options.specificCharacterSet === "ISO_IR 192" ? "utf8" : "ascii");

  // Channel Definition Sequence items must be serialized in ascending tag order.
  const values = [
    element("003A0202", "IS", text(String(channelIndex + 1)), explicitVr),
    element("003A0203", "SH", channelLabelValue, explicitVr),
    ...(options.channelStatus ? [element("003A0205", "CS", text(options.channelStatus), explicitVr)] : []),
    ...(options.includeChannelSourceSequence ? [channelSource(explicitVr, options, channelIndex)] : []),
    ...(options.channelDerivationDescription ? [element("003A020C", "LO", text(options.channelDerivationDescription), explicitVr)] : []),
    element("003A0210", "DS", text(String(options.sensitivity ?? "0.5")), explicitVr),
    ...(!options.omitChannelSensitivityUnits ? [codedUnits(explicitVr, options)] : []),
    ...(!options.omitChannelSensitivityCorrectionFactor ? [element("003A0212", "DS", text(String(options.sensitivityCorrectionFactor ?? 1)), explicitVr)] : []),
    ...(!options.omitChannelBaseline ? [element("003A0213", "DS", text(String(options.channelBaseline ?? 0)), explicitVr)] : []),
    ...(options.channelTimeSkew !== undefined ? [element("003A0214", "DS", text(String(options.channelTimeSkew)), explicitVr)] : []),
    ...(options.channelSampleSkew !== undefined ? [element("003A0215", "DS", text(String(options.channelSampleSkew)), explicitVr)] : []),
    ...(!options.omitChannelBitsStored ? [element("003A021A", "US", u16(options.bitsStoredByChannel?.[channelIndex] ?? options.bitsStored ?? bitsAllocated), explicitVr)] : []),
  ];
  return Buffer.concat(values);
}

function defaultSamples(interpretation, channelCount, sampleCount) {
  const base = {
    SB: [-1, 0, 127], UB: [1, 0, 3],
    SS: [1, -2, 3], US: [1, 2, 3],
    SL: [1, -2, 3], UL: [1, 2, 3],
    SV: [1, -2, 3], UV: [1, 2, 3],
  }[interpretation];
  const values = [];
  for (let sample = 0; sample < sampleCount; sample += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const seed = base[sample % base.length];
      values.push(channel === 0 ? seed : (channel + 1) * 10);
    }
  }
  return values;
}

function waveformAnnotation(explicitVr, annotation) {
  const channelPairs = annotation.referencedWaveformChannels ?? annotation.channels ?? [[1, 1]];
  const flatPairs = channelPairs.flat();
  if (flatPairs.some((value) => !Number.isInteger(value) || value < 0 || value > 0xffff)) throw new RangeError("Referenced Waveform Channels fixture values must be unsigned 16-bit integers");
  const channelBytes = Buffer.concat(flatPairs.map((value) => u16(value)));
  const values = [
    ...(annotation.conceptNameCode ? [sequence("0040A043", [codeSequenceItem(explicitVr, annotation.conceptNameCode)], explicitVr)] : []),
    element("0040A0B0", "US", channelBytes, explicitVr),
    ...(annotation.temporalRangeType ? [element("0040A130", "CS", text(annotation.temporalRangeType), explicitVr)] : []),
    ...(annotation.samplePositions ? [element("0040A132", "UL", Buffer.concat(annotation.samplePositions.map((value) => u32(value))), explicitVr)] : []),
    ...(annotation.timeOffsetsSeconds ? [element("0040A138", "DS", text(annotation.timeOffsetsSeconds.map(String).join(String.fromCharCode(92))), explicitVr)] : []),
    ...(annotation.referencedDateTimes ? [element("0040A13A", "DT", text(annotation.referencedDateTimes.join(String.fromCharCode(92))), explicitVr)] : []),
    ...(annotation.conceptCode ? [sequence("0040A168", [codeSequenceItem(explicitVr, annotation.conceptCode)], explicitVr)] : []),
    ...(Array.isArray(annotation.modifierCodes) && annotation.modifierCodes.length
      ? [sequence("0040A195", annotation.modifierCodes.map((item) => codeSequenceItem(explicitVr, item)), explicitVr)]
      : []),
    ...(annotation.measurementUnitCode ? [sequence("004008EA", [codeSequenceItem(explicitVr, annotation.measurementUnitCode)], explicitVr)] : []),
    ...(annotation.annotationGroupNumber !== undefined ? [element("0040A180", "US", u16(annotation.annotationGroupNumber), explicitVr)] : []),
    ...(annotation.text !== undefined ? [element("00700006", "UT", text(annotation.text), explicitVr)] : []),
  ];
  return Buffer.concat(sortDataSetElements(values));
}

function waveformGroup(explicitVr, options = {}) {
  const interpretation = options.interpretation ?? "SS";
  const bitsAllocated = options.bitsAllocated ?? SAMPLE_WIDTHS[interpretation];
  const sampleCount = options.sampleCount ?? 3;
  const channelCount = options.channelCount ?? 1;
  if (SAMPLE_WIDTHS[interpretation] !== bitsAllocated) throw new RangeError("Fixture interpretation must match allocated bits");
  const sampleValues = options.waveformSamples ?? defaultSamples(interpretation, channelCount, sampleCount);
  if (sampleValues.length !== channelCount * sampleCount) throw new RangeError("waveformSamples must contain samples × channels interleaved values");
  const samples = options.waveformBytes ? Buffer.from(options.waveformBytes) : encodeSamples(sampleValues, interpretation);
  const definitions = Array.from({ length: channelCount }, (_, index) => channelDefinition(explicitVr, options, index));

  // Waveform Sequence item Data Elements must be serialized in ascending tag order.
  const paddingElement = options.waveformPaddingValue === undefined
    ? null
    : element(
      "5400100A",
      options.waveformPaddingVr ?? (bitsAllocated === 8 ? "OB" : "OW"),
      encodeSamples([options.waveformPaddingValue], interpretation),
      explicitVr
    );

  const group = [
    ...(options.multiplexGroupTimeOffsetMs !== undefined ? [element("00181068", "DS", text(String(options.multiplexGroupTimeOffsetMs)), explicitVr)] : []),
    ...(options.triggerTimeOffsetMs !== undefined ? [element("00181069", "DS", text(String(options.triggerTimeOffsetMs)), explicitVr)] : []),
    ...(options.triggerSamplePosition !== undefined ? [element("0018106E", "UL", u32(options.triggerSamplePosition), explicitVr)] : []),
    ...(!options.omitWaveformOriginality ? [element("003A0004", "CS", text(options.waveformOriginality ?? "ORIGINAL"), explicitVr)] : []),
    element("003A0005", "US", u16(channelCount), explicitVr),
    element("003A0010", "UL", u32(sampleCount), explicitVr),
    element("003A001A", "DS", text(String(options.samplingFrequencyValue ?? options.samplingFrequencyHz ?? 500)), explicitVr),
    ...(options.multiplexGroupLabel ? [element("003A0020", "SH", text(options.multiplexGroupLabel), explicitVr)] : []),
    sequence("003A0200", definitions, explicitVr, options.undefinedSequences === true),
    ...(options.misplaceWaveformBitsStoredAtGroupLevel ? [element("003A021A", "US", u16(options.bitsStored ?? bitsAllocated), explicitVr)] : []),
    ...(options.multiplexGroupUID ? [element("003A0310", "UI", text(options.multiplexGroupUID), explicitVr)] : []),
    ...(options.powerlineFrequency !== undefined ? [element("003A0311", "DS", text(String(options.powerlineFrequency)), explicitVr)] : []),
    element("54001004", "US", u16(bitsAllocated), explicitVr),
    element("54001006", "CS", text(interpretation), explicitVr),
    ...(paddingElement ? [paddingElement] : []),
    element("54001010", bitsAllocated === 8 ? "OB" : "OW", samples, explicitVr),
  ];
  return Buffer.concat(group);
}

function fileMeta(transferSyntaxUID, sopClassUID, sopInstanceUID, options = {}) {
  const explicit = true;
  const values = [
    ...(!options.omitFileMetaVersion ? [element("00020001", "OB", Buffer.from([0, 1]), explicit)] : []),
    element("00020002", "UI", text(sopClassUID), explicit),
    element("00020003", "UI", text(sopInstanceUID), explicit),
    element("00020010", "UI", text(transferSyntaxUID), explicit),
    ...(!options.omitImplementationClassUID ? [element("00020012", "UI", text("2.25.987654321098765432109876543210987654"), explicit)] : []),
  ];
  const withoutLength = Buffer.concat(values);
  const groupLength = withoutLength.length + (options.fileMetaGroupLengthDelta ?? 0);
  return Buffer.concat([
    ...(!options.omitFileMetaGroupLength ? [element("00020000", "UL", u32(groupLength), explicit)] : []),
    withoutLength,
  ]);
}

export function buildDicomWaveformFixture(options = {}) {
  const transferSyntaxUID = options.transferSyntaxUID ?? "1.2.840.10008.1.2.1";
  const explicitVr = transferSyntaxUID !== "1.2.840.10008.1.2";
  const sopClassUID = options.sopClassUID ?? "1.2.840.10008.5.1.4.1.1.9.1.1";
  const sopInstanceUID = options.sopInstanceUID ?? "2.25.123456789012345678901234567890123456";
  const groups = Array.isArray(options.waveformGroups)
    ? options.waveformGroups.map(groupOptions => waveformGroup(explicitVr, { ...options, ...groupOptions }))
    : Array.from({ length: options.groupCount ?? 1 }, () => waveformGroup(explicitVr, options));
  const waveformSequence = sequence("54000100", groups, explicitVr, options.undefinedSequences === true);

  // Data Set Data Elements are serialized in ascending tag order.
  const datasetElements = [
    ...(options.specificCharacterSet ? [element("00080005", "CS", text(options.specificCharacterSet), explicitVr)] : []),
    element("00080016", "UI", text(sopClassUID), explicitVr),
    element("00080018", "UI", text(sopInstanceUID), explicitVr),
  ];

  const is32BitEcg = sopClassUID === ECG_WAVEFORM_SOP_CLASS_UIDS.GENERAL_32_BIT;
  const device = options.completeIod
    ? {
        acquisitionDateTime: "20261227001500",
        modality: "ECG",
        manufacturer: is32BitEcg ? "SYNTHETIC ECG DEVICE" : "",
        manufacturerModelName: is32BitEcg ? "Synthetic ECG Generator" : undefined,
        deviceSerialNumber: is32BitEcg ? "SYNTHETIC-DEVICE-001" : undefined,
        softwareVersions: is32BitEcg ? ["fixture-1.0"] : undefined,
        ...options.deviceProvenance,
      }
    : options.deviceProvenance ?? {};
  const deviceElements = [
    ["00080022", "DA", "acquisitionDate"], ["0008002A", "DT", "acquisitionDateTime"],
    ["00080032", "TM", "acquisitionTime"], ["00080060", "CS", "modality"],
    ["00080070", "LO", "manufacturer"], ["00081010", "SH", "stationName"],
    ["00081090", "LO", "manufacturerModelName"], ["00181000", "LO", "deviceSerialNumber"],
    ["00181002", "UI", "deviceUID"], ["00181003", "LO", "deviceID"],
    ["00181020", "LO", "softwareVersions"], ["00181030", "LO", "protocolName"],
  ];
  for (const [tag, vr, key] of deviceElements) {
    const value = device[key];
    if (value !== undefined) datasetElements.push(element(tag, vr, text(Array.isArray(value) ? value.join("\\") : value), explicitVr));
  }

  if (options.completeIod) {
    const type2 = [
      ["00080020", "DA"], ["00080030", "TM"], ["00080050", "SH"], ["00080090", "PN"],
      ["00100010", "PN"], ["00100020", "LO"], ["00100030", "DA"], ["00100040", "CS"],
      ["00200010", "SH"], ["00200011", "IS"],
    ];
    for (const [tag, vr] of type2) datasetElements.push(element(tag, vr, Buffer.alloc(0), explicitVr));
    datasetElements.push(
      element("00080023", "DA", text("20261227"), explicitVr),
      element("00080033", "TM", text("001500"), explicitVr),
      element("0020000D", "UI", text("2.25.123456789012345678901234567890123457"), explicitVr),
      element("0020000E", "UI", text("2.25.123456789012345678901234567890123458"), explicitVr),
      element("00200013", "IS", text("1"), explicitVr),
    );
    if (sopClassUID === ECG_WAVEFORM_SOP_CLASS_UIDS.GENERAL_32_BIT) {
      if (!device.manufacturerModelName || !device.deviceSerialNumber || !device.softwareVersions) {
        throw new TypeError("The General 32-bit ECG fixture requires non-empty Enhanced General Equipment attributes.");
      }
      // These Enhanced General Equipment Type 1 attributes were emitted in
      // datasetElements above from the device profile; avoid duplicate tags.
    }
    if (sopClassUID === ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"]) {
      datasetElements.push(twelveLeadAcquisitionContext(explicitVr));
    } else if (sopClassUID !== ECG_WAVEFORM_SOP_CLASS_UIDS.AMBULATORY) {
      datasetElements.push(sequence("00400555", [], explicitVr));
    }
  }

  if (options.acquisitionTimeSynchronized !== undefined) {
    datasetElements.push(element("00181800", "CS", text(options.acquisitionTimeSynchronized), explicitVr));
  }
  datasetElements.push(waveformSequence);
  if (Array.isArray(options.waveformAnnotations) && options.waveformAnnotations.length > 0) {
    datasetElements.push(sequence("0040B020", options.waveformAnnotations.map((annotation) => waveformAnnotation(explicitVr, annotation)), explicitVr, options.undefinedSequences === true));
  }
  if (options.duplicateSopClass) datasetElements.push(element("00080016", "UI", text(sopClassUID), explicitVr));

  const dataset = Buffer.concat(sortDataSetElements(datasetElements));
  const encodedDataset = transferSyntaxUID === "1.2.840.10008.1.2.1.99" ? deflateRawSync(dataset) : dataset;
  return Buffer.concat([Buffer.alloc(128), Buffer.from("DICM"), fileMeta(transferSyntaxUID, sopClassUID, sopInstanceUID, options), encodedDataset]);
}

export const FIXTURE_EXPECTED = Object.freeze({
  sopClassUID: "1.2.840.10008.5.1.4.1.1.9.1.1",
  sopInstanceUID: "2.25.123456789012345678901234567890123456",
  signed16Samples: Object.freeze([1, -2, 3]),
  unsigned8Samples: Object.freeze([1, 0, 3]),
});

export function buildCompleteDicomEcgIodFixture(options = {}) {
  const sopClassUID = options.sopClassUID ?? ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"];
  const is32Bit = sopClassUID === ECG_WAVEFORM_SOP_CLASS_UIDS.GENERAL_32_BIT;
  const isAmbulatory = sopClassUID === ECG_WAVEFORM_SOP_CLASS_UIDS.AMBULATORY;
  const defaults = {
    completeIod: true,
    sopClassUID,
    transferSyntaxUID: "1.2.840.10008.1.2.1",
    interpretation: is32Bit ? "SL" : isAmbulatory ? "SS" : "SS",
    bitsAllocated: is32Bit ? 32 : 16,
    bitsStored: is32Bit ? 32 : 16,
    samplingFrequencyHz: isAmbulatory ? 250 : 500,
    sampleCount: 3,
    channelCount: sopClassUID === ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"] ? 12 : 1,
    channelLabels: sopClassUID === ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"]
      ? ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"]
      : undefined,
    channelSourceCodeValues: sopClassUID === ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"]
      ? ["2:1", "2:2", "2:61", "2:62", "2:63", "2:64", "2:3", "2:4", "2:5", "2:6", "2:7", "2:8"]
      : undefined,
    channelSourceCodeMeanings: sopClassUID === ECG_WAVEFORM_SOP_CLASS_UIDS["12_LEAD"]
      ? [
          "Lead I",
          "Lead II",
          "Lead III",
          "aVR, augmented voltage, right",
          "aVL, augmented voltage, left",
          "aVF, augmented voltage, foot",
          "Lead V1",
          "Lead V2",
          "Lead V3",
          "Lead V4",
          "Lead V5",
          "Lead V6",
        ]
      : undefined,
    includeChannelSourceSequence: true,
    channelSourceCodeValue: "2:2",
    channelSourceCodeMeaning: "Lead II",
    channelSourceCodingScheme: "MDC",
    channelTimeSkew: 0,
    deviceProvenance: {},
  };
  if (![...Object.values(ECG_WAVEFORM_SOP_CLASS_UIDS)].includes(sopClassUID)) {
    throw new RangeError("Unsupported ECG Waveform SOP Class UID for complete-IOD fixture.");
  }
  return buildDicomWaveformFixture({ ...defaults, ...options, completeIod: true, sopClassUID });
}

export { ECG_WAVEFORM_SOP_CLASS_UIDS };
