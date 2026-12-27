#!/usr/bin/env python3
"""Narrow, auditable PS3.10/PS3.3 Waveform Module Type 1/1C preflight.

This is not an IOD validator. Full SOP Class/module validation is delegated to
dciodvfy. The report intentionally contains no patient identifiers or values.
"""
from __future__ import annotations

import json
import pathlib
import sys

import pydicom


def add(issues, code, location, detail):
    issues.append({"code": code, "location": location, "detail": detail})


def inspect(path: pathlib.Path):
    dataset = pydicom.dcmread(str(path), force=False)
    meta = dataset.file_meta
    issues = []

    required_meta = [
        ("FileMetaInformationGroupLength", "FILE_META_GROUP_LENGTH_MISSING"),
        ("FileMetaInformationVersion", "FILE_META_VERSION_MISSING"),
        ("MediaStorageSOPClassUID", "MEDIA_STORAGE_SOP_CLASS_UID_MISSING"),
        ("MediaStorageSOPInstanceUID", "MEDIA_STORAGE_SOP_INSTANCE_UID_MISSING"),
        ("TransferSyntaxUID", "TRANSFER_SYNTAX_UID_MISSING"),
        ("ImplementationClassUID", "IMPLEMENTATION_CLASS_UID_MISSING"),
    ]
    for attribute, code in required_meta:
        if not getattr(meta, attribute, None):
            add(issues, code, "FileMetaInformation." + attribute, "Required Type 1 File Meta attribute is absent or empty.")

    version = getattr(meta, "FileMetaInformationVersion", None)
    if version is not None:
        version_bytes = bytes(version)
        if len(version_bytes) != 2 or not (version_bytes[1] & 0x01):
            add(issues, "FILE_META_VERSION_INVALID", "FileMetaInformation.FileMetaInformationVersion", "Version-1 bit is not set in the two-byte File Meta Information Version.")

    if getattr(meta, "MediaStorageSOPClassUID", None) and str(meta.MediaStorageSOPClassUID) != str(getattr(dataset, "SOPClassUID", "")):
        add(issues, "FILE_META_SOP_CLASS_MISMATCH", "FileMetaInformation.MediaStorageSOPClassUID", "File Meta SOP Class UID differs from Data Set SOP Class UID.")
    if getattr(meta, "MediaStorageSOPInstanceUID", None) and str(meta.MediaStorageSOPInstanceUID) != str(getattr(dataset, "SOPInstanceUID", "")):
        add(issues, "FILE_META_SOP_INSTANCE_MISMATCH", "FileMetaInformation.MediaStorageSOPInstanceUID", "File Meta SOP Instance UID differs from Data Set SOP Instance UID.")

    if str(getattr(dataset, "Modality", "")) != "ECG":
        add(issues, "ECG_MODALITY_INVALID", "DataSet.Modality", "ECG Waveform Storage IOD requires Modality ECG.")

    waveforms = getattr(dataset, "WaveformSequence", None)
    if not waveforms:
        add(issues, "WAVEFORM_SEQUENCE_MISSING", "DataSet.WaveformSequence", "Required Type 1 Waveform Sequence is absent or empty.")
        return {"file": path.name, "sop_class_uid": str(getattr(dataset, "SOPClassUID", "")), "issue_codes": [i["code"] for i in issues], "issues": issues}

    for group_index, group in enumerate(waveforms):
        prefix = "WaveformSequence[" + str(group_index) + "]"
        if hasattr(group, "WaveformBitsStored"):
            add(issues, "WAVEFORM_BITS_STORED_WRONG_SCOPE", prefix + ".WaveformBitsStored", "Waveform Bits Stored belongs in each Channel Definition Sequence item, not at multiplex-group level.")
        originality = getattr(group, "WaveformOriginality", None)
        if originality not in ("ORIGINAL", "DERIVED"):
            add(issues, "WAVEFORM_ORIGINALITY_INVALID_OR_MISSING", prefix + ".WaveformOriginality", "Required Type 1 value must be ORIGINAL or DERIVED.")

        required_waveform = [
            ("NumberOfWaveformChannels", "NUMBER_OF_WAVEFORM_CHANNELS_MISSING"),
            ("NumberOfWaveformSamples", "NUMBER_OF_WAVEFORM_SAMPLES_MISSING"),
            ("SamplingFrequency", "SAMPLING_FREQUENCY_MISSING"),
            ("WaveformBitsAllocated", "WAVEFORM_BITS_ALLOCATED_MISSING"),
            ("WaveformSampleInterpretation", "WAVEFORM_SAMPLE_INTERPRETATION_MISSING"),
            ("WaveformData", "WAVEFORM_DATA_MISSING"),
        ]
        for attribute, code in required_waveform:
            value = getattr(group, attribute, None)
            if value is None or value == "":
                add(issues, code, prefix + "." + attribute, "Required Type 1 waveform attribute is absent or empty.")

        channels = int(getattr(group, "NumberOfWaveformChannels", 0) or 0)
        definitions = getattr(group, "ChannelDefinitionSequence", None)
        if not definitions:
            add(issues, "CHANNEL_DEFINITION_SEQUENCE_MISSING", prefix + ".ChannelDefinitionSequence", "Required Type 1 Channel Definition Sequence is absent or empty.")
            continue
        if len(definitions) != channels:
            add(issues, "CHANNEL_DEFINITION_CARDINALITY_MISMATCH", prefix + ".ChannelDefinitionSequence", "Item count must equal Number of Waveform Channels.")

        for channel_index, definition in enumerate(definitions):
            location = prefix + ".ChannelDefinitionSequence[" + str(channel_index) + "]"
            bits_stored = getattr(definition, "WaveformBitsStored", None)
            if bits_stored is None or str(bits_stored).strip() == "":
                add(issues, "WAVEFORM_BITS_STORED_MISSING", location + ".WaveformBitsStored", "Required Type 1 per-channel Waveform Bits Stored is absent or empty.")
            else:
                try:
                    parsed_bits_stored = int(bits_stored)
                    allocated = int(getattr(group, "WaveformBitsAllocated", 0))
                    if parsed_bits_stored < 1 or parsed_bits_stored > allocated:
                        add(issues, "WAVEFORM_BITS_STORED_INVALID", location + ".WaveformBitsStored", "Waveform Bits Stored must be between 1 and Waveform Bits Allocated.")
                except (TypeError, ValueError):
                    add(issues, "WAVEFORM_BITS_STORED_INVALID", location + ".WaveformBitsStored", "Waveform Bits Stored must be an integer.")
            sources = getattr(definition, "ChannelSourceSequence", None)
            if not sources:
                add(issues, "CHANNEL_SOURCE_SEQUENCE_MISSING", location + ".ChannelSourceSequence", "Required Type 1 coded source sequence is absent or empty.")
            elif len(sources) != 1:
                add(issues, "CHANNEL_SOURCE_SEQUENCE_CARDINALITY_INVALID", location + ".ChannelSourceSequence", "Exactly one code item is required.")
            else:
                source = sources[0]
                has_code_value = bool(getattr(source, "CodeValue", None) or getattr(source, "LongCodeValue", None) or getattr(source, "URNCodeValue", None))
                if not has_code_value:
                    add(issues, "CHANNEL_SOURCE_CODE_VALUE_MISSING", location + ".ChannelSourceSequence", "Code Sequence Macro requires Code Value or an alternative code-value attribute.")
                if not getattr(source, "CodingSchemeDesignator", None):
                    add(issues, "CHANNEL_SOURCE_CODING_SCHEME_MISSING", location + ".ChannelSourceSequence", "Code Sequence Macro Coding Scheme Designator is absent.")
                if not getattr(source, "CodeMeaning", None):
                    add(issues, "CHANNEL_SOURCE_CODE_MEANING_MISSING", location + ".ChannelSourceSequence", "Code Sequence Macro Code Meaning is absent.")

            time_skew = getattr(definition, "ChannelTimeSkew", None)
            sample_skew = getattr(definition, "ChannelSampleSkew", None)
            has_time_skew = time_skew is not None and str(time_skew).strip() != ""
            has_sample_skew = sample_skew is not None and str(sample_skew).strip() != ""
            if not has_time_skew and not has_sample_skew:
                add(issues, "CHANNEL_SKEW_MISSING", location, "At least one non-empty Channel Time Skew or Channel Sample Skew is required; each is Type 1C conditional on absence of the other.")

            sensitivity = getattr(definition, "ChannelSensitivity", None)
            if sensitivity is not None and str(sensitivity).strip() != "":
                units = getattr(definition, "ChannelSensitivityUnitsSequence", None)
                if not units:
                    add(issues, "CHANNEL_SENSITIVITY_UNITS_MISSING", location + ".ChannelSensitivityUnitsSequence", "Required when Channel Sensitivity is present.")
                elif len(units) != 1:
                    add(issues, "CHANNEL_SENSITIVITY_UNITS_CARDINALITY_INVALID", location + ".ChannelSensitivityUnitsSequence", "Exactly one coded units item is required.")
                correction = getattr(definition, "ChannelSensitivityCorrectionFactor", None)
                if correction is None or str(correction).strip() == "":
                    add(issues, "CHANNEL_SENSITIVITY_CORRECTION_FACTOR_MISSING", location + ".ChannelSensitivityCorrectionFactor", "Required and non-empty when Channel Sensitivity is present.")
                baseline = getattr(definition, "ChannelBaseline", None)
                if baseline is None or str(baseline).strip() == "":
                    add(issues, "CHANNEL_BASELINE_MISSING", location + ".ChannelBaseline", "Required and non-empty when Channel Sensitivity is present.")

        if str(getattr(dataset, "AcquisitionTimeSynchronized", "")) == "Y" and not hasattr(group, "MultiplexGroupTimeOffset"):
            add(issues, "MULTIPLEX_GROUP_TIME_OFFSET_MISSING", prefix + ".MultiplexGroupTimeOffset", "Required when Acquisition Time Synchronized is Y.")

    return {
        "file": path.name,
        "sop_class_uid": str(getattr(dataset, "SOPClassUID", "")),
        "issue_codes": [issue["code"] for issue in issues],
        "issues": issues,
    }


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: pydicom_iod_preflight.py <file.dcm>")
    path = pathlib.Path(sys.argv[1])
    result = inspect(path)
    print(json.dumps({
        "validator": "cardiosignal-ps3.10-waveform-core-preflight/0.1.0",
        "scope": "PS3.10 required File Meta + PS3.3 C.10.9 core Type 1/1C checks; not full IOD validation",
        "pydicom_version": pydicom.__version__,
        **result,
    }, separators=(",", ":")))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("preflight failed: " + type(exc).__name__ + ": " + str(exc), file=sys.stderr)
        raise SystemExit(2)
