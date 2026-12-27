# DICOM Channel Status disposition — protocol v1.0

**Contract:** `cardiosignal.dicom-channel-status-assessment/1.0`  
**Policy:** `dicom-waveform-channel-status-policy/1.0.0`  
**Scope:** Part 10 adapter channel-level assessment after Phase 3 decoding.  
**Normative baseline:** DICOM PS3.3 2026e, C.10.9, Waveform Module.

## 1. Normative attribute facts

Channel Status (003A,0205) is a Type 3 attribute in the Waveform Module, VR CS, with one or more values. DICOM defines the terms `OK`, `TEST DATA`, `DISCONNECTED`, `QUESTIONABLE`, `INVALID`, `UNCALIBRATED` and `UNZEROED`. The Standard states that the precise location of a status change may be noted in an Annotation.

Normative source: [DICOM PS3.3 2026e C.10.9 — Waveform Module](https://dicom.nema.org/Medical/dicom/current/output/chtml/part03/sect_C.10.9.html), Channel Definition Sequence, Channel Status (003A,0205).

## 2. Separation of concerns

This policy is applied by the Part 10 adapter after the existing Phase 3 decoder has reconstructed raw samples and attempted its existing DICOM metadata-based physical conversion. It does not alter the Phase 3 decoder or parser.

The following remain separate:
- raw integer samples and padding mask;
- numerical physical-unit conversion from DICOM sensitivity/unit/correction/baseline metadata;
- Channel Status interpretation and channel disposition;
- independent physical calibration traceability;
- IOD conformance and clinical signal-quality evaluation.

A conversion result with status `converted_from_dicom_channel_calibration_metadata` is a software conversion using file metadata. It is not an independent test of an ADC, amplifier, reference instrument, uncertainty budget or calibration certificate. DICOM PS3.3 C.10.9.1.4.2 describes Channel Sensitivity as nominal LSB quantity and Channel Sensitivity Correction Factor as the ratio of actual calibrated value to nominal sensitivity; the Channel Status flag `UNCALIBRATED` must therefore remain visible even if the file also contains conversion metadata.

## 3. Platform disposition policy

The table below is a conservative CardioSignal data-handling policy, not a new DICOM-defined meaning and not a clinical eligibility classifier.

| Reported status | Channel disposition | Metrology disposition |
|---|---|---|
| Attribute absent | NOT_ASSESSED | Based on conversion metadata only, or NOT_ESTABLISHED |
| OK | STATUS_OK_ONLY | DICOM_METADATA_CONVERSION_ONLY when conversion metadata are complete |
| TEST DATA | EXCLUDE_TEST_DATA | NOT_ASSESSED_FOR_CHANNEL_DISPOSITION |
| DISCONNECTED | EXCLUDE_CHANNEL | NOT_ASSESSED_FOR_CHANNEL_DISPOSITION |
| QUESTIONABLE | REQUIRES_REVIEW | REQUIRES_REVIEW |
| INVALID | REJECT_CHANNEL | NOT_ASSESSED_FOR_CHANNEL_DISPOSITION |
| UNCALIBRATED | REQUIRES_REVIEW | UNCALIBRATED_REPORTED |
| UNZEROED | REQUIRES_REVIEW | UNZEROED_REPORTED |
| Unknown term | REQUIRES_REVIEW | REQUIRES_REVIEW |
| Empty value or zero multiplicity | REQUIRES_REVIEW | REQUIRES_REVIEW |

Important interpretations:
- Type 3 absence is `NOT_ASSESSED`, never implicit `OK`.
- `OK` is only the reported Channel Status. It is not a calibration PASS, metrological traceability claim, signal-quality result or clinical fitness decision.
- `UNCALIBRATED` does not erase raw samples or the numeric conversion result, but explicitly prevents treating metadata conversion as verified calibration.
- `UNZEROED` does not authorize an additional or inferred zero correction. The decoder may still apply the explicit DICOM Channel Baseline in its documented conversion formula; the resulting values must not be described as zero-verified.
- Unsupported unit conversion and incomplete physical metadata retain separate dispositions from Channel Status.

## 4. Multi-value and conflict handling

All reported values are preserved in source order. Recognized, unrecognized and duplicate terms are reported separately. No unknown term is silently mapped to a defined term.

If `OK` appears together with any non-OK or unrecognized value, status consistency is `CONFLICTING_OK_WITH_NON_OK` and channel disposition is `REQUIRES_REVIEW`, except that the higher-priority platform rules for `INVALID`, `DISCONNECTED` and `TEST DATA` remain in force.

For combinations, deterministic precedence is:
1. INVALID → REJECT_CHANNEL
2. DISCONNECTED → EXCLUDE_CHANNEL
3. TEST DATA → EXCLUDE_TEST_DATA
4. Conflicting, questionable, unrecognized, uncalibrated or unzeroed → REQUIRES_REVIEW
5. OK only → STATUS_OK_ONLY
6. Attribute absent → NOT_ASSESSED

This ordering is a conservative platform policy; it is not a claim that DICOM defines a severity ranking.

## 5. Temporal limitation

DICOM notes that the precise location of a status change may be identified in an Annotation. The current parser/adapter increment does not resolve those annotations into per-sample intervals. Consequently, any non-OK channel-level status is conservatively applied to the complete channel for disposition pending future annotation reconciliation. The original samples and metadata remain preserved; no segment is silently deleted or repaired.

## 6. Output and invariant

Each decoded channel receives an additive `channel_status_assessment` object conforming to `contracts/v1/dicom-channel-status-assessment.schema.json`.

The invariant is:
- raw samples: UNCHANGED;
- decoder physical values: UNCHANGED;
- padding mask: UNCHANGED;
- physical calibration independently verified: false.

No diagnosis, clinical acceptance, IOD conformance or device acceptance decision is produced.

## 7. Required next evidence

Before a production clinical pipeline acts on these dispositions:
1. Validate representative multivalued Channel Status encodings against independent DICOM toolchains.
2. Characterize Annotation references and exact status-change intervals where vendors emit them.
3. Obtain device-specific Conformance Statements and real authorized exports.
4. Establish task-specific signal-quality and metrology acceptance criteria through independent protocols; do not derive such thresholds from these defined terms alone.
