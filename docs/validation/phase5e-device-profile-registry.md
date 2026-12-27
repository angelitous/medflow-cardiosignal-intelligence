# Phase 5E — Device profile registry and first documented capability profile

**Branch:** `feat/phase5e-device-interoperability-profile-20261227`  
**Base:** Phase 5D `6e59d06ddc8667494fb48c0eb059acdd779da61a`  
**Contract:** `cardiosignal.device-profile/2.0`  
**Profile:** `ge-healthcare.mac5.v3.00-sp01`

## 1. Scope of this increment

Phase 5E introduces a versioned device-interoperability profile contract, field-level evidence states, an immutable in-memory profile registry and one profile transcribed from the manufacturer's published DICOM Conformance Statement for GE HealthCare MAC 5 V3.00 SP01.

The new v2 contract is additive. The v1 DeviceProfile and CalibrationEvidence contracts remain unchanged. Registry matching is exact against reported manufacturer, model and software-version strings. A registry match is a documentation-profile lookup only; it does not authenticate the physical device or assert that a received file interoperates.

## 2. Manufacturer evidence recorded

The source is GE HealthCare document **DOC3354165 Rev. 1**, *MAC 5 V3.00 SP01 DICOM Conformance Statement*. It identifies MAC 5 A4, MAC 5 A5 and MAC 5 Lite under software product version V3.00 SP01 and DICOM implementation version MAC5 3.00 SP01. The profile records the source URL and relevant page numbers. The document is proprietary and its notice permits redistribution only in original form with attribution; the PDF is therefore referenced, not copied into this repository.

The statement documents the 12-Lead ECG Waveform Storage and General ECG Waveform Storage SOP Classes as Storage SCU capabilities, not SCP capabilities. It lists Implicit VR Little Endian, Explicit VR Little Endian and Explicit VR Big Endian for transmission, and states that compression is not supported.

For the 12-lead ECG waveform it describes two multiplex groups:
- ORIGINAL rhythm: 12 channels, 10,000 samples per channel, 1,000 Hz.
- DERIVED median beat: 12 channels, 1,200 samples per channel, 1,000 Hz.

Both are documented with 16 Bits Allocated, 16 Bits Stored and Sample Interpretation SS. The 12-lead source roster and coding entries are recorded exactly as published: SCPECG version 1.3, with Code Meanings I, II, III, aVR, aVL, aVF and V1–V6. Channel Sensitivity is documented as 4.88 uV, UCUM; correction factor 1; baseline 0; sample skew 0. The statement lists low-frequency filter options 0.04/0.56 Hz, high-frequency options 150/300 Hz and notch-frequency options 0/50/60 Hz. These are recorded as selectable/configurable alternatives, not as the settings active on an individual exam.

Source: [GE HealthCare MAC 5 DICOM Conformance Statement, DOC3354165 Rev. 1](https://www.gehealthcare.com/content/dam/gehc/global/products/interoperability/interoperability-dicom/diagnostic-ecg/documents/GEHC-DICOM-Conformance_MAC5_DOC3354165_Rev1.pdf), especially pages 2, 5, 37 and 92–99.

## 3. Coded lead vocabulary is preserved, not rewritten

The manufacturer statement uses the SCPECG coding scheme and version 1.3 for its Channel Source Sequence. DICOM PS3.16 2026e CID 3001 currently lists MDC terms and notes that a prior version of that Context Group used codes from the SCP-ECG vocabulary.

The Phase 5D preflight deliberately tests a small MDC subset for its synthetic canonical fixture. That subset is not a universal mapping or a complete CID 3001 validator. This profile therefore retains the manufacturer's code value, scheme designator, scheme version and meaning exactly. It does not translate SCPECG codes into MDC codes or declare them invalid.

References:
- [DICOM PS3.16 2026e CID 3001 — ECG Lead](https://dicom.nema.org/medical/dicom/current/output/chtml/part16/sect_CID_3001.html).
- [DICOM PS3.3 2026e C.10.9 — Waveform Module](https://dicom.nema.org/Medical/Dicom/current/output/chtml/part03/sect_C.10.9.html).

## 4. Units and metrology boundary

DICOM defines Channel Sensitivity as the nominal value of one least-significant bit in the specified units. The Channel Sensitivity Correction Factor expresses the ratio of actual calibrated value to nominal sensitivity. With the documented MAC 5 values, the software conversion metadata imply:

`nominal_mV_per_count = 4.88 uV/count × 0.001 mV/uV = 0.00488 mV/count`

The recorded correction factor is 1 and baseline is 0. The existing Phase 3 decoder is exercised with a clearly synthetic fixture to ensure that this documented scale is passed through the existing conversion path while raw integer samples remain available.

This is not a traceable physical calibration result. No reference simulator, calibrated instrument, calibration certificate, uncertainty budget, environmental record or measured hardware output has been supplied. The manufacturer's DICOM statement is evidence of the metadata the implementation says it emits, not an independent measurement of the analog front end or ADC. DICOM PS3.3 C.10.9.1.4.2 describes the nominal-sensitivity and correction-factor semantics.

## 5. Parser capability gap

The manufacturer statement lists Explicit VR Big Endian (UID `1.2.840.10008.1.2.2`) as supported for transmission. The current Phase 4A parser profile supports Implicit VR Little Endian, Explicit VR Little Endian and bounded Deflated Explicit VR Little Endian; it rejects Explicit VR Big Endian as outside that parser profile.

The registry records these independently:
- manufacturer support: PRESENT;
- current CardioSignal parser support: NOT_SUPPORTED.

This is an explicit interoperability gap, not an inference that GE's export is malformed. Big Endian support is not added in this increment because it requires byte-order-aware parsing of headers, values, nested sequences and waveform decoding, together with independent fixtures and regression tests.

## 6. Evidence-state and validation policy

Each field observation has:
- `PRESENT`: a value is explicitly supported by the cited evidence;
- `ABSENT`: the source establishes that the capability/field is absent;
- `UNKNOWN`: no evidence establishes a value;
- `NOT_APPLICABLE`: the field does not apply;
- `INVALID`: an observed value is invalid;
- `REQUIRES_REVIEW`: evidence exists but is insufficient or ambiguous.

The runtime validator checks evidence references, duplicate IDs, channel-roster cardinality, waveform sample encodings, stored-bit bounds, unit coding identity, and observation-state semantics. A profile cannot be marked `characterized` while actual-device, parser, decoder, physical-calibration, metrology or external-interoperability evidence is incomplete.

For this first profile the manufacturer-documentation review is PASS. Actual device instance, file integrity, parser correctness, decoder correctness, cross-parser concordance, waveform integrity and external device interoperability remain NOT_RUN. Units, physical calibration, metrology and clinical validation remain NOT_ESTABLISHED.

## 7. Synthetic integration fixture

The Phase 5E test generates a Part 10 file in memory using only the documented profile values and deterministic synthetic sample arrays. It exercises the existing Phase 4A parser and delegates waveform decoding to the unchanged Phase 3 decoder. It checks the two group structures, all 12 channel positions, SCPECG source-code preservation, UCUM sensitivity-unit metadata, raw samples, source hash and the resulting software unit conversion.

The generated object is labelled synthetic by the test and is not a device-generated MAC 5 file. It does not alter the profile's NOT_RUN or NOT_ESTABLISHED evidence statuses. The Phase 5D MDC-only IOD preflight is not run as a universal SCPECG vocabulary gate.

## 8. Explicit non-claims

- No physical MAC 5 device has been accessed.
- No device-generated MAC 5 Part 10 instance has been tested.
- No vendor-to-CardioSignal external parser concordance has been established for a MAC 5 export.
- Explicit VR Big Endian remains unsupported by the current parser.
- No physical calibration traceability or measurement uncertainty has been established.
- No clinical signal-quality or diagnostic performance validation has been performed.
- No support for other GE device families, models, software versions or configurations is implied.

## 9. Channel status remains a separate quality/metrology signal

DICOM defines channel status values including TEST DATA, DISCONNECTED, QUESTIONABLE, INVALID, UNCALIBRATED and UNZEROED. The current decoder preserves Channel Status in channel metadata; this Phase 5E increment does not reinterpret those states as a hardware acceptance or calibration result. Before accepting real device exports, an explicit policy must distinguish numeric conversion from the metrological disposition of channels flagged UNCALIBRATED, UNZEROED, QUESTIONABLE, INVALID or DISCONNECTED. The profile records Channel Status as UNKNOWN because the manufacturer statement used for this profile does not establish a fixed per-acquisition status value.
