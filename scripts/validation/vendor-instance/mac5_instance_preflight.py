#!/usr/bin/env python3
"""Independent pydicom preflight for the documented GE MAC 5 12-lead profile.

The output is deliberately de-identified: no patient attributes, serial numbers,
dates, accession numbers, private values, raw samples, or file names are emitted.
This is not a complete DICOM IOD validator.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import struct
import sys

import pydicom

PROFILE_ID = "ge-healthcare.mac5.v3.00-sp01"
EXPECTED_SOP_CLASS = "1.2.840.10008.5.1.4.1.1.9.1.1"
EXPECTED_TS = {
    "1.2.840.10008.1.2",
    "1.2.840.10008.1.2.1",
    "1.2.840.10008.1.2.2",
}
EXPECTED_MODELS = {"MAC 5 A4", "MAC 5 A5", "MAC 5 Lite"}
EXPECTED_MANUFACTURER = "GE HealthCare"
EXPECTED_SOFTWARE = "V3.00 SP01"
CHANNELS = [
    ("5.6.3-9-1", "I"), ("5.6.3-9-2", "II"), ("5.6.3-9-61", "III"),
    ("5.6.3-9-62", "aVR"), ("5.6.3-9-63", "aVL"), ("5.6.3-9-64", "aVF"),
    ("5.6.3-9-3", "V1"), ("5.6.3-9-4", "V2"), ("5.6.3-9-5", "V3"),
    ("5.6.3-9-6", "V4"), ("5.6.3-9-7", "V5"), ("5.6.3-9-8", "V6"),
]
EXPECTED_GROUPS = [
    {"originality": "ORIGINAL", "samples": 10000},
    {"originality": "DERIVED", "samples": 1200},
]

def add(checks, code, passed, location):
    checks.append({
        "code": code,
        "status": "PASS" if passed else "FAIL",
        "location": location,
    })

def as_string(value):
    if value is None:
        return ""
    return str(value)

def code_item(sequence):
    values = sequence or []
    if len(values) != 1:
        return None
    return values[0]

def canonical_sample_hashes(raw, channels, samples, big_endian):
    endian = ">" if big_endian else "<"
    unpacker = struct.Struct(endian + "h")
    if len(raw) != channels * samples * unpacker.size:
        raise ValueError("waveform byte count does not match declared sample dimensions")
    channel_hashers = [hashlib.sha256() for _ in range(channels)]
    offset = 0
    for _sample in range(samples):
        for channel_index in range(channels):
            value = unpacker.unpack_from(raw, offset)[0]
            channel_hashers[channel_index].update(struct.pack("<q", value))
            offset += unpacker.size
    return [hasher.hexdigest() for hasher in channel_hashers]

def inspect(path):
    raw_file = path.read_bytes()
    source = {
        "byte_length": len(raw_file),
        "sha256": hashlib.sha256(raw_file).hexdigest(),
    }
    ds = pydicom.dcmread(str(path), force=False)
    checks = []

    file_meta = getattr(ds, "file_meta", None)
    required_meta = [
        "FileMetaInformationVersion",
        "MediaStorageSOPClassUID",
        "MediaStorageSOPInstanceUID",
        "TransferSyntaxUID",
        "ImplementationClassUID",
    ]
    for keyword in required_meta:
        add(checks, "FILE_META_" + keyword.upper() + "_PRESENT",
            file_meta is not None and getattr(file_meta, keyword, None) is not None,
            "FileMetaInformation." + keyword)

    sop_class = as_string(getattr(ds, "SOPClassUID", ""))
    transfer_syntax = as_string(getattr(file_meta, "TransferSyntaxUID", ""))
    meta_class = as_string(getattr(file_meta, "MediaStorageSOPClassUID", ""))
    meta_instance = as_string(getattr(file_meta, "MediaStorageSOPInstanceUID", ""))
    dataset_instance = as_string(getattr(ds, "SOPInstanceUID", ""))

    if sop_class != EXPECTED_SOP_CLASS:
        return {
            "validator": "cardiosignal-mac5-pydicom-preflight/1.0",
            "pydicom_version": pydicom.__version__,
            "profile_id": PROFILE_ID,
            "status": "OUTSIDE_PROFILE_SCOPE",
            "source": source,
            "dataset": {"sop_class_uid": sop_class},
            "file_meta": {"transfer_syntax_uid": transfer_syntax},
            "checks": checks,
            "waveform_groups": [],
        }

    add(checks, "FILE_META_SOP_CLASS_MATCHES_DATASET", meta_class == sop_class,
        "FileMetaInformation.MediaStorageSOPClassUID")
    add(checks, "FILE_META_SOP_INSTANCE_MATCHES_DATASET",
        bool(meta_instance) and meta_instance == dataset_instance,
        "FileMetaInformation.MediaStorageSOPInstanceUID")
    add(checks, "MANUFACTURER_EXACT_MATCH",
        as_string(getattr(ds, "Manufacturer", "")) == EXPECTED_MANUFACTURER,
        "DataSet.Manufacturer")
    add(checks, "MODEL_EXACT_MATCH",
        as_string(getattr(ds, "ManufacturerModelName", "")) in EXPECTED_MODELS,
        "DataSet.ManufacturerModelName")
    software = getattr(ds, "SoftwareVersions", [])
    if isinstance(software, str):
        software = [software]
    add(checks, "SOFTWARE_VERSION_EXACT_MATCH",
        EXPECTED_SOFTWARE in [str(value) for value in (software or [])],
        "DataSet.SoftwareVersions")
    add(checks, "MODALITY_ECG",
        as_string(getattr(ds, "Modality", "")) == "ECG",
        "DataSet.Modality")
    add(checks, "TRANSFER_SYNTAX_DECLARED_BY_MANUFACTURER",
        transfer_syntax in EXPECTED_TS,
        "FileMetaInformation.TransferSyntaxUID")

    groups = getattr(ds, "WaveformSequence", None) or []
    add(checks, "WAVEFORM_GROUP_CARDINALITY", len(groups) == 2,
        "DataSet.WaveformSequence")
    group_summaries = []
    big_endian = transfer_syntax == "1.2.840.10008.1.2.2"

    for index, group in enumerate(groups):
        expected = EXPECTED_GROUPS[index] if index < len(EXPECTED_GROUPS) else None
        location = f"DataSet.WaveformSequence[{index}]"
        originality = as_string(getattr(group, "WaveformOriginality", ""))
        channel_count = int(getattr(group, "NumberOfWaveformChannels", 0) or 0)
        sample_count = int(getattr(group, "NumberOfWaveformSamples", 0) or 0)
        frequency = float(getattr(group, "SamplingFrequency", 0) or 0)
        bits_allocated = int(getattr(group, "WaveformBitsAllocated", 0) or 0)
        interpretation = as_string(getattr(group, "WaveformSampleInterpretation", ""))

        add(checks, f"GROUP_{index}_ORIGINALITY",
            expected is not None and originality == expected["originality"],
            location + ".WaveformOriginality")
        add(checks, f"GROUP_{index}_CHANNEL_COUNT", channel_count == 12,
            location + ".NumberOfWaveformChannels")
        add(checks, f"GROUP_{index}_SAMPLE_COUNT",
            expected is not None and sample_count == expected["samples"],
            location + ".NumberOfWaveformSamples")
        add(checks, f"GROUP_{index}_SAMPLING_FREQUENCY", frequency == 1000,
            location + ".SamplingFrequency")
        add(checks, f"GROUP_{index}_BITS_ALLOCATED", bits_allocated == 16,
            location + ".WaveformBitsAllocated")
        add(checks, f"GROUP_{index}_SAMPLE_INTERPRETATION", interpretation == "SS",
            location + ".WaveformSampleInterpretation")

        definitions = getattr(group, "ChannelDefinitionSequence", None) or []
        add(checks, f"GROUP_{index}_CHANNEL_DEFINITION_CARDINALITY",
            len(definitions) == 12, location + ".ChannelDefinitionSequence")
        code_identity_matches = len(definitions) == 12
        calibration_matches = len(definitions) == 12
        for channel_index, definition in enumerate(definitions):
            channel_path = location + f".ChannelDefinitionSequence[{channel_index}]"
            expected_channel = CHANNELS[channel_index] if channel_index < len(CHANNELS) else None
            channel_source = code_item(getattr(definition, "ChannelSourceSequence", None))
            code_ok = channel_source is not None and expected_channel is not None
            if code_ok:
                code_ok = (
                    as_string(getattr(channel_source, "CodeValue", "")) == expected_channel[0]
                    and as_string(getattr(channel_source, "CodingSchemeDesignator", "")) == "SCPECG"
                    and as_string(getattr(channel_source, "CodingSchemeVersion", "")) == "1.3"
                )
            code_identity_matches = code_identity_matches and code_ok
            add(checks, f"GROUP_{index}_CHANNEL_{channel_index}_SOURCE_IDENTITY",
                code_ok, channel_path + ".ChannelSourceSequence")

            units = code_item(getattr(definition, "ChannelSensitivityUnitsSequence", None))
            units_ok = units is not None and (
                as_string(getattr(units, "CodeValue", "")) == "uV"
                and as_string(getattr(units, "CodingSchemeDesignator", "")) == "UCUM"
                and as_string(getattr(units, "CodingSchemeVersion", "")) == "1.4"
            )
            sensitivity_ok = float(getattr(definition, "ChannelSensitivity", float("nan"))) == 4.88
            correction_ok = float(getattr(definition, "ChannelSensitivityCorrectionFactor", float("nan"))) == 1.0
            baseline_ok = float(getattr(definition, "ChannelBaseline", float("nan"))) == 0.0
            skew_ok = float(getattr(definition, "ChannelSampleSkew", float("nan"))) == 0.0
            calibration_matches = calibration_matches and units_ok and sensitivity_ok and correction_ok and baseline_ok and skew_ok
            add(checks, f"GROUP_{index}_CHANNEL_{channel_index}_SENSITIVITY_UNIT",
                units_ok, channel_path + ".ChannelSensitivityUnitsSequence")
            add(checks, f"GROUP_{index}_CHANNEL_{channel_index}_SENSITIVITY",
                sensitivity_ok, channel_path + ".ChannelSensitivity")
            add(checks, f"GROUP_{index}_CHANNEL_{channel_index}_CORRECTION_FACTOR",
                correction_ok, channel_path + ".ChannelSensitivityCorrectionFactor")
            add(checks, f"GROUP_{index}_CHANNEL_{channel_index}_BASELINE",
                baseline_ok, channel_path + ".ChannelBaseline")
            add(checks, f"GROUP_{index}_CHANNEL_{channel_index}_SAMPLE_SKEW",
                skew_ok, channel_path + ".ChannelSampleSkew")

        raw_waveform = bytes(getattr(group, "WaveformData", b""))
        waveform_digest = hashlib.sha256(raw_waveform).hexdigest()
        decoded_hashes = canonical_sample_hashes(raw_waveform, channel_count, sample_count, big_endian) if (
            interpretation == "SS" and bits_allocated == 16 and channel_count > 0 and sample_count > 0
            and len(raw_waveform) == channel_count * sample_count * 2
        ) else []
        group_summaries.append({
            "group_index": index,
            "originality": originality,
            "number_of_channels": channel_count,
            "number_of_samples": sample_count,
            "sampling_frequency_hz": frequency,
            "waveform_bits_allocated": bits_allocated,
            "waveform_sample_interpretation": interpretation,
            "waveform_data_byte_length": len(raw_waveform),
            "waveform_data_sha256": waveform_digest,
            "channel_source_identity_matches": code_identity_matches,
            "channel_calibration_metadata_matches": calibration_matches,
            "channel_sample_sha256": decoded_hashes,
        })

    failures = [item for item in checks if item["status"] == "FAIL"]
    return {
        "validator": "cardiosignal-mac5-pydicom-preflight/1.0",
        "pydicom_version": pydicom.__version__,
        "profile_id": PROFILE_ID,
        "status": "PROFILE_CONSISTENT" if not failures else "PROFILE_DEVIATION",
        "scope": "GE MAC 5 V3.00 SP01 12-lead documentation-profile checks and independent raw/sample digest comparison; not a full IOD validator",
        "source": source,
        "dataset": {"sop_class_uid": sop_class},
        "file_meta": {
            "transfer_syntax_uid": transfer_syntax,
            "media_storage_sop_class_matches_dataset": meta_class == sop_class,
            "media_storage_sop_instance_matches_dataset": bool(meta_instance) and meta_instance == dataset_instance,
        },
        "device_identity_matches_profile": any(item["code"] == "MANUFACTURER_EXACT_MATCH" and item["status"] == "PASS" for item in checks)
            and any(item["code"] == "MODEL_EXACT_MATCH" and item["status"] == "PASS" for item in checks)
            and any(item["code"] == "SOFTWARE_VERSION_EXACT_MATCH" and item["status"] == "PASS" for item in checks),
        "checks": checks,
        "waveform_groups": group_summaries,
        "full_iod_conformance": "NOT_CLAIMED",
    }

def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: mac5_instance_preflight.py <file.dcm>")
    path = pathlib.Path(sys.argv[1])
    if not path.is_file():
        raise SystemExit(2)
    if path.stat().st_size > 256 * 1024 * 1024:
        raise SystemExit(2)
    result = inspect(path)
    print(json.dumps(result, separators=(",", ":")))

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Never forward parser exception text; it may contain a path or PHI value.
        # Exception class and source function/line are safe engineering diagnostics.
        import traceback
        frames = traceback.extract_tb(exc.__traceback__)
        location = f"{frames[-1].name}:{frames[-1].lineno}" if frames else "unknown"
        error_code = "INDEPENDENT_PARSER_" + type(exc).__name__.upper()
        print(json.dumps({
            "status": "PREFLIGHT_FAILED",
            "error_code": error_code,
            "error_location": location,
        }))
        raise SystemExit(0)
