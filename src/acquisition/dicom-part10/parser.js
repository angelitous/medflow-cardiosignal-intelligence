import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";

export const DICOM_TRANSFER_SYNTAX = Object.freeze({
  IMPLICIT_VR_LITTLE_ENDIAN: "1.2.840.10008.1.2",
  EXPLICIT_VR_LITTLE_ENDIAN: "1.2.840.10008.1.2.1",
  DEFLATED_EXPLICIT_VR_LITTLE_ENDIAN: "1.2.840.10008.1.2.1.99",
});

const LONG_LENGTH_VR = new Set(["OB", "OD", "OF", "OL", "OV", "OW", "SQ", "UC", "UR", "UT", "UN"]);
const VALID_VR = new Set(["AE", "AS", "AT", "CS", "DA", "DS", "DT", "FD", "FL", "IS", "LO", "LT", "OB", "OD", "OF", "OL", "OV", "OW", "PN", "SH", "SL", "SQ", "SS", "ST", "SV", "TM", "UC", "UI", "UL", "UN", "UR", "US", "UT", "UV"]);
const SUPPORTED_ECG_SOP_CLASSES = new Map([
  ["1.2.840.10008.5.1.4.1.1.9.1.1", "12-lead ECG Waveform Storage"],
  ["1.2.840.10008.5.1.4.1.1.9.1.2", "General ECG Waveform Storage"],
  ["1.2.840.10008.5.1.4.1.1.9.1.3", "Ambulatory ECG Waveform Storage"],
  ["1.2.840.10008.5.1.4.1.1.9.1.4", "General 32-bit ECG Waveform Storage"],
]);
const TEXT_VR = new Set(["AE", "AS", "CS", "DA", "DS", "DT", "IS", "LO", "LT", "PN", "SH", "ST", "TM", "UC", "UI", "UR", "UT"]);
const IMPLICIT_VR = new Map([
  ["00080005", "CS"], ["00080016", "UI"], ["00080018", "UI"],
  ["00080022", "DA"], ["0008002A", "DT"], ["00080032", "TM"], ["00080060", "CS"],
  ["00080070", "LO"], ["00081010", "SH"], ["00081090", "LO"],
  ["00080100", "SH"], ["00080102", "SH"], ["00080103", "SH"], ["00080104", "LO"],
  ["00080105", "CS"], ["00080106", "DT"], ["00080107", "DT"], ["0008010B", "CS"],
  ["0008010D", "UI"], ["0008010F", "CS"], ["00080117", "UI"], ["00080118", "UI"],
  ["00080119", "UC"], ["00080120", "UR"], ["00080121", "SQ"], ["00080122", "LO"],
  ["0040A043", "SQ"], ["0040A0B0", "US"], ["0040A130", "CS"], ["0040A132", "UL"],
  ["0040A138", "DS"], ["0040A13A", "DT"], ["0040A168", "SQ"], ["0040A180", "US"],
  ["0040A195", "SQ"], ["0040A30A", "DS"], ["004008EA", "SQ"], ["00700006", "UT"],
  ["0040B020", "SQ"],
  ["003A0004", "CS"], ["003A0005", "US"], ["003A0010", "UL"], ["003A001A", "DS"],
  ["003A0020", "SH"], ["003A0200", "SQ"], ["003A0202", "IS"], ["003A0203", "SH"],
  ["003A0205", "CS"], ["003A0208", "SQ"], ["003A0209", "SQ"], ["003A020A", "SQ"],
  ["003A020C", "LO"], ["003A0210", "DS"], ["003A0211", "SQ"], ["003A0212", "DS"],
  ["003A0213", "DS"], ["003A0214", "DS"], ["003A0215", "DS"], ["003A0218", "DS"],
  ["003A021A", "US"], ["003A0220", "DS"], ["003A0221", "DS"], ["003A0222", "DS"], ["003A0223", "DS"],
  ["00181000", "LO"], ["00181002", "UI"], ["00181003", "LO"],
  ["00181020", "LO"], ["00181030", "LO"],
  ["00181068", "DS"], ["00181069", "DS"], ["0018106E", "UL"], ["00181800", "CS"],
  ["003A0310", "UI"], ["003A0311", "DS"], ["003A0312", "SQ"], ["003A0317", "CS"],
  ["003A0318", "SQ"], ["003A0319", "SQ"], ["003A0321", "SQ"], ["003A0323", "SQ"],
  ["003A0325", "SQ"], ["003A0326", "SQ"], ["003A0328", "SQ"], ["003A032A", "SQ"],
  ["003A032C", "SQ"], ["003A032D", "SQ"],
  ["54000100", "SQ"], ["54001004", "US"], ["54001006", "CS"], ["5400100A", "UN"],
  // Waveform Padding Value has the VR selected by Waveform Sample Interpretation.
  // Waveform Data is OB for 8-bit samples and OW for all wider sample encodings.
  ["54001010", "UN"],
]);

const KEYWORDS = new Map([
  ["00080022", "acquisitionDate"], ["0008002A", "acquisitionDateTime"], ["00080032", "acquisitionTime"],
  ["00080060", "modality"], ["00080070", "manufacturer"], ["00081010", "stationName"], ["00081090", "manufacturerModelName"],
  ["00181000", "deviceSerialNumber"], ["00181002", "deviceUID"], ["00181003", "deviceID"],
  ["00181020", "softwareVersions"], ["00181030", "protocolName"],
  ["003A0004", "waveformOriginality"], ["003A0005", "numberOfWaveformChannels"],
  ["003A0010", "numberOfWaveformSamples"], ["003A001A", "samplingFrequencyHz"],
  ["003A0020", "multiplexGroupLabel"], ["003A0200", "channelDefinitions"],
  ["003A0202", "channelNumber"], ["003A0203", "channelLabel"], ["003A0205", "channelStatus"],
  ["003A020C", "channelDerivationDescription"], ["003A0208", "channelSourceSequence"],
  ["003A0209", "channelSourceModifiersSequence"], ["003A020A", "sourceWaveformSequence"],
  ["003A0210", "channelSensitivity"], ["003A0211", "channelSensitivityUnitsSequence"],
  ["003A0212", "channelSensitivityCorrectionFactor"], ["003A0213", "channelBaseline"],
  ["003A0214", "channelTimeSkew"], ["003A0215", "channelSampleSkew"],
  ["003A0218", "channelOffset"], ["003A021A", "waveformBitsStored"],
  ["003A0220", "filterLowFrequency"], ["003A0221", "filterHighFrequency"],
  ["003A0222", "notchFilterFrequency"], ["003A0223", "notchFilterBandwidth"],
  ["003A0310", "multiplexGroupUID"], ["003A0311", "powerlineFrequency"],
  ["003A0312", "channelImpedanceSequence"], ["003A0317", "waveformAmplifierType"],
  ["003A0318", "filterLowFrequencyCharacteristicsSequence"], ["003A0319", "filterHighFrequencyCharacteristicsSequence"],
  ["003A0321", "notchFilterCharacteristicsSequence"], ["003A0323", "analogFilterCharacteristicsSequence"],
  ["003A0325", "analogFilterTypeCodeSequence"], ["003A0326", "digitalFilterCharacteristicsSequence"],
  ["003A0328", "digitalFilterTypeCodeSequence"], ["003A032A", "filterLookupTableSequence"],
  ["003A032C", "frequencyEncodingCodeSequence"], ["003A032D", "magnitudeEncodingCodeSequence"],
  ["00181068", "multiplexGroupTimeOffsetMilliseconds"], ["00181069", "triggerTimeOffsetMilliseconds"],
  ["0018106E", "triggerSamplePosition"], ["00181800", "acquisitionTimeSynchronized"],
  ["54000110", "channelMinimumValue"], ["54000112", "channelMaximumValue"],
  ["54001004", "waveformBitsAllocated"], ["54001006", "waveformSampleInterpretation"],
  ["5400100A", "waveformPaddingValue"], ["54001010", "waveformData"], ["00080100", "codeValue"],
  ["00080102", "codingSchemeDesignator"], ["00080104", "codeMeaning"],
  ["00080105", "mappingResource"], ["00080106", "contextGroupVersion"], ["00080107", "contextGroupLocalVersion"],
  ["0008010B", "contextGroupExtensionFlag"], ["0008010D", "contextGroupExtensionCreatorUID"],
  ["0008010F", "contextIdentifier"], ["00080117", "contextUID"], ["00080118", "mappingResourceUID"],
  ["00080119", "longCodeValue"], ["00080120", "urnCodeValue"], ["00080121", "equivalentCodeSequence"],
  ["00080122", "mappingResourceName"],
  ["0040A043", "conceptNameCodeSequence"], ["0040A0B0", "referencedWaveformChannels"],
  ["0040A130", "temporalRangeType"], ["0040A132", "referencedSamplePositions"],
  ["0040A138", "referencedTimeOffsetsSeconds"], ["0040A13A", "referencedDateTimes"],
  ["0040A168", "conceptCodeSequence"], ["0040A180", "annotationGroupNumber"],
  ["0040A195", "modifierCodeSequence"], ["0040A30A", "numericValue"],
  ["004008EA", "measurementUnitsCodeSequence"], ["00700006", "unformattedTextValue"],
  ["0040B020", "waveformAnnotationSequence"],
]);

const IMPLICIT_SEQUENCE_TAGS = new Set([
  "54000100", "003A0200", "003A0208", "003A0209", "003A020A", "003A0211", "003A0312",
  "003A0318", "003A0319", "003A0321", "003A0323", "003A0325", "003A0326", "003A0328",
  "003A032A", "003A032C", "003A032D",
  "0040A043", "0040A168", "0040A195", "004008EA", "0040B020", "00080121",
]);
const ITEM_TAG = 0xfffee000;
const ITEM_DELIMITATION_TAG = 0xfffee00d;
const SEQUENCE_DELIMITATION_TAG = 0xfffee0dd;
const UNDEFINED_LENGTH = 0xffffffff;

export class DicomPart10ParseError extends Error {
  constructor(code, message, offset = null, tag = null, cause = undefined) {
    super(message, { cause });
    this.name = "DicomPart10ParseError";
    this.code = code;
    this.offset = offset;
    this.tag = tag;
  }
}

function fail(code, message, offset = null, tag = null, cause = undefined) {
  throw new DicomPart10ParseError(code, message, offset, tag, cause);
}

function asBytes(input) {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (input instanceof DataView) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (ArrayBuffer.isView(input) && input.BYTES_PER_ELEMENT === 1) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError("DICOM input must be an ArrayBuffer, DataView, or one-byte typed-array view");
}

function tagAt(bytes, offset) {
  if (offset + 4 > bytes.byteLength) fail("TRUNCATED_TAG", "Unexpected end of input while reading a DICOM tag", offset);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const group = view.getUint16(offset, true);
  const element = view.getUint16(offset + 2, true);
  return { group, element, key: `${group.toString(16).padStart(4, "0")}${element.toString(16).padStart(4, "0")}`.toUpperCase(), value: (group * 0x10000 + element) >>> 0 };
}

function readHeader(bytes, offset, syntax, state, endOffset) {
  const tag = tagAt(bytes, offset);
  if (tag.group === 0xfffe) fail("UNEXPECTED_DELIMITER", "A sequence item delimiter appeared outside its owning sequence", offset, tag.key);
  let vr;
  let valueOffset;
  let length;
  if (syntax.explicitVr) {
    if (offset + 8 > endOffset) fail("TRUNCATED_ELEMENT_HEADER", "Incomplete Explicit VR element header", offset, tag.key);
    vr = String.fromCharCode(bytes[offset + 4], bytes[offset + 5]);
    if (!VALID_VR.has(vr)) fail("INVALID_VR", `Invalid Explicit VR '${vr}'`, offset + 4, tag.key);
    if (LONG_LENGTH_VR.has(vr)) {
      if (offset + 12 > endOffset) fail("TRUNCATED_ELEMENT_HEADER", "Incomplete long-length Explicit VR element header", offset, tag.key);
      if (bytes[offset + 6] !== 0 || bytes[offset + 7] !== 0) fail("NONZERO_RESERVED_BYTES", "Explicit VR reserved bytes must be zero", offset + 6, tag.key);
      length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset + 8, true);
      valueOffset = offset + 12;
    } else {
      length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset + 6, true);
      valueOffset = offset + 8;
    }
  } else {
    if (offset + 8 > endOffset) fail("TRUNCATED_ELEMENT_HEADER", "Incomplete Implicit VR element header", offset, tag.key);
    vr = IMPLICIT_VR.get(tag.key) ?? "UN";
    length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset + 4, true);
    valueOffset = offset + 8;
    if (length === UNDEFINED_LENGTH && !IMPLICIT_SEQUENCE_TAGS.has(tag.key)) {
      fail("UNSUPPORTED_IMPLICIT_UNDEFINED_LENGTH", "Undefined-length Implicit VR value is not a known sequence in this adapter profile", offset, tag.key);
    }
  }
  state.elements += 1;
  if (state.elements > state.maxElements) fail("ELEMENT_LIMIT_EXCEEDED", `DICOM element count exceeds configured maximum ${state.maxElements}`, offset, tag.key);
  return { ...tag, vr, explicitVr: syntax.explicitVr, length, headerOffset: offset, valueOffset, valueEnd: length === UNDEFINED_LENGTH ? null : valueOffset + length };
}

function parseText(vr, bytes) {
  const text = Buffer.from(bytes).toString("utf8").replace(/[\0 ]+$/g, "");
  // Type 2 attributes may be present with a zero-length Value Field. Preserve
  // an empty DS/IS as null rather than treating it as a malformed numeric token.
  if (text === "" && (vr === "DS" || vr === "IS")) return null;
  if (vr === "DS") {
    const values = text.split("\\").map((part) => part.trim() === "" ? Number.NaN : Number(part.trim()));
    if (values.some((value) => !Number.isFinite(value))) fail("INVALID_DS", `Invalid Decimal String value '${text}'`);
    return values.length === 1 ? values[0] : values;
  }
  if (vr === "IS") {
    const values = text.split("\\").map((part) => {
      if (!/^[+-]?\d+$/.test(part.trim())) return Number.NaN;
      return Number.parseInt(part, 10);
    });
    if (values.some((value) => !Number.isSafeInteger(value))) fail("INVALID_IS", `Invalid Integer String value '${text}'`);
    return values.length === 1 ? values[0] : values;
  }
  return text.includes("\\") ? text.split("\\") : text;
}

function parseNumeric(vr, bytes, offset, tag) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const widths = { US: 2, SS: 2, UL: 4, SL: 4, UV: 8, SV: 8 };
  const width = widths[vr];
  if (!width) return null;
  if (bytes.byteLength % width !== 0) fail("INVALID_BINARY_VALUE_LENGTH", `${vr} value length is not a multiple of ${width}`, offset, tag);
  const values = [];
  for (let i = 0; i < bytes.byteLength; i += width) {
    if (vr === "US") values.push(view.getUint16(i, true));
    else if (vr === "SS") values.push(view.getInt16(i, true));
    else if (vr === "UL") values.push(view.getUint32(i, true));
    else if (vr === "SL") values.push(view.getInt32(i, true));
    else if (vr === "UV") {
      const value = view.getBigUint64(i, true);
      if (value > BigInt(Number.MAX_SAFE_INTEGER)) fail("UNSAFE_64BIT_VALUE", "64-bit unsigned metadata exceeds JavaScript safe-integer precision", offset + i, tag);
      values.push(Number(value));
    } else if (vr === "SV") {
      const value = view.getBigInt64(i, true);
      if (value < BigInt(Number.MIN_SAFE_INTEGER) || value > BigInt(Number.MAX_SAFE_INTEGER)) fail("UNSAFE_64BIT_VALUE", "64-bit signed metadata exceeds JavaScript safe-integer precision", offset + i, tag);
      values.push(Number(value));
    }
  }
  return values.length === 1 ? values[0] : values;
}

function parseDataset(bytes, start, end, syntax, state, depth, stopAtItemDelimiter = false) {
  if (depth > state.maxDepth) fail("NESTING_LIMIT_EXCEEDED", `DICOM nesting exceeds configured maximum ${state.maxDepth}`, start);
  const elements = new Map();
  let offset = start;
  while (offset < end) {
    const tag = tagAt(bytes, offset);
    if (tag.group === 0xfffe && tag.value === ITEM_DELIMITATION_TAG && stopAtItemDelimiter) {
      if (offset + 8 > end) fail("TRUNCATED_ITEM_DELIMITER", "Incomplete Item Delimitation Item", offset, tag.key);
      const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset + 4, true);
      if (length !== 0) fail("INVALID_ITEM_DELIMITER_LENGTH", "Item Delimitation Item length must be zero", offset, tag.key);
      return { elements, offset: offset + 8, terminated: true };
    }
    const header = readHeader(bytes, offset, syntax, state, end);
    if (elements.has(header.key)) fail("DUPLICATE_ELEMENT_TAG", `Element ${header.key} occurs more than once in the same data set/item`, header.headerOffset, header.key);
    if (header.length !== UNDEFINED_LENGTH && header.length % 2 !== 0) fail("ODD_VALUE_LENGTH", `Element ${header.key} has an odd Value Field length`, header.headerOffset, header.key);
    if (header.vr === "SQ" || IMPLICIT_SEQUENCE_TAGS.has(header.key) && !syntax.explicitVr) {
      const sequence = parseSequence(bytes, header.valueOffset, header.length, syntax, state, depth + 1, header.key, end);
      elements.set(header.key, { ...header, value: sequence.items, endOffset: sequence.offset });
      offset = sequence.offset;
    } else {
      if (header.length === UNDEFINED_LENGTH) fail("UNSUPPORTED_UNDEFINED_LENGTH_VALUE", "Undefined length is supported only for sequence values in this adapter", header.headerOffset, header.key);
      if (header.valueEnd > end) fail("VALUE_EXCEEDS_DATASET", `Element ${header.key} declares ${header.length} bytes beyond its containing dataset/item`, header.headerOffset, header.key);
      const raw = bytes.subarray(header.valueOffset, header.valueEnd);
      let value;
      if (TEXT_VR.has(header.vr)) value = parseText(header.vr, raw);
      else {
        const numeric = parseNumeric(header.vr, raw, header.valueOffset, header.key);
        value = numeric === null ? raw : numeric;
      }
      elements.set(header.key, { ...header, value, rawValue: raw, endOffset: header.valueEnd });
      offset = header.valueEnd;
    }
  }
  if (offset !== end) fail("DATASET_BOUNDARY_MISMATCH", "Dataset/item did not end at its declared boundary", offset);
  if (stopAtItemDelimiter) fail("MISSING_ITEM_DELIMITER", "Undefined-length sequence item is missing its Item Delimitation Item", offset);
  return { elements, offset, terminated: false };
}

function parseSequence(bytes, start, length, syntax, state, depth, sequenceTag, containerEnd) {
  const undefinedLength = length === UNDEFINED_LENGTH;
  const sequenceEnd = undefinedLength ? containerEnd : start + length;
  if (sequenceEnd > containerEnd) fail("SEQUENCE_EXCEEDS_CONTAINER", "Sequence exceeds its containing data set/item", start, sequenceTag);
  let offset = start;
  const items = [];
  while (offset < sequenceEnd) {
    const tag = tagAt(bytes, offset);
    if (tag.group === 0xfffe && tag.value === SEQUENCE_DELIMITATION_TAG) {
      if (!undefinedLength) fail("UNEXPECTED_SEQUENCE_DELIMITER", "Defined-length sequence contains an unexpected sequence delimiter", offset, tag.key);
      if (offset + 8 > sequenceEnd) fail("TRUNCATED_SEQUENCE_DELIMITER", "Incomplete Sequence Delimitation Item", offset, tag.key);
      const delimiterLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset + 4, true);
      if (delimiterLength !== 0) fail("INVALID_SEQUENCE_DELIMITER_LENGTH", "Sequence Delimitation Item length must be zero", offset, tag.key);
      offset += 8;
      return { items, offset };
    }
    if (tag.group !== 0xfffe || tag.value !== ITEM_TAG) fail("EXPECTED_SEQUENCE_ITEM", `Expected Item tag inside sequence ${sequenceTag}`, offset, tag.key);
    if (offset + 8 > sequenceEnd) fail("TRUNCATED_SEQUENCE_ITEM_HEADER", "Incomplete sequence Item header", offset, tag.key);
    const itemLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset + 4, true);
    const itemStart = offset + 8;
    if (itemLength === UNDEFINED_LENGTH) {
      const parsed = parseDataset(bytes, itemStart, sequenceEnd, syntax, state, depth + 1, true);
      items.push(parsed.elements);
      offset = parsed.offset;
    } else {
      const itemEnd = itemStart + itemLength;
      if (itemEnd > sequenceEnd) fail("ITEM_EXCEEDS_SEQUENCE", "Sequence item exceeds its containing sequence", offset, sequenceTag);
      const parsed = parseDataset(bytes, itemStart, itemEnd, syntax, state, depth + 1, false);
      items.push(parsed.elements);
      offset = itemEnd;
    }
  }
  if (undefinedLength) fail("MISSING_SEQUENCE_DELIMITER", "Undefined-length sequence is missing its Sequence Delimitation Item", offset, sequenceTag);
  return { items, offset };
}

function elementValue(elements, tag) {
  return elements.get(tag)?.value;
}

function textValue(elements, tag) {
  const element = elements.get(tag);
  const value = element?.value;
  if (Array.isArray(value)) {
    if (value.length !== 1) fail("INVALID_VALUE_MULTIPLICITY", `Element ${tag} must contain exactly one value in this parser profile`, element.headerOffset, tag);
    return value[0];
  }
  return value;
}

function numberValue(elements, tag) {
  const value = textValue(elements, tag);
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function jsonSafeValue(value) {
  if (value instanceof Uint8Array) return { representation: "binary_value", byteLength: value.byteLength };
  if (Array.isArray(value)) return value.map(jsonSafeValue);
  if (value instanceof Map) return mapToObject(value);
  return value;
}

function mapToObject(elements) {
  const result = {};
  for (const [tag, element] of elements) {
    const keyword = KEYWORDS.get(tag) ?? tag;
    result[keyword] = jsonSafeValue(element.value);
  }
  return result;
}

function mapChannelDefinition(elements) {
  const definition = mapToObject(elements);
  const units = elementValue(elements, "003A0211");
  if (Array.isArray(units) && units.length === 1) {
    const unit = units[0];
    definition.channelSensitivityUnits = {
      codeValue: textValue(unit, "00080100") ?? null,
      codingSchemeDesignator: textValue(unit, "00080102") ?? null,
      codeMeaning: textValue(unit, "00080104") ?? null,
    };
  }
  definition.parsedDicomAttributes = Object.fromEntries([...elements.entries()].map(([tag, element]) => [tag, {
    vr: element.vr,
    value: jsonSafeValue(element.value),
    valueOffset: element.valueOffset,
    valueLength: element.length,
  }]));
  return definition;
}

function validateTextEncoding(elements, characterSet, depth = 0) {
  if (depth > 64) fail("CHARACTER_SET_VALIDATION_DEPTH_EXCEEDED", "Text validation sequence nesting exceeds 64 levels");
  for (const [tag, element] of elements) {
    if (TEXT_VR.has(element.vr)) {
      const raw = element.rawValue ?? new Uint8Array();
      if (characterSet === "ISO_IR 6" && raw.some((byte) => byte > 0x7f)) {
        fail("NON_ASCII_DEFAULT_REPERTOIRE_VALUE", `Element ${tag} contains non-ASCII bytes under ISO_IR 6`, element.valueOffset, tag);
      }
      if (characterSet === "ISO_IR 192") {
        try {
          new TextDecoder("utf-8", { fatal: true }).decode(raw);
        } catch (error) {
          fail("INVALID_UTF8_TEXT_VALUE", `Element ${tag} contains an ill-formed UTF-8 value`, element.valueOffset, tag, error);
        }
      }
    }
    if (Array.isArray(element.value)) {
      for (const item of element.value) {
        if (item instanceof Map) validateTextEncoding(item, characterSet, depth + 1);
      }
    }
  }
}

function parsedAttributes(elements) {
  const output = {};
  for (const [tag, element] of elements) {
    output[tag] = {
      vr: element.vr,
      vrWasExplicit: element.explicitVr,
      value: jsonSafeValue(element.value),
      valueByteLength: element.length,
    };
  }
  return output;
}

const DEVICE_PROVENANCE_TAGS = Object.freeze([
  ["00080022", "acquisitionDate"], ["0008002A", "acquisitionDateTime"],
  ["00080032", "acquisitionTime"], ["00080060", "modality"],
  ["00080070", "manufacturer"], ["00081010", "stationName"],
  ["00081090", "manufacturerModelName"], ["00181000", "deviceSerialNumber"],
  ["00181002", "deviceUID"], ["00181003", "deviceID"],
  ["00181020", "softwareVersions"], ["00181030", "protocolName"],
]);

function deviceProvenance(elements) {
  const values = {};
  const rawAttributes = {};
  for (const [tag, keyword] of DEVICE_PROVENANCE_TAGS) {
    const element = elements.get(tag);
    if (!element) continue;
    values[keyword] = jsonSafeValue(element.value);
    rawAttributes[tag] = { vr: element.vr, value: jsonSafeValue(element.value), valueByteLength: element.length };
  }
  values.sourceAttributes = rawAttributes;
  return values;
}

function parseFileMeta(bytes) {
  const syntax = { explicitVr: true };
  const state = { elements: 0, maxElements: 1024, maxDepth: 8 };
  const elements = new Map();
  let offset = 132;
  while (offset + 4 <= bytes.byteLength) {
    const tag = tagAt(bytes, offset);
    if (tag.group !== 0x0002) break;
    const header = readHeader(bytes, offset, syntax, state, bytes.byteLength);
    if (header.length === UNDEFINED_LENGTH || header.valueEnd > bytes.byteLength) fail("INVALID_FILE_META_VALUE_LENGTH", "File Meta element has an invalid or undefined length", offset, header.key);
    if (header.length % 2 !== 0) fail("ODD_VALUE_LENGTH", `File Meta element ${header.key} has an odd Value Field length`, offset, header.key);
    if (elements.has(header.key)) fail("DUPLICATE_ELEMENT_TAG", `File Meta element ${header.key} occurs more than once`, offset, header.key);
    const raw = bytes.subarray(header.valueOffset, header.valueEnd);
    if (TEXT_VR.has(header.vr) && raw.some((byte) => byte > 0x7f)) {
      fail("NON_ASCII_FILE_META_VALUE", `File Meta element ${header.key} contains non-ASCII bytes`, header.valueOffset, header.key);
    }
    let value;
    if (TEXT_VR.has(header.vr)) value = parseText(header.vr, raw);
    else value = parseNumeric(header.vr, raw, header.valueOffset, header.key) ?? raw;
    elements.set(header.key, { ...header, value, rawValue: raw, endOffset: header.valueEnd });
    offset = header.valueEnd;
  }
  const groupLength = numberValue(elements, "00020000");
  const groupLengthElement = elements.get("00020000");
  const declaredEnd = groupLength !== undefined && groupLengthElement
    ? groupLengthElement.endOffset + groupLength
    : null;
  const warnings = [];
  if (groupLength === undefined) warnings.push({ code: "MISSING_FILE_META_GROUP_LENGTH", message: "File Meta Information Group Length is absent; the group was delimited structurally." });
  else if (declaredEnd !== offset) warnings.push({ code: "FILE_META_GROUP_LENGTH_MISMATCH", message: "File Meta Information Group Length differs from the structurally parsed group boundary.", declaredEnd, actualEnd: offset });
  const transferSyntaxUID = textValue(elements, "00020010");
  if (typeof transferSyntaxUID !== "string" || !transferSyntaxUID) fail("MISSING_TRANSFER_SYNTAX_UID", "File Meta Information must contain Transfer Syntax UID (0002,0010)", offset, "00020010");
  const mediaStorageSOPClassUID = textValue(elements, "00020002");
  const mediaStorageSOPInstanceUID = textValue(elements, "00020003");
  if (typeof mediaStorageSOPClassUID !== "string" || !mediaStorageSOPClassUID) fail("MISSING_MEDIA_STORAGE_SOP_CLASS_UID", "File Meta Information must contain Media Storage SOP Class UID (0002,0002)", offset, "00020002");
  if (typeof mediaStorageSOPInstanceUID !== "string" || !mediaStorageSOPInstanceUID) fail("MISSING_MEDIA_STORAGE_SOP_INSTANCE_UID", "File Meta Information must contain Media Storage SOP Instance UID (0002,0003)", offset, "00020003");
  return {
    elements,
    offset,
    groupLength,
    mediaStorageSOPClassUID,
    mediaStorageSOPInstanceUID,
    transferSyntaxUID,
    attributes: parsedAttributes(elements),
    warnings,
  };
}

function resolveSyntax(transferSyntaxUID) {
  if (transferSyntaxUID === DICOM_TRANSFER_SYNTAX.IMPLICIT_VR_LITTLE_ENDIAN) return { explicitVr: false, name: "Implicit VR Little Endian", deflated: false };
  if (transferSyntaxUID === DICOM_TRANSFER_SYNTAX.EXPLICIT_VR_LITTLE_ENDIAN) return { explicitVr: true, name: "Explicit VR Little Endian", deflated: false };
  if (transferSyntaxUID === DICOM_TRANSFER_SYNTAX.DEFLATED_EXPLICIT_VR_LITTLE_ENDIAN) return { explicitVr: true, name: "Deflated Explicit VR Little Endian", deflated: true };
  fail("UNSUPPORTED_TRANSFER_SYNTAX", `Transfer Syntax ${transferSyntaxUID} is outside the Phase 4A parser profile`, 132, "00020010");
}

function decodeWaveformPaddingValue(bytes, interpretation, offset) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const widths = { SB: 1, UB: 1, SS: 2, US: 2, SL: 4, UL: 4, SV: 8, UV: 8 };
  const width = widths[interpretation];
  const hasValueFieldPad = width === 1 && bytes.byteLength === 2 && bytes[1] === 0;
  if (!width || (bytes.byteLength !== width && !hasValueFieldPad)) fail("INVALID_WAVEFORM_PADDING_LENGTH", `Waveform Padding Value must contain exactly ${width ?? "a valid"} sample bytes (plus only an even-length NULL pad when needed) for ${interpretation}`, offset, "5400100A");
  if (interpretation === "SB") return view.getInt8(0);
  if (interpretation === "UB") return view.getUint8(0);
  if (interpretation === "SS") return view.getInt16(0, true);
  if (interpretation === "US") return view.getUint16(0, true);
  if (interpretation === "SL") return view.getInt32(0, true);
  if (interpretation === "UL") return view.getUint32(0, true);
  if (interpretation === "SV") {
    const value = view.getBigInt64(0, true);
    if (value < BigInt(Number.MIN_SAFE_INTEGER) || value > BigInt(Number.MAX_SAFE_INTEGER)) fail("UNSAFE_64BIT_WAVEFORM_PADDING", "64-bit waveform padding exceeds JavaScript safe-integer precision", offset, "5400100A");
    return Number(value);
  }
  const value = view.getBigUint64(0, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) fail("UNSAFE_64BIT_WAVEFORM_PADDING", "64-bit waveform padding exceeds JavaScript safe-integer precision", offset, "5400100A");
  return Number(value);
}

function mapCodeSequence(elements, tag, depth = 0) {
  if (depth > 8) fail("CODE_SEQUENCE_NESTING_LIMIT_EXCEEDED", "Equivalent Code Sequence nesting exceeds the configured mapping limit", null, tag);
  const items = elementValue(elements, tag);
  if (!Array.isArray(items)) return [];
  const asArray = (value) => value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
  return items.map((item) => ({
    codeValue: textValue(item, "00080100") ?? null,
    codingSchemeDesignator: textValue(item, "00080102") ?? null,
    codingSchemeVersion: textValue(item, "00080103") ?? null,
    codeMeaning: textValue(item, "00080104") ?? null,
    mappingResource: textValue(item, "00080105") ?? null,
    contextGroupVersion: textValue(item, "00080106") ?? null,
    contextGroupLocalVersion: textValue(item, "00080107") ?? null,
    contextGroupExtensionFlag: textValue(item, "0008010B") ?? null,
    contextGroupExtensionCreatorUID: textValue(item, "0008010D") ?? null,
    contextIdentifier: textValue(item, "0008010F") ?? null,
    contextUID: textValue(item, "00080117") ?? null,
    mappingResourceUID: textValue(item, "00080118") ?? null,
    longCodeValue: textValue(item, "00080119") ?? null,
    urnCodeValue: textValue(item, "00080120") ?? null,
    equivalentCodeSequence: mapCodeSequence(item, "00080121", depth + 1),
    mappingResourceName: textValue(item, "00080122") ?? null,
    parsedAttributes: parsedAttributes(item),
    sourceAttributes: mapToObject(item),
  }));
}


  const items = elementValue(elements, tag);
  if (!Array.isArray(items)) return [];
  return items.map((item) => ({
    codeValue: textValue(item, "00080100") ?? null,
    codingSchemeDesignator: textValue(item, "00080102") ?? null,
    codingSchemeVersion: textValue(item, "00080103") ?? null,
    codeMeaning: textValue(item, "00080104") ?? null,
  }));
}

function mapWaveformAnnotation(elements, annotationIndex) {
  const mapped = mapToObject(elements);
  const asArray = (value) => value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
  return {
    annotationIndex,
    unformattedTextValue: textValue(elements, "00700006") ?? null,
    conceptNameCodeSequence: mapCodeSequence(elements, "0040A043"),
    conceptCodeSequence: mapCodeSequence(elements, "0040A168"),
    modifierCodeSequence: mapCodeSequence(elements, "0040A195"),
    referencedWaveformChannels: asArray(elementValue(elements, "0040A0B0")),
    temporalRangeType: textValue(elements, "0040A130") ?? null,
    referencedSamplePositions: asArray(elementValue(elements, "0040A132")),
    referencedTimeOffsetsSeconds: asArray(elementValue(elements, "0040A138")),
    referencedDateTimes: asArray(elementValue(elements, "0040A13A")),
    annotationGroupNumber: numberValue(elements, "0040A180") ?? null,
    numericValue: asArray(elementValue(elements, "0040A30A")),
    measurementUnitsCodeSequence: mapCodeSequence(elements, "004008EA"),
    parsedAttributes: parsedAttributes(elements),
    sourceAttributes: mapped,
  };
}

function validateWaveformGroup(group, groupIndex) {
  const channels = numberValue(group, "003A0005");
  const samples = numberValue(group, "003A0010");
  const frequency = numberValue(group, "003A001A");
  const bitsAllocated = numberValue(group, "54001004");
  const interpretation = textValue(group, "54001006");
  if (group.has("003A021A")) {
    const misplaced = group.get("003A021A");
    fail("WAVEFORM_BITS_STORED_WRONG_SCOPE", "Waveform Bits Stored (003A,021A) must be encoded in each Channel Definition Sequence item, not at multiplex-group level", misplaced.headerOffset, "003A021A");
  }
  const multiplexGroupTimeOffsetMilliseconds = numberValue(group, "00181068") ?? null;
  const triggerTimeOffsetMilliseconds = numberValue(group, "00181069") ?? null;
  const triggerSamplePosition = numberValue(group, "0018106E") ?? null;
  const waveformElement = group.get("54001010");
  const definitions = elementValue(group, "003A0200");
  if (!Number.isSafeInteger(channels) || channels <= 0) fail("INVALID_WAVEFORM_CHANNEL_COUNT", `Waveform multiplex group ${groupIndex} has an invalid Number of Waveform Channels`, waveformElement?.headerOffset ?? null, "003A0005");
  if (!Number.isSafeInteger(samples) || samples <= 0) fail("INVALID_WAVEFORM_SAMPLE_COUNT", `Waveform multiplex group ${groupIndex} has an invalid Number of Waveform Samples`, waveformElement?.headerOffset ?? null, "003A0010");
  if (typeof frequency !== "number" || !Number.isFinite(frequency) || frequency <= 0) fail("INVALID_WAVEFORM_SAMPLING_FREQUENCY", `Waveform multiplex group ${groupIndex} has an invalid Sampling Frequency`, null, "003A001A");
  if (![8, 16, 32, 64].includes(bitsAllocated)) fail("INVALID_WAVEFORM_BITS_ALLOCATED", `Waveform multiplex group ${groupIndex} has an unsupported Waveform Bits Allocated value`, null, "54001004");
  if (triggerSamplePosition !== null && (!Number.isSafeInteger(triggerSamplePosition) || triggerSamplePosition < 1 || triggerSamplePosition > samples)) {
    fail("INVALID_TRIGGER_SAMPLE_POSITION", `Trigger Sample Position must be a one-based sample index within 1..${samples}`, null, "0018106E");
  }
  const expectedVrs = { SB: 8, UB: 8, SS: 16, US: 16, SL: 32, UL: 32, SV: 64, UV: 64 };
  if (expectedVrs[interpretation] !== bitsAllocated) fail("WAVEFORM_SAMPLE_ENCODING_MISMATCH", `Waveform Sample Interpretation ${interpretation} does not match ${bitsAllocated} allocated bits`, null, "54001006");
  if (!waveformElement || !(waveformElement.value instanceof Uint8Array)) fail("MISSING_WAVEFORM_DATA", `Waveform multiplex group ${groupIndex} has no byte-oriented Waveform Data value`, null, "54001010");
  const expectedBytes = channels * samples * (bitsAllocated / 8);
  if (!Number.isSafeInteger(expectedBytes)) fail("WAVEFORM_DATA_LENGTH_OVERFLOW", "Waveform sample dimensions exceed the safe byte-length range", waveformElement.headerOffset, "54001010");
  const hasRequiredEvenLengthPad = expectedBytes % 2 === 1 && waveformElement.value.byteLength === expectedBytes + 1 && waveformElement.value[waveformElement.value.byteLength - 1] === 0;
  if (waveformElement.value.byteLength !== expectedBytes && !hasRequiredEvenLengthPad) {
    fail("WAVEFORM_DATA_LENGTH_MISMATCH", `Waveform Data contains ${waveformElement.value.byteLength} bytes; expected ${expectedBytes}${expectedBytes % 2 === 1 ? ` or ${expectedBytes + 1} with one trailing NULL value pad` : ""}`, waveformElement.valueOffset, "54001010");
  }
  const expectedVr = bitsAllocated === 8 ? "OB" : "OW";
  if (waveformElement.explicitVr && waveformElement.vr !== expectedVr) fail("WAVEFORM_DATA_VR_MISMATCH", `Waveform Data VR must be ${expectedVr} for ${bitsAllocated}-bit samples, received ${waveformElement.vr}`, waveformElement.headerOffset, "54001010");
  const paddingElement = group.get("5400100A");
  let waveformPaddingValue = null;
  if (paddingElement) {
    if (paddingElement.explicitVr && paddingElement.vr !== expectedVr) {
      fail("WAVEFORM_PADDING_VR_MISMATCH", `Waveform Padding Value VR must match ${expectedVr} for ${bitsAllocated}-bit samples, received ${paddingElement.vr}`, paddingElement.headerOffset, "5400100A");
    }
    if (paddingElement.value instanceof Uint8Array) {
      waveformPaddingValue = decodeWaveformPaddingValue(paddingElement.value, interpretation, paddingElement.valueOffset);
    } else {
      waveformPaddingValue = paddingElement.value;
    }
    if (Array.isArray(waveformPaddingValue)) {
      if (waveformPaddingValue.length !== 1) fail("INVALID_WAVEFORM_PADDING_VM", "Waveform Padding Value must contain one value", paddingElement.headerOffset, "5400100A");
      [waveformPaddingValue] = waveformPaddingValue;
    }
  }
  if (!Array.isArray(definitions) || definitions.length !== channels) fail("CHANNEL_DEFINITION_COUNT_MISMATCH", `Channel Definition Sequence must contain ${channels} items; received ${Array.isArray(definitions) ? definitions.length : "none"}`, null, "003A0200");
  const waveformBitsStoredByChannel = definitions.map((definition, channelIndex) => {
    const element = definition.get("003A021A");
    const bitsStored = numberValue(definition, "003A021A");
    if (!Number.isSafeInteger(bitsStored) || bitsStored < 1 || bitsStored > bitsAllocated) {
      fail(
        element ? "INVALID_WAVEFORM_BITS_STORED" : "MISSING_WAVEFORM_BITS_STORED",
        `Channel Definition Sequence item ${channelIndex} must contain Waveform Bits Stored (003A,021A) between 1 and Waveform Bits Allocated (${bitsAllocated})`,
        element?.headerOffset ?? null,
        "003A021A"
      );
    }
    return bitsStored;
  });
  const distinctBitsStored = new Set(waveformBitsStoredByChannel);
  const waveformBitsStored = distinctBitsStored.size === 1 ? waveformBitsStoredByChannel[0] : null;
  const dataElement = waveformElement;
  return {
    waveformOriginality: textValue(group, "003A0004") ?? "unknown",
    multiplexGroupTimeOffsetMilliseconds,
    triggerTimeOffsetMilliseconds,
    triggerSamplePosition,
    numberOfWaveformChannels: channels,
    numberOfWaveformSamples: samples,
    samplingFrequencyHz: frequency,
    waveformBitsAllocated: bitsAllocated,
    // Waveform Bits Stored (003A,021A) is defined per channel in Channel Definition Sequence.
    waveformBitsStored,
    waveformBitsStoredByChannel,
    waveformSampleInterpretation: interpretation,
    waveformPaddingValue,
    waveformData: dataElement.value,
    waveformDataVr: expectedVr,
    waveformDataVrSource: dataElement.explicitVr ? "encoded_explicit_vr" : "selected_from_waveform_bits_allocated_in_implicit_vr",
    waveformValueOffset: dataElement.valueOffset,
    waveformValueLength: dataElement.length,
    parsedAttributes: parsedAttributes(group),
    channelDefinitions: definitions.map(mapChannelDefinition),
  };
}

export function parseDicomPart10(input, options = {}) {
  const bytes = asBytes(input);
  const maxInflatedBytes = options.maxInflatedBytes ?? 256 * 1024 * 1024;
  const maxElements = options.maxElements ?? 100_000;
  const maxDepth = options.maxDepth ?? 64;
  if (!Number.isSafeInteger(maxInflatedBytes) || maxInflatedBytes <= 0) throw new RangeError("maxInflatedBytes must be a positive safe integer");
  if (!Number.isSafeInteger(maxElements) || maxElements <= 0) throw new RangeError("maxElements must be a positive safe integer");
  if (!Number.isSafeInteger(maxDepth) || maxDepth <= 0) throw new RangeError("maxDepth must be a positive safe integer");
  if (bytes.byteLength < 132) fail("FILE_TOO_SHORT", "DICOM Part 10 file is shorter than its 128-byte preamble and DICM prefix", bytes.byteLength);
  if (Buffer.from(bytes.subarray(128, 132)).toString("ascii") !== "DICM") fail("MISSING_DICM_PREFIX", "DICOM Part 10 file must contain the DICM prefix at byte offset 128", 128);

  const sourceSha256 = createHash("sha256").update(bytes).digest("hex");
  const fileMeta = parseFileMeta(bytes);
  const syntax = resolveSyntax(fileMeta.transferSyntaxUID);
  let datasetBytes = bytes.subarray(fileMeta.offset);
  // Element offsets are relative to this byte stream, which begins immediately after File Meta.
  let offsetSpace = "dataset_byte_stream";
  if (syntax.deflated) {
    try {
      const inflated = inflateRawSync(datasetBytes, { maxOutputLength: maxInflatedBytes, info: true });
      const consumed = inflated.engine.bytesWritten;
      const trailing = datasetBytes.byteLength - consumed;
      if (trailing > 0 && !(trailing === 1 && datasetBytes[datasetBytes.byteLength - 1] === 0)) {
        fail("DEFLATE_TRAILING_DATA", "Deflated data set contains unexpected bytes after the DEFLATE stream", fileMeta.offset + consumed);
      }
      datasetBytes = new Uint8Array(inflated.buffer.buffer, inflated.buffer.byteOffset, inflated.buffer.byteLength);
      offsetSpace = "inflated_dataset";
    } catch (error) {
      if (error instanceof DicomPart10ParseError) throw error;
      const message = String(error?.message ?? error);
      if (/larger than|buffer size|output length|maxOutputLength/i.test(message)) fail("DEFLATE_OUTPUT_LIMIT_EXCEEDED", `Deflated data set exceeds maxInflatedBytes=${maxInflatedBytes}`, fileMeta.offset, null, error);
      fail("INVALID_DEFLATE_STREAM", `Unable to inflate Deflated Explicit VR Little Endian data set: ${message}`, fileMeta.offset, null, error);
    }
  }
  const state = { elements: 0, maxElements, maxDepth };
  let parsedDataset;
  try {
    parsedDataset = parseDataset(datasetBytes, 0, datasetBytes.byteLength, syntax, state, 0, false);
  } catch (error) {
    if (error instanceof DicomPart10ParseError) error.offsetSpace = offsetSpace;
    throw error;
  }
  const specificCharacterSet = textValue(parsedDataset.elements, "00080005");
  const acquisitionTimeSynchronized = textValue(parsedDataset.elements, "00181800") ?? null;
  if (acquisitionTimeSynchronized !== null && !["Y", "N"].includes(acquisitionTimeSynchronized)) {
    fail("INVALID_ACQUISITION_TIME_SYNCHRONIZED", "Acquisition Time Synchronized must be Y or N", 0, "00181800");
  }
  if (specificCharacterSet && !["ISO_IR 6", "ISO_IR 192"].includes(specificCharacterSet)) {
    fail("UNSUPPORTED_CHARACTER_SET", `Specific Character Set ${specificCharacterSet} is outside the Phase 4A profile; only the default repertoire and UTF-8 are accepted`, 0, "00080005");
  }
  validateTextEncoding(parsedDataset.elements, specificCharacterSet ?? "ISO_IR 6");
  const datasetSOPClassUID = textValue(parsedDataset.elements, "00080016") ?? null;
  const datasetSOPInstanceUID = textValue(parsedDataset.elements, "00080018") ?? null;
  if (!datasetSOPClassUID) fail("MISSING_DATASET_SOP_CLASS_UID", "Dataset SOP Class UID (0008,0016) is required", 0, "00080016");
  if (!datasetSOPInstanceUID) fail("MISSING_DATASET_SOP_INSTANCE_UID", "Dataset SOP Instance UID (0008,0018) is required", 0, "00080018");
  const sopClassName = SUPPORTED_ECG_SOP_CLASSES.get(datasetSOPClassUID);
  if (!sopClassName) fail("UNSUPPORTED_ECG_SOP_CLASS", `SOP Class ${datasetSOPClassUID} is not one of the supported ECG Waveform Storage classes in this adapter profile`, 0, "00080016");
  if (fileMeta.mediaStorageSOPClassUID && fileMeta.mediaStorageSOPClassUID !== datasetSOPClassUID) fail("SOP_CLASS_UID_MISMATCH", "Media Storage SOP Class UID does not match Dataset SOP Class UID", 132, "00020002");
  if (fileMeta.mediaStorageSOPInstanceUID && fileMeta.mediaStorageSOPInstanceUID !== datasetSOPInstanceUID) fail("SOP_INSTANCE_UID_MISMATCH", "Media Storage SOP Instance UID does not match Dataset SOP Instance UID", 132, "00020003");

  const waveformSequence = elementValue(parsedDataset.elements, "54000100");
  if (!Array.isArray(waveformSequence) || waveformSequence.length === 0) fail("MISSING_WAVEFORM_SEQUENCE", "Dataset does not contain a non-empty Waveform Sequence (5400,0100)", 0, "54000100");
  const annotationSequence = elementValue(parsedDataset.elements, "0040B020") ?? [];
  if (!Array.isArray(annotationSequence)) fail("INVALID_WAVEFORM_ANNOTATION_SEQUENCE", "Waveform Annotation Sequence (0040,B020) must contain sequence Items", 0, "0040B020");
  const waveformAnnotations = annotationSequence.map(mapWaveformAnnotation);
  let waveformGroups;
  try {
    waveformGroups = waveformSequence.map(validateWaveformGroup);
  } catch (error) {
    if (error instanceof DicomPart10ParseError) error.offsetSpace = offsetSpace;
    throw error;
  }
  return Object.freeze({
    parser: "cardiosignal-dicom-part10/0.1.0",
    format: "DICOM_PART_10",
    source: Object.freeze({ byteLength: bytes.byteLength, sha256: sourceSha256, digestScope: "entire_received_part10_file_including_file_meta_and_value_padding" }),
    fileMeta: Object.freeze({
      transferSyntaxUID: fileMeta.transferSyntaxUID,
      transferSyntaxName: syntax.name,
      mediaStorageSOPClassUID: fileMeta.mediaStorageSOPClassUID,
      mediaStorageSOPInstanceUID: fileMeta.mediaStorageSOPInstanceUID,
      byteOffsetOfDataset: fileMeta.offset,
      attributes: fileMeta.attributes,
    }),
    dataset: Object.freeze({
      sopClassUID: datasetSOPClassUID,
      sopClassName,
      sopInstanceUID: datasetSOPInstanceUID,
      specificCharacterSet: specificCharacterSet ?? "ISO_IR 6",
      acquisitionTimeSynchronized,
      deviceProvenance: deviceProvenance(parsedDataset.elements),
      byteLength: datasetBytes.byteLength,
      offsetSpace,
      parsedElementCount: state.elements,
    }),
    waveformGroups: Object.freeze(waveformGroups),
    waveformAnnotations: Object.freeze(waveformAnnotations),
    diagnostics: Object.freeze(fileMeta.warnings),
    iodValidation: Object.freeze({ status: "not_performed", reason: "Phase 4A parses the Part 10 structure and waveform values; SOP Class/IOD conformance validation is a separate validation adapter." }),
  });
}
