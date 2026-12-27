# Phase 5E.4 — Manufacturer-documented coded-value profile

**Profile:** `ge-healthcare.mac5.v3.00-sp01`  
**Source:** GE HealthCare, DOC3354165 Rev. 1, *MAC 5 V3.00 SP01 DICOM Conformance Statement*  
**Scope:** evidence-backed transcription and conservative lookup of coded values; no clinical interpretation.

## 1. Evidence scope

The MAC 5 conformance statement identifies MAC 5 A4, MAC 5 A5 and MAC 5 Lite under software V3.00 SP01. Annex A, Table A-12 publishes the coded values referenced by the IOD tables. The repository records only the source facts needed for a bounded, attributable lookup and retains the manufacturer's source URL, document identifier, revision and page references.

The source document is proprietary and states that redistribution is permitted only in its original form with attribution. The repository references the PDF rather than copying it. The extracted profile is a structured engineering record, not a replacement for the source document.

## 2. Transcribed inventories and source context

The profile contains **59 source rows** grouped without flattening the DICOM sequence context:

- **Channel Source Sequence (003A,0208): 27 SCPECG rows.** The source identifies the coding-scheme version as 1.3 in the Waveform Module table. Twelve of these are the lead-source entries used by the existing synthetic MAC 5 fixture; the other published entries remain catalogued but are not assumed to occur in every 12-lead export.
- **Concept Name Code Sequence (0040,A043): 21 rows.** The source includes both SCPECG and SCT entries. It does not state a Coding Scheme Version alongside these rows, so the inventory stores a null version rather than inheriting one from another sequence.
- **Six unscoped SCPECG rows:** the source page places these rows immediately before the Measurement Units Code Sequence table, but does not identify their sequence name or tag. They are preserved as evidence with `context_status = NOT_IDENTIFIED`, `role = UNSCOPED` and a null tag. They are not considered by the automated resolver.
- **Measurement Units Code Sequence (0040,08EA): four UCUM rows.** The source does not state a Coding Scheme Version for these rows.
- **Channel Sensitivity Units Sequence (003A,0211): one UCUM row.** The source table documents UCUM version 1.4 for `uV`.

The source also lists filter alternatives and other acquisition metadata in the device profile. They remain configuration options, not proof of the active settings in an individual acquisition.

## 3. Identity, version and display policy

The lookup key is scoped to the explicit DICOM sequence tag and the exact Code Value plus Coding Scheme Designator. When the manufacturer source explicitly states a Coding Scheme Version, the observed version is compared separately and a missing or conflicting version is reported.

Code Meaning is display text, not an identity key. A differing observed Code Meaning does not change an otherwise exact code match; the resolver reports the display discrepancy. No trimming, case-folding, synonym expansion, SCT conversion, SCPECG-to-MDC mapping or meaning-based fallback is performed.

The same SCPECG identity `2:15880` is published twice for Concept Name Code Sequence with two different Code Meanings and formula conditions (QTc Bazett and QTc Framingham). The resolver returns `IDENTITY_COLLISION_REQUIRES_REVIEW`; it does not choose a formula from Code Meaning or other clinical context.

## 4. Resolver semantics

`src/terminology/device-profile-coded-values.js` exposes a pure lookup for a previously selected documentation profile. It requires exact reported manufacturer, model and software-version metadata before resolving a code. This profile match does not authenticate a physical device.

The resolver distinguishes:
- a documented exact code and declared scheme-version match;
- a documented code whose declared version is absent from the observed item;
- a documented code whose observed scheme version conflicts with the source;
- a source identity collision requiring review;
- a code not listed in this particular device-documentation set;
- a missing or undocumented sequence context.

A result of `CODE_NOT_IN_DOCUMENTED_SET` is not a DICOM conformance failure and does not reject the input. The lookup is documentation-only; DICOM validity, coding-scheme membership, IOD conformance and clinical meaning are not adjudicated.

## 5. Non-claims and safety boundary

- This is a transcription of the coded values in DOC3354165 Rev. 1, not a complete SCPECG, SCT or UCUM terminology release.
- The manufacturer-published code set is not a universal allow-list for other devices or software versions.
- The six rows with missing sequence context are preserved but cannot be automatically resolved.
- No terms are translated into MDC, SNOMED CT or another scheme.
- No waveform values, channel status, diagnosis, quality state or clinical interpretation are inferred from a code meaning.
- The profile remains `partially_characterized`. Physical-device identity, device-generated files, calibration, metrology, external parser concordance and clinical validation remain unestablished.
- The acquisition adapter is not changed to apply this lookup automatically. Integration into a device-specific ingest policy requires separately verified device identity and real exported instances.

## 6. Verification

The new tests verify profile validation, the 59-row inventory, exact code and version behavior, display-only Code Meaning handling, version mismatch handling, non-rejection of unknown-to-profile codes, the QTc duplicate-identity ambiguity, the unscoped rows and exact device-profile identity matching.

Run:

```powershell
npm run check
npm run test:device-terminology
npm test
```

Source references:
- [GE HealthCare MAC 5 V3.00 SP01 DICOM Conformance Statement, DOC3354165 Rev. 1](https://www.gehealthcare.com/content/dam/gehc/global/products/interoperability/interoperability-dicom/diagnostic-ecg/documents/GEHC-DICOM-Conformance_MAC5_DOC3354165_Rev1.pdf)
- [GE HealthCare Diagnostic ECG DICOM Conformance Statements](https://www.gehealthcare.com/en-us/products/interoperability/dicom-conformance-statements/diagnostic-ecg)
- [DICOM PS3.17 C.7 — Harmonization With SCP-ECG](https://dicom.nema.org/medical/dicom/2023e/output/chtml/part17/sect_C.7.html)
