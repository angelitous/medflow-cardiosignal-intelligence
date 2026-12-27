# Phase 5C — ECG SOP Class Mandatory-Module Fixtures

**Branch:** `feat/phase5c-ecg-sopclass-complete-iod-fixtures-20261227`  
**Normative edition:** DICOM PS3.3, PS3.10 and PS3.16 2026e.  
**Purpose:** deterministic synthetic instances for the four ECG Waveform Storage SOP Classes supported by the constrained Part 10 parser.

## 1. Scope and evidence boundary

Phase 5C adds four positive synthetic Part 10 instances, one per supported ECG Waveform Storage SOP Class. Each instance contains the mandatory Patient, General Study, General Series, equipment, Waveform Identification, Waveform and SOP Common modules, plus Acquisition Context when the IOD module table requires it. The General 32-bit ECG instance also populates Enhanced General Equipment Type 1 attributes.

The preflight checks mandatory Type 1 and Type 2 attribute presence, selected Waveform Module core requirements and published SOP Class-specific constraints. Type 2 patient and study values are intentionally zero-length. They are present as required by the IOD but contain no synthetic patient name, patient identifier or other fabricated clinical identity.

The 12-Lead example includes the TID 3401 Lead System code item with CID 3263 value `(MDC, 10:11265)` ("Standard 12-lead positions, electrodes placed individually"). TID 3401 has no root container and the Lead System row itself is User Optional; this is an illustrative context value, not an assertion that every 12-lead instance must include that row.

These fixtures are not recordings of patients, devices or clinical events. Their waveform values are software test vectors. A positive preflight and a successful parser decode do not establish complete conformance to every conditional requirement in an IOD, interoperability with a manufacturer, calibrated amplitude/timebase, signal quality or clinical validity.

## 2. Mandatory module profile matrix

| Module | 12-Lead ECG | General ECG | Ambulatory ECG | General 32-bit ECG |
|---|---:|---:|---:|---:|
| Patient | M | M | M | M |
| General Study | M | M | M | M |
| General Series | M | M | M | M |
| General Equipment | M | M | M | M |
| Enhanced General Equipment | — | — | — | M |
| Waveform Identification | M | M | M | M |
| Waveform | M | M | M | M |
| Acquisition Context | M | M | U | M |
| SOP Common | M | M | M | M |
| Waveform Annotation | C | C | C | C |

`M` = mandatory module; `U` = user option; `C` = conditional (required when annotation is present). General and Enhanced General Equipment are separate entries in the General 32-bit ECG module table; the Enhanced module changes the type designation of the overlapping equipment attributes to Type 1.

## 3. SOP Class constraints exercised

| SOP Class | Waveform Sequence items | Channels | Sampling Frequency | Waveform Sample Interpretation |
|---|---:|---:|---:|---|
| 12-Lead ECG | 1–5 | 1–13 per item; ≤13 total | 200–1000 Hz | SS |
| General ECG | 1–4 | 1–24 per item | 200–1000 Hz | SS |
| Ambulatory ECG | Exactly 1 | 1–12 | 50–1000 Hz | SB or SS |
| General 32-bit ECG | 1–4 | 1–24 per item | no additional numeric range specified in the SOP Class section; Waveform Module requirements still apply | SS or SL |

The 12-Lead ECG IOD additionally limits Number of Waveform Samples to 16384 per multiplex group. All four profiles use Channel Source Sequence values from CID 3001 in the tested channel definitions. The profile validator enforces the above subset and the four negative cases deliberately violate one published specialization constraint each.

## 4. Module content populated by each fixture

- **Patient:** Patient Name, Patient ID, Patient Birth Date and Patient Sex are encoded as present, zero-length Type 2 attributes.
- **General Study:** Study Instance UID is non-empty Type 1; Study Date, Study Time, Referring Physician Name, Study ID and Accession Number are present as zero-length Type 2 attributes.
- **General Series:** Modality is ECG, Series Instance UID is non-empty Type 1, Series Number is present as zero-length Type 2.
- **General Equipment:** Manufacturer is present as a zero-length Type 2 attribute for the three non-32-bit classes.
- **Enhanced General Equipment:** the General 32-bit fixture uses non-empty Manufacturer, Manufacturer Model Name, Device Serial Number and Software Versions, the Type 1 set from PS3.3 C.7.5.2.
- **Waveform Identification:** Instance Number, Content Date, Content Time and Acquisition DateTime are populated.
- **Waveform:** uses one valid multiplex group with Waveform Originality, channel definitions, a CID 3001 Channel Source, Channel Time Skew, per-channel Waveform Bits Stored, sample interpretation and encoded Waveform Data.
- **Acquisition Context:** a TID 3401 content item is included for the 12-Lead fixture; an empty Type 2 sequence is included for General ECG and General 32-bit ECG; it is omitted for Ambulatory ECG where the module is U.
- **SOP Common:** SOP Class UID and SOP Instance UID are populated and cross-checked against File Meta.

## 5. Pinned-validator edition mismatch

The Ambulatory ECG module table in DICOM 2026e marks Acquisition Context as **User Option (U)**; the synthetic Ambulatory fixture therefore correctly omits Acquisition Context Sequence. The pinned dicom3tools/dciodvfy wheel (2026-09-27) predates the 2026e edition and reports one stale finding requiring AcquisitionContextSequence as Type 2 for Ambulatory ECG. The runner records this exact message as a known edition mismatch only for the Ambulatory fixture. It does not add a sequence against the current normative module table.

The pinned dciodvfy build also returns `Error - Information Object Not found` for the General 32-bit ECG SOP Class. This is recorded as a validator-capability gap for that exact fixture, not as a valid conformance result: the preflight and production parser tests still run, but dciodvfy contributes no IOD coverage for that SOP Class in this run. The runner only classifies this exact message as a known limitation for General 32-bit ECG. It does not suppress other errors or the same message for another SOP Class. Any unrecognized external IOD error remains a CI failure.

## 5. Independent validation

`npm run test:dicom:full-iod` performs the following:
1. Creates the four complete-module positive fixtures and four SOP Class negative fixtures in a temporary directory.
2. Runs the SOP-Class-aware pydicom preflight against all eight files.
3. Checks that the positive fixture passes the explicit module/constraint profile and that each negative case emits the expected issue code.
4. Sends each positive fixture through the production Part 10 adapter and checks that it decodes while continuing to report `iodValidation.status = not_performed`.
5. Runs `dciodvfy` on each positive fixture and requires zero reported IOD error lines.

The pinned `dicom3tools==20260927` executable predates the 2026e DICOM edition. Its output is an independent diagnostic corroboration, not the sole normative acceptance oracle. A green Phase 5C run means the local module/constraint profile and the pinned validator agreed for these four synthetic fixtures; it does not mean exhaustive validation of every IOD condition, CID rule, annotation possibility, synchronization option or external manufacturer extension.

## 6. Commands

Install the pinned Python oracle requirements as described in Phase 5A/5B:

```powershell
py -3.12 -m venv .phase5-venv
.\.phase5-venv\Scripts\Activate.ps1
python -m pip install --requirement requirements\phase5-validation.txt
$env:CARDIOSIGNAL_PYTHON = (Get-Command python).Source
npm run test:dicom:full-iod
```

CI installs DCMTK and the pinned pydicom/dicom3tools dependencies before running the command.

To retain the generated synthetic files for inspection, set `CARDIOSIGNAL_KEEP_PHASE5C_FIXTURES=1`.

## 7. Normative references

- [PS3.3 A.34.3 — 12-Lead ECG IOD](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.3.3.html), including [content constraints](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.3.4.html).
- [PS3.3 A.34.4 — General ECG IOD](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.4.3.html), including [content constraints](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.4.4.html).
- [PS3.3 A.34.5 — Ambulatory ECG IOD](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.5.3.html), including [content constraints](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.5.4.html).
- [PS3.3 A.34.18 — General 32-bit ECG IOD](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.18.3.html), including [content constraints](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.18.4.html).
- [PS3.3 C.7.5.2 — Enhanced General Equipment Module](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.7.5.2.html).
- [PS3.16 TID 3401 — ECG Acquisition Context](https://dicom.nema.org/medical/dicom/current/output/chtml/part16/chapter_C.html#sect_TID_3401).
- [PS3.16 CID 3263 — Electrode Placement Value](https://dicom.nema.org/medical/dicom/current/output/chtml/part16/sect_CID_3263.html).
- [PS3.16 CID 3001 — ECG Lead](https://dicom.nema.org/medical/dicom/current/output/chtml/part16/sect_CID_3001.html).
- [PS3.10 — Media Storage and File Format](https://dicom.nema.org/medical/dicom/current/output/chtml/part10/chapter_7.html).

## 8. Explicit non-claims

- Full DICOM IOD conformance across all conditional requirements: **not established**.
- Manufacturer/device Conformance Statement compatibility: **not performed**.
- Physical amplitude, timebase or frequency-response calibration: **not performed**.
- Clinical ECG validation or diagnostic performance: **not performed**.
- Patient data: **not used**.
