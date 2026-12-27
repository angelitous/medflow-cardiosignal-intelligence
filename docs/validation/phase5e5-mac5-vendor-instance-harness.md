# Phase 5E.5 — MAC 5 vendor-instance conformance harness

**Profile:** `ge-healthcare.mac5.v3.00-sp01`  
**Supported instance scope:** 12-Lead ECG Waveform Storage SOP Class  
**Manufacturer evidence:** DOC3354165 Rev. 1, pages 2, 5, 92–99  
**Assessment contract:** `cardiosignal.mac5-vendor-instance-assessment/1.0`

## 1. Purpose and evidence boundary

Phase 5E.5 adds a local, single-file assessment path for a DICOM Part 10 instance that is reported to originate from a GE HealthCare MAC 5 A4/A5/Lite running V3.00 SP01. It compares the instance with the documented 12-lead waveform profile and independently parses the same bytes with pydicom.

It does **not** authenticate a physical device. Manufacturer, model and software strings in a DICOM object are self-reported metadata and can be copied or modified. Even the optional `--attest-user-export` flag records only the operator's statement; it does not promote `actual_device_instance` to PASS.

The harness evaluates only the 12-Lead ECG Waveform Storage SOP Class because the reviewed statement provides a specific two-group 12-lead waveform profile. GE also declares General ECG Storage, but its 12-lead acquisition parameters are not extrapolated to that separate SOP Class.

## 2. Documented instance checks

The harness compares the received object with DOC3354165 Rev. 1:

- The documented 12-lead waveform has two ordered groups: ORIGINAL rhythm (10,000 samples) and DERIVED median beat (1,200 samples).
- Both groups have 12 channels, a sampling frequency of 1,000 Hz, 16 allocated bits, 16 stored bits and SS sample interpretation.
- Channel Source Sequence uses the documented SCPECG 1.3 code roster in the documented order.
- Channel sensitivity is 4.88 microvolts, using UCUM `uV` version 1.4, correction factor 1, baseline 0 and Channel Sample Skew 0.
- Selectable filter alternatives are not treated as the active settings for a specific acquisition.

Code Value, Coding Scheme Designator and Coding Scheme Version are assessed separately from Code Meaning. A Code Meaning discrepancy is reported as display metadata only and does not change code identity. The assessment preserves the manufacturer's SCPECG 1.3 coding declarations; it does not silently translate them to MDC or claim edition-independent CID 3001 conformance.

## 3. Independent parser concordance

The same file is parsed by:

1. CardioSignal's constrained DICOM Part 10 parser and waveform adapter.
2. pydicom, through `scripts/validation/vendor-instance/mac5_instance_preflight.py`.

The harness compares the whole-file SHA-256, byte length, SOP Class, Transfer Syntax, group cardinality, per-group Waveform Data SHA-256, and canonical per-channel sample SHA-256 values. The canonical sample digest encodes each decoded integer as a signed 64-bit little-endian value before hashing; the raw Waveform Data digest is compared separately.

A PASS means these bounded parser and data comparisons agree. It is not a complete DICOM IOD validation, manufacturer certification, traceable calibration, or clinical validation. The existing MDC-only Phase 5D synthetic fixture gate is deliberately not used as a universal SCPECG validator.

## 4. Privacy and chain of custody

Run the harness locally against the protected export. The CLI:

- never uploads or copies the source DICOM file;
- does not print patient name, patient ID, date of birth, accession number, serial number, station, private attributes, annotations, or waveform samples;
- does not include the source file name or path in the report;
- calculates a SHA-256 fingerprint of the received Part 10 file;
- emits a small metadata/check report to stdout, or to a new report path when `--report` is supplied.

The SHA-256 fingerprint is a stable file identifier and should still be handled as controlled provenance metadata. Do not commit the source DICOM file, generated clinical file, raw signal samples, or reports containing institution-sensitive context to GitHub.

DICOM PS3.15 confidentiality options are an institutional de-identification policy, not an ad hoc deletion of a few tags. A de-identified copy must retain only the attributes needed for the declared validation task and must not be assumed safe merely because Patient Name and Patient ID are empty. This harness deliberately runs locally so an authorized operator can preserve the protected source while sharing only a minimal assessment report.

## 5. Transfer Syntax gap

The manufacturer statement declares Implicit VR Little Endian, Explicit VR Little Endian and Explicit VR Big Endian. The current CardioSignal parser supports the first two for this profile and does not support Explicit VR Big Endian. When a Big Endian file is encountered, the independent pydicom preflight can still identify the documented device capability, while the CardioSignal parser reports its unsupported Transfer Syntax. The harness records this as a parser capability gap, not as proof that the device file is invalid.

## 6. Commands

Install the pinned validation dependency in a local Python 3 environment:

```powershell
python -m pip install --disable-pip-version-check --requirement requirements/phase5-validation.txt
```

Evaluate one locally stored export:

```powershell
node scripts/validation/vendor-instance/run-mac5-vendor-instance.mjs "D:\protected\mac5-export.dcm" --report ".\mac5-assessment.json"
```

Optionally record the operator's source attestation:

```powershell
node scripts/validation/vendor-instance/run-mac5-vendor-instance.mjs "D:\protected\mac5-export.dcm" --attest-user-export --report ".\mac5-assessment.json"
```

A user attestation remains `USER_ATTESTED_NOT_INDEPENDENTLY_VERIFIED`.

## 7. CI and non-claims

CI executes a generated **synthetic-only** two-group fixture through both parsers. This validates the harness and digest comparison, not a physical MAC 5 export. No real device instance was available during implementation, so real-device testing remains `NOT_RUN`.

The report leaves these statuses unchanged:
- actual physical device origin: `NOT_INDEPENDENTLY_VERIFIED`;
- full IOD conformance: `NOT_CLAIMED`;
- physical calibration and metrology: `NOT_ESTABLISHED`;
- clinical validation: `NOT_ESTABLISHED`.

Source references:
- [GE HealthCare MAC 5 V3.00 SP01 DICOM Conformance Statement, DOC3354165 Rev. 1](https://www.gehealthcare.com/content/dam/gehc/global/products/interoperability/interoperability-dicom/diagnostic-ecg/documents/GEHC-DICOM-Conformance_MAC5_DOC3354165_Rev1.pdf)
- [DICOM PS3.10 — Media Storage and File Format](https://dicom.nema.org/medical/dicom/current/output/pdf/part10.pdf)
- [DICOM PS3.15 — Attribute Confidentiality Profiles](https://dicom.nema.org/Medical/dicom/2026b/output/html/part15.html)
