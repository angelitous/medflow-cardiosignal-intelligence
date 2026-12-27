# MEDFLOW CardioSignal Intelligence

Independent research and engineering repository for a device-aware electrocardiography intelligence platform.

## Current implementation status

**v0.1 — domain contracts and synthetic metrology reference lab.** This increment includes versioned JSON Schema contracts, runtime contract validators, explicit ADC/unit and timebase conversions, deterministic synthetic reference signals, structural signal checks, and automated tests.

It does not include a vendor ECG parser, physical device calibration, clinical-quality thresholds, morphology interpretation, a trained model, diagnosis, prognosis, or authorization for clinical use.

## Requirements and commands

- Node.js 22 or newer
- No runtime dependencies

```powershell
npm run check
npm test
```

## Non-negotiable engineering boundaries

1. Preserve original waveform bytes and source provenance.
2. Never infer unknown gain, ADC scale, sampling frequency, filters, lead configuration, or device identity.
3. Separate physical metrology from digital unit conversion and clinical probability calibration.
4. Treat device compatibility as specific to hardware, firmware, acquisition configuration, modality, and intended task.
5. A structural signal check is not a diagnostic quality assessment.
6. Synthetic fixtures demonstrate code behavior only; they are not clinical gold standards.
7. Do not commit patient-identifiable information, raw clinical ECGs, credentials, signing keys, or institutional secrets.
8. Keep MEDFLOW integration behind versioned contracts and adapters; do not duplicate institutional patient identity, encounter authority, authorization, or hospital audit.

## First implementation increment

See [metrology reference protocol](docs/validation/metrology-reference-protocol.md) and [ADR-0002](docs/adr/ADR-0002-synthetic-metrology-reference-lab.md).
## v0.2 — uncertainty and digital filter characterization

This increment adds explicit uncertainty propagation (with stated independence/correlation assumptions), measurement-reference comparisons without pass/fail decisions, ideal quantization estimates, FIR magnitude/phase evaluation, and symmetric-FIR group-delay inspection. Numeric-sequence guards accept arrays and numeric typed arrays while excluding DataView.

These are software reference calculations only. They do not calibrate physical ECG devices, characterize unknown analog filters, establish device acceptance limits, or validate clinical performance. See [device characterization protocol](docs/validation/device-characterization-protocol.md) and [ADR-0003](docs/adr/ADR-0003-measurement-uncertainty-and-filter-characterization.md).
## v0.3 — DICOM Waveform Data value decoder

This increment decodes one already-parsed DICOM Waveform Sequence multiplex group's Waveform Data value. It supports linear SB/UB/SS/US/SL/UL/SV/UV representations, explicit transfer-syntax endianness, channel de-interleaving, stored-bit range checks, raw-value SHA-256, per-channel calibration metadata, UCUM voltage conversion, padding masks, and channel skew/status/filter provenance.

It is not a DICOM Part 10 parser or IOD conformance validator. MB/AB companding, compressed transfer syntax handling, physical device verification, automatic channel alignment, and clinical interpretation are not implemented. See [DICOM Waveform decoder protocol](docs/validation/dicom-waveform-decoder-protocol.md).

## v0.3.1 — DICOM Waveform decoder hardening

This patch narrows waveform input to byte-oriented buffers/views, preserves the complete enumerable parsed Channel Definition metadata tree, avoids silently preferring one skew attribute when both are present, validates Waveform Padding Value range/null semantics, and expands 32-/64-bit boundary and metadata-preservation tests. These remain software verification tests with synthetic fixtures; they do not establish IOD conformance, real-device compatibility, metrological calibration, or clinical validity.


## Phase 4A - DICOM Part 10 ECG Waveform Parser Adapter (constrained spike)

This increment adds a bounded in-memory Part 10 parser profile for four ECG Waveform Storage SOP Classes and an adapter to the existing Phase 3 Waveform Data value decoder. Supported transfer syntaxes are Implicit VR Little Endian, Explicit VR Little Endian and bounded Deflated Explicit VR Little Endian. The parser validates the File Meta/Data Set identity boundary, waveform multiplex structure, Channel Definition Sequence cardinality, the context-dependent Waveform Data VR, even Value Field lengths, duplicate tags, sequence/item boundaries and configurable element/depth/inflation limits.

Waveform Bits Stored is read from its actual DICOM attribute (003A,021A), not inferred from Bits Allocated. The adapter passes this value to Phase 3 so stored-width range checks and sign-extension behavior remain effective. It preserves the received Part 10 SHA-256, raw Waveform Data digest, channel metadata, value-field offsets and offset coordinate space. The versioned result contract is `contracts/v1/dicom-part10-waveform-adapter-result.schema.json`.

This is a constrained ECG acquisition spike, not a general DICOM parser, complete IOD validator, streaming parser, device-calibration system or clinical interpreter. Synthetic fixtures cover the three supported transfer syntaxes, four ECG SOP Classes, multiple channels/groups, all eight linear sample interpretations, 8-bit even-length padding, sub-word sign extension, malformed values and resource limits. Tests do not establish external parser concordance, manufacturer compatibility, physical calibration or clinical validity. See `docs/validation/dicom-part10-parser-adapter-protocol.md`.

## Phase 5E — evidence-backed device interoperability profiles

An additive `cardiosignal.device-profile/2.0` contract now records each capability observation with an explicit evidence state and reference. The first documentation-only profile is GE HealthCare MAC 5 V3.00 SP01; it preserves the manufacturer-declared SCPECG 1.3 channel source codes and records the Explicit VR Big Endian parser gap. A strict-match registry resolves reported manufacturer/model/software-version combinations without claiming device authentication or interoperability.

A profile-derived **synthetic** DICOM fixture exercises the existing Part 10 parser and Phase 3 decoder with two 12-channel multiplex groups. This is software integration evidence only: no actual device file, traceable physical calibration, metrology acceptance or clinical validation is claimed. See [Phase 5E device profile registry protocol](docs/validation/phase5e-device-profile-registry.md).

## Phase 5E.1 — DICOM Channel Status disposition

The Part 10 adapter adds a versioned channel-level assessment for DICOM Channel Status (003A,0205) without changing Phase 3 decoder outputs. Missing Type 3 status is NOT_ASSESSED, never assumed OK; UNCALIBRATED and UNZEROED remain explicit metrology limitations; TEST DATA, DISCONNECTED, QUESTIONABLE and INVALID receive separate conservative dispositions. Multi-valued and unknown terms are preserved. Annotation-based time intervals are not resolved yet. See [Channel Status disposition protocol](docs/validation/dicom-channel-status-disposition.md).


## Phase 5E.3 — Governed DICOM annotation terminology

A separate, versioned terminology registry and resolver preserve Code Sequence Macro identity, context-group provenance, extensions and role-specific SOP Class constraints. The CID 3335 snapshot records published base terms only; unknown members of its extensible set are retained for review rather than rejected. CID 82 measurement units are delegated to case-sensitive UCUM without claiming an embedded complete UCUM catalogue. Code Meaning is display-only, and no terminology resolution changes clinical interpretation or channel status. See [terminology governance protocol](docs/validation/dicom-channel-status-disposition.md#9-governed-annotation-terminology-registry--phase-5e3).

## Phase 5E.4 — Manufacturer-documented coded-value profile

The GE MAC 5 V3.00 SP01 documentation profile now carries a bounded, evidence-referenced inventory of 59 coded-value rows from DOC3354165 Rev. 1. Sequence context and Coding Scheme Version are preserved independently; unresolved source rows remain unscoped, and duplicate QTc code identity is surfaced for review. The lookup does not treat Code Meaning as identity, unknown-to-profile values as invalid, or documentation as proof of physical-device compatibility. See [Phase 5E.4 validation record](docs/validation/phase5e4-manufacturer-coded-value-profile.md).

## Phase 5E.5 — MAC 5 vendor-instance harness

A local single-file harness now compares a reported MAC 5 12-lead Part 10 export with the exact DOC3354165 Rev. 1 waveform profile and cross-checks file and per-channel sample digests against an independent pydicom parse. It excludes patient identifiers and raw samples from the emitted report. DICOM metadata cannot authenticate a physical device; a user attestation remains explicitly unverified. CI uses synthetic fixtures only. See [Phase 5E.5 harness protocol](docs/validation/phase5e5-mac5-vendor-instance-harness.md).
