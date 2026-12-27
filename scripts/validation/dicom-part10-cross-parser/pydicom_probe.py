#!/usr/bin/env python3
"""Independent pydicom oracle for synthetic DICOM ECG waveform fixtures.

Exports structural metadata, raw Waveform Data hashes and integer sample
matrices only. Patient identifiers are never copied to the report.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import sys
import warnings

import numpy as np
import pydicom
from pydicom import dcmread
from pydicom.waveforms import multiplex_array

EXPECTED_PYDICOM_VERSION = "3.0.2"


def optional_number(item, name):
    value = getattr(item, name, None)
    return None if value is None else float(value)


def inspect_file(entry: dict) -> dict:
    path = pathlib.Path(entry["path"])
    with warnings.catch_warnings(record=True) as captured:
        warnings.simplefilter("always")
        dataset = dcmread(str(path), force=False)

    if not hasattr(dataset, "WaveformSequence"):
        raise ValueError("pydicom did not expose WaveformSequence")

    file_meta = dataset.file_meta
    groups = []
    for index, group in enumerate(dataset.WaveformSequence):
        raw_value = bytes(group.WaveformData)
        matrix = multiplex_array(dataset, index, as_raw=True)
        samples_by_sample = [[int(value) for value in row] for row in matrix.tolist()]
        channels = []
        for definition in group.ChannelDefinitionSequence:
            units = getattr(definition, "ChannelSensitivityUnitsSequence", None)
            unit = units[0] if units else None
            channels.append({
                "bits_stored": int(definition.WaveformBitsStored),
                "channel_number": optional_number(definition, "WaveformChannelNumber"),
                "channel_label": getattr(definition, "ChannelLabel", None),
                "sensitivity": optional_number(definition, "ChannelSensitivity"),
                "sensitivity_correction_factor": optional_number(definition, "ChannelSensitivityCorrectionFactor"),
                "baseline": optional_number(definition, "ChannelBaseline"),
                "channel_time_skew": optional_number(definition, "ChannelTimeSkew"),
                "channel_sample_skew": optional_number(definition, "ChannelSampleSkew"),
                "sensitivity_units": None if unit is None else {
                    "code_value": getattr(unit, "CodeValue", None),
                    "coding_scheme_designator": getattr(unit, "CodingSchemeDesignator", None),
                    "code_meaning": getattr(unit, "CodeMeaning", None),
                },
            })
        groups.append({
            "index": index,
            "number_of_channels": int(group.NumberOfWaveformChannels),
            "number_of_samples": int(group.NumberOfWaveformSamples),
            "sampling_frequency_hz": float(group.SamplingFrequency),
            "bits_allocated": int(group.WaveformBitsAllocated),
            "bits_stored": (int(group.ChannelDefinitionSequence[0].WaveformBitsStored)
                            if len({int(item.WaveformBitsStored) for item in group.ChannelDefinitionSequence}) == 1
                            else None),
            "bits_stored_by_channel": [int(item.WaveformBitsStored) for item in group.ChannelDefinitionSequence],
            "sample_interpretation": str(group.WaveformSampleInterpretation),
            "waveform_originality": str(getattr(group, "WaveformOriginality", "unknown")),
            "waveform_data_byte_length": len(raw_value),
            "waveform_data_sha256": hashlib.sha256(raw_value).hexdigest(),
            "samples_by_sample": samples_by_sample,
            "channels": channels,
        })

    return {
        "id": entry["id"],
        "sop_class_uid": str(dataset.SOPClassUID),
        "sop_instance_uid": str(dataset.SOPInstanceUID),
        "transfer_syntax_uid": str(file_meta.TransferSyntaxUID),
        "groups": groups,
        "warning_count": len(captured),
        "warnings": [str(item.message) for item in captured],
    }


def main() -> int:
    if pydicom.__version__ != EXPECTED_PYDICOM_VERSION:
        raise RuntimeError(
            f"Expected pydicom {EXPECTED_PYDICOM_VERSION}; found {pydicom.__version__}"
        )
    if len(sys.argv) != 2:
        raise SystemExit("Usage: pydicom_probe.py <manifest.json>")

    manifest = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    results = [inspect_file(entry) for entry in manifest["files"]]
    print(json.dumps({
        "pydicom_version": pydicom.__version__,
        "numpy_version": np.__version__,
        "files": results,
    }, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"pydicom probe failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        raise SystemExit(2)
