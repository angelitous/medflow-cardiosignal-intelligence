#!/usr/bin/env python3
"""SOP-Class-aware mandatory module and ECG Waveform constraint preflight.

This validator checks the mandatory Type 1/Type 2 elements and the explicit
ECG SOP Class constraints used by the Phase 5C synthetic corpus. It is not a
replacement for an edition-matched, complete DICOM IOD validator.
"""
from __future__ import annotations

import json
import pathlib
import sys

import pydicom
from pydicom.uid import UID

SOP_CLASS_UIDS = {
    "12-lead": "1.2.840.10008.5.1.4.1.1.9.1.1",
    "general": "1.2.840.10008.5.1.4.1.1.9.1.2",
    "ambulatory": "1.2.840.10008.5.1.4.1.1.9.1.3",
    "general-32-bit": "1.2.840.10008.5.1.4.1.1.9.1.4",
}

PROFILES = {
    SOP_CLASS_UIDS["12-lead"]: {
        "name": "12-Lead ECG IOD",
        "groups": (1, 5),
        "channels": (1, 13),
        "total_channels": 13,
        "samples_max": 16384,
        "frequency": (200, 1000),
        "sample_interpretations": {"SS"},
        "acquisition_context": "required_tid_3401",
        "enhanced_equipment": False,
    },
    SOP_CLASS_UIDS["general"]: {
        "name": "General ECG IOD",
        "groups": (1, 4),
        "channels": (1, 24),
        "total_channels": 24,
        "samples_max": None,
        "frequency": (200, 1000),
        "sample_interpretations": {"SS"},
        "acquisition_context": "required",
        "enhanced_equipment": False,
    },
    SOP_CLASS_UIDS["ambulatory"]: {
        "name": "Ambulatory ECG IOD",
        "groups": (1, 1),
        "channels": (1, 12),
        "total_channels": 12,
        "samples_max": None,
        "frequency": (50, 1000),
        "sample_interpretations": {"SB", "SS"},
        "acquisition_context": "user_option",
        "enhanced_equipment": False,
    },
    SOP_CLASS_UIDS["general-32-bit"]: {
        "name": "General 32-bit ECG IOD",
        "groups": (1, 4),
        "channels": (1, 24),
        "total_channels": 24,
        "samples_max": None,
        "frequency": None,
        "sample_interpretations": {"SS", "SL"},
        "acquisition_context": "required",
        "enhanced_equipment": True,
    },
}

# Exact CID 3001 entries used by the canonical 12-lead fixture and the
# narrower single-channel fixtures. CID 3001 is extensible; this is not
# represented as a complete implementation of the entire context group.
CID_3001_TEST_CODES = {
    ("MDC", "2:1"): "Lead I",
    ("MDC", "2:2"): "Lead II",
    ("MDC", "2:61"): "Lead III",
    ("MDC", "2:62"): "aVR, augmented voltage, right",
    ("MDC", "2:63"): "aVL, augmented voltage, left",
    ("MDC", "2:64"): "aVF, augmented voltage, foot",
    ("MDC", "2:3"): "Lead V1",
    ("MDC", "2:4"): "Lead V2",
    ("MDC", "2:5"): "Lead V3",
    ("MDC", "2:6"): "Lead V4",
    ("MDC", "2:7"): "Lead V5",
    ("MDC", "2:8"): "Lead V6",
}

def add(issues, code, location, detail):
    issues.append({"code": code, "location": location, "detail": detail})

def has_element(dataset, keyword):
    try:
        return dataset.data_element(keyword) is not None
    except Exception:
        return False

def nonempty(dataset, keyword):
    if not has_element(dataset, keyword):
        return False
    value = dataset.get(keyword)
    if value is None:
        return False
    if isinstance(value, (bytes, bytearray, memoryview)):
        return len(value) > 0
    return str(value).strip() != ""

def require_present(dataset, keyword, code, issues, location, type1=False):
    if not has_element(dataset, keyword):
        add(issues, code, location + "." + keyword,
            ("Required Type 1 attribute is absent or empty." if type1
             else "Required Type 2 attribute is absent."))
    elif type1 and not nonempty(dataset, keyword):
        add(issues, code, location + "." + keyword,
            "Required Type 1 attribute is present but has an empty value.")

def inspect(path: pathlib.Path):
    ds = pydicom.dcmread(str(path), force=False)
    issues = []
    sop_class_uid = str(getattr(ds, "SOPClassUID", ""))
    profile = PROFILES.get(sop_class_uid)
    if profile is None:
        add(issues, "UNSUPPORTED_SOP_CLASS", "DataSet.SOPClassUID",
            "The SOP Class UID is not one of the four supported ECG Waveform Storage classes.")
        return {"file": path.name, "sop_class_uid": sop_class_uid,
                "sop_class_name": None, "issue_codes": [i["code"] for i in issues],
                "issues": issues}

    # PS3.10 File Meta Information Type 1 elements and identity consistency.
    meta = ds.file_meta
    for keyword, code in [
        ("FileMetaInformationGroupLength", "FILE_META_GROUP_LENGTH_MISSING"),
        ("FileMetaInformationVersion", "FILE_META_VERSION_MISSING"),
        ("MediaStorageSOPClassUID", "MEDIA_STORAGE_SOP_CLASS_UID_MISSING"),
        ("MediaStorageSOPInstanceUID", "MEDIA_STORAGE_SOP_INSTANCE_UID_MISSING"),
        ("TransferSyntaxUID", "TRANSFER_SYNTAX_UID_MISSING"),
        ("ImplementationClassUID", "IMPLEMENTATION_CLASS_UID_MISSING"),
    ]:
        require_present(meta, keyword, code, issues, "FileMetaInformation", type1=True)

    if nonempty(meta, "MediaStorageSOPClassUID") and str(meta.MediaStorageSOPClassUID) != sop_class_uid:
        add(issues, "FILE_META_SOP_CLASS_MISMATCH", "FileMetaInformation.MediaStorageSOPClassUID",
            "File Meta SOP Class UID differs from the Data Set SOP Class UID.")
    if nonempty(meta, "MediaStorageSOPInstanceUID") and str(meta.MediaStorageSOPInstanceUID) != str(getattr(ds, "SOPInstanceUID", "")):
        add(issues, "FILE_META_SOP_INSTANCE_MISMATCH", "FileMetaInformation.MediaStorageSOPInstanceUID",
            "File Meta SOP Instance UID differs from the Data Set SOP Instance UID.")

    # SOP Common Module (C.12.1).
    for keyword in ("SOPClassUID", "SOPInstanceUID"):
        require_present(ds, keyword, "SOP_COMMON_" + keyword.upper() + "_MISSING",
                        issues, "SOPCommon", type1=True)
    if nonempty(ds, "SOPClassUID") and not UID(str(ds.SOPClassUID)).is_valid:
        add(issues, "SOP_CLASS_UID_INVALID", "SOPCommon.SOPClassUID", "SOP Class UID is not a valid DICOM UID.")
    if nonempty(ds, "SOPInstanceUID") and not UID(str(ds.SOPInstanceUID)).is_valid:
        add(issues, "SOP_INSTANCE_UID_INVALID", "SOPCommon.SOPInstanceUID", "SOP Instance UID is not a valid DICOM UID.")

    # Patient Module (C.7.1.1): four Type 2 attributes. Empty values are valid.
    for keyword in ("PatientName", "PatientID", "PatientBirthDate", "PatientSex"):
        require_present(ds, keyword, "PATIENT_" + keyword.upper() + "_MISSING",
                        issues, "Patient", type1=False)

    # General Study Module (C.7.2.1).
    require_present(ds, "StudyInstanceUID", "STUDY_INSTANCE_UID_MISSING",
                    issues, "GeneralStudy", type1=True)
    for keyword in ("StudyDate", "StudyTime", "ReferringPhysicianName", "StudyID", "AccessionNumber"):
        require_present(ds, keyword, "STUDY_" + keyword.upper() + "_MISSING",
                        issues, "GeneralStudy", type1=False)

    # General Series Module (C.7.3.1).
    if str(getattr(ds, "Modality", "")) != "ECG":
        add(issues, "ECG_MODALITY_INVALID", "GeneralSeries.Modality",
            "ECG Waveform Storage IOD requires Modality ECG.")
    require_present(ds, "SeriesInstanceUID", "SERIES_INSTANCE_UID_MISSING",
                    issues, "GeneralSeries", type1=True)
    require_present(ds, "SeriesNumber", "SERIES_NUMBER_MISSING",
                    issues, "GeneralSeries", type1=False)

    # General Equipment (C.7.5.1), overridden by Enhanced General Equipment
    # (C.7.5.2) for General 32-bit ECG.
    require_present(ds, "Manufacturer", "MANUFACTURER_MISSING",
                    issues, "GeneralEquipment", type1=profile["enhanced_equipment"])
    if profile["enhanced_equipment"]:
        for keyword in ("ManufacturerModelName", "DeviceSerialNumber", "SoftwareVersions"):
            require_present(ds, keyword, "ENHANCED_EQUIPMENT_" + keyword.upper() + "_MISSING",
                            issues, "EnhancedGeneralEquipment", type1=True)

    # Waveform Identification Module (C.10.8).
    for keyword in ("InstanceNumber", "ContentDate", "ContentTime", "AcquisitionDateTime"):
        require_present(ds, keyword, "WAVEFORM_IDENTIFICATION_" + keyword.upper() + "_MISSING",
                        issues, "WaveformIdentification", type1=True)

    # Acquisition Context module (C.7.6.14): Type 2 sequence when mandated.
    context_requirement = profile["acquisition_context"]
    context = getattr(ds, "AcquisitionContextSequence", None)
    if context_requirement.startswith("required") and not has_element(ds, "AcquisitionContextSequence"):
        add(issues, "ACQUISITION_CONTEXT_SEQUENCE_MISSING", "AcquisitionContext.AcquisitionContextSequence",
            "The selected IOD requires the Type 2 Acquisition Context Sequence.")
    if context_requirement == "required_tid_3401":
        lead_system_found = False
        for item_index, content_item in enumerate(context or []):
            names = getattr(content_item, "ConceptNameCodeSequence", None) or []
            values = getattr(content_item, "ConceptCodeSequence", None) or []
            if (str(getattr(content_item, "ValueType", "")) == "CODE"
                    and len(names) == 1 and len(values) == 1
                    and str(getattr(names[0], "CodeValue", "")) == "10:11264"
                    and str(getattr(names[0], "CodingSchemeDesignator", "")) == "MDC"
                    and str(getattr(values[0], "CodeValue", "")) == "10:11265"
                    and str(getattr(values[0], "CodingSchemeDesignator", "")) == "MDC"):
                lead_system_found = True
        if not lead_system_found:
            add(issues, "TID_3401_LEAD_SYSTEM_CONTEXT_MISSING",
                "AcquisitionContext.AcquisitionContextSequence",
                "The 12-Lead fixture must encode TID 3401 Lead System as standard 12-lead positions.")

    # ECG IOD specialization constraints and mandatory Waveform Module.
    waveforms = getattr(ds, "WaveformSequence", None)
    if not waveforms:
        add(issues, "WAVEFORM_SEQUENCE_MISSING", "Waveform.WaveformSequence",
            "Required Type 1 Waveform Sequence is absent or empty.")
        return {"file": path.name, "sop_class_uid": sop_class_uid,
                "sop_class_name": profile["name"], "issue_codes": [i["code"] for i in issues],
                "issues": issues}

    min_groups, max_groups = profile["groups"]
    if not (min_groups <= len(waveforms) <= max_groups):
        add(issues, "WAVEFORM_GROUP_COUNT_INVALID", "Waveform.WaveformSequence",
            "The multiplex group count is outside the selected SOP Class limits.")

    total_channels = 0
    channel_source_details = []
    for group_index, group in enumerate(waveforms):
        loc = "Waveform.WaveformSequence[" + str(group_index) + "]"
        originality = getattr(group, "WaveformOriginality", None)
        if originality not in ("ORIGINAL", "DERIVED"):
            add(issues, "WAVEFORM_ORIGINALITY_INVALID", loc + ".WaveformOriginality",
                "Required Type 1 value must be ORIGINAL or DERIVED.")
        for keyword in ("NumberOfWaveformChannels", "NumberOfWaveformSamples",
                        "SamplingFrequency", "WaveformBitsAllocated",
                        "WaveformSampleInterpretation", "WaveformData"):
            require_present(group, keyword, "WAVEFORM_" + keyword.upper() + "_MISSING",
                            issues, loc, type1=True)

        channels = int(getattr(group, "NumberOfWaveformChannels", 0) or 0)
        samples = int(getattr(group, "NumberOfWaveformSamples", 0) or 0)
        frequency = float(getattr(group, "SamplingFrequency", 0) or 0)
        interpretation = str(getattr(group, "WaveformSampleInterpretation", ""))
        total_channels += channels

        ch_min, ch_max = profile["channels"]
        if not (ch_min <= channels <= ch_max):
            add(issues, "WAVEFORM_CHANNEL_COUNT_INVALID", loc + ".NumberOfWaveformChannels",
                "Channel count is outside the selected SOP Class limits.")
        if profile["samples_max"] is not None and samples > profile["samples_max"]:
            add(issues, "WAVEFORM_SAMPLE_COUNT_INVALID", loc + ".NumberOfWaveformSamples",
                "Sample count exceeds the selected SOP Class maximum.")
        if profile["frequency"] is not None:
            low, high = profile["frequency"]
            if not (low <= frequency <= high):
                add(issues, "WAVEFORM_SAMPLING_FREQUENCY_INVALID", loc + ".SamplingFrequency",
                    "Sampling Frequency is outside the selected SOP Class range.")
        elif frequency <= 0:
            add(issues, "WAVEFORM_SAMPLING_FREQUENCY_INVALID", loc + ".SamplingFrequency",
                "Sampling Frequency must be positive.")
        if interpretation not in profile["sample_interpretations"]:
            add(issues, "WAVEFORM_SAMPLE_INTERPRETATION_INVALID", loc + ".WaveformSampleInterpretation",
                "Sample Interpretation is not permitted by the selected SOP Class.")
        if sop_class_uid == SOP_CLASS_UIDS["general-32-bit"] and interpretation == "SL" and int(getattr(group, "WaveformBitsAllocated", 0)) != 32:
            add(issues, "GENERAL_32_BIT_ALLOCATED_WIDTH_INVALID", loc + ".WaveformBitsAllocated",
                "SL Waveform Sample Interpretation requires 32 allocated bits.")

        definitions = getattr(group, "ChannelDefinitionSequence", None) or []
        if len(definitions) != channels:
            add(issues, "CHANNEL_DEFINITION_CARDINALITY_INVALID", loc + ".ChannelDefinitionSequence",
                "Channel Definition Sequence item count must equal Number of Waveform Channels.")
        for channel_index, definition in enumerate(definitions):
            chloc = loc + ".ChannelDefinitionSequence[" + str(channel_index) + "]"
            bits_stored = getattr(definition, "WaveformBitsStored", None)
            bits_allocated = int(getattr(group, "WaveformBitsAllocated", 0) or 0)
            if bits_stored is None or not (1 <= int(bits_stored) <= bits_allocated):
                add(issues, "WAVEFORM_BITS_STORED_INVALID", chloc + ".WaveformBitsStored",
                    "Each channel requires Waveform Bits Stored within 1..Waveform Bits Allocated.")
            sources = getattr(definition, "ChannelSourceSequence", None) or []
            if len(sources) != 1:
                add(issues, "CHANNEL_SOURCE_SEQUENCE_INVALID", chloc + ".ChannelSourceSequence",
                    "Each channel requires exactly one Channel Source code item.")
            else:
                source = sources[0]
                code = (str(getattr(source, "CodingSchemeDesignator", "")),
                        str(getattr(source, "CodeValue", "")),
                        str(getattr(source, "CodeMeaning", "")))
                channel_source_details.append({
                    "channel_index": channel_index,
                    "coding_scheme": code[0],
                    "code_value": code[1],
                    "code_meaning": code[2],
                })
                expected_meaning = CID_3001_TEST_CODES.get((code[0], code[1]))
                if expected_meaning is None:
                    add(issues, "CHANNEL_SOURCE_NOT_IN_CID_3001_TEST_SUBSET",
                        chloc + ".ChannelSourceSequence",
                        "The fixture Channel Source is outside the explicitly tested CID 3001 subset.")
                elif code[2] != expected_meaning:
                    add(issues, "CHANNEL_SOURCE_CODE_MEANING_MISMATCH",
                        chloc + ".ChannelSourceSequence",
                        "Code Meaning does not match the selected CID 3001 coding scheme and Code Value.")
            has_time_skew = has_element(definition, "ChannelTimeSkew") and str(getattr(definition, "ChannelTimeSkew", "")).strip() != ""
            has_sample_skew = has_element(definition, "ChannelSampleSkew") and str(getattr(definition, "ChannelSampleSkew", "")).strip() != ""
            if not has_time_skew and not has_sample_skew:
                add(issues, "CHANNEL_SKEW_MISSING", chloc,
                    "At least one of Channel Time Skew or Channel Sample Skew is required.")
            if nonempty(definition, "ChannelSensitivity"):
                if not getattr(definition, "ChannelSensitivityUnitsSequence", None):
                    add(issues, "CHANNEL_SENSITIVITY_UNITS_MISSING", chloc + ".ChannelSensitivityUnitsSequence",
                        "Required when Channel Sensitivity is present.")
                if not nonempty(definition, "ChannelSensitivityCorrectionFactor"):
                    add(issues, "CHANNEL_SENSITIVITY_CORRECTION_FACTOR_MISSING", chloc + ".ChannelSensitivityCorrectionFactor",
                        "Required when Channel Sensitivity is present.")
                if not nonempty(definition, "ChannelBaseline"):
                    add(issues, "CHANNEL_BASELINE_MISSING", chloc + ".ChannelBaseline",
                        "Required when Channel Sensitivity is present.")

        if str(getattr(ds, "AcquisitionTimeSynchronized", "")) == "Y" and not has_element(group, "MultiplexGroupTimeOffset"):
            add(issues, "MULTIPLEX_GROUP_TIME_OFFSET_MISSING", loc + ".MultiplexGroupTimeOffset",
                "Required when Acquisition Time Synchronized is Y.")

    if total_channels > profile["total_channels"]:
        add(issues, "TOTAL_WAVEFORM_CHANNEL_COUNT_INVALID", "Waveform.WaveformSequence",
            "Total channel count exceeds the selected SOP Class limit.")

    return {
        "file": path.name,
        "sop_class_uid": sop_class_uid,
        "sop_class_name": profile["name"],
        "issue_codes": [issue["code"] for issue in issues],
        "issues": issues,
        "channel_source_details": channel_source_details,
    }

def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: sop_class_iod_preflight.py <file.dcm>")
    path = pathlib.Path(sys.argv[1])
    result = inspect(path)
    print(json.dumps({
        "validator": "cardiosignal-ecg-sop-class-iod-preflight/0.1.0",
        "scope": "SOP-Class-specific required modules, Type 1/2 presence and selected ECG constraints; not a full DICOM standard validator",
        "pydicom_version": pydicom.__version__,
        **result,
    }, separators=(",", ":")))

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("SOP Class IOD preflight failed: " + type(exc).__name__ + ": " + str(exc), file=sys.stderr)
        raise SystemExit(2)
