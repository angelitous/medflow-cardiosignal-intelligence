# MEDFLOW CardioSignal Intelligence

Independent research and engineering repository for a device-aware electrocardiography intelligence platform.

## Mission

Build an evidence-governed system that can ingest ECG signals from heterogeneous devices, establish what is known about their acquisition, preserve source fidelity, assess signal integrity, analyze morphology, evaluate model transportability, and produce clinically calibrated outputs only when the intended use and supporting evidence permit it.

This repository is independent of `angelitous/Med_flow`. Future integration will occur through versioned, explicit contracts and adapters. It must not duplicate MEDFLOW's institutional identity, patient/encounter authority, authorization, audit, or general hospital interoperability services.

## Initial engineering principles

1. Preserve the immutable source waveform and its provenance.
2. Never invent unknown device, gain, sampling, filter, lead, or calibration metadata.
3. Separate physical metrology from digital normalization and clinical probability calibration.
4. Treat compatibility as specific to manufacturer, model, hardware/firmware, acquisition configuration, modality, and intended task.
5. Make quality limitations and abstention first-class outcomes.
6. Separate findings, compatible patterns, clinical suspicions, and adjudicated diagnoses.
7. Split datasets at patient level and prevent temporal, institutional, and device leakage.
8. Require external validation and justified calibration before clinical risk claims.
9. Do not perform autonomous online learning or silent clinical model updates.
10. Keep synthetic, public research, and authorized clinical datasets explicitly separated.

## Planned domains

- ECG acquisition and device adapters
- Device profile and compatibility registry
- Metrological characterization and calibration evidence
- Signal integrity and task-specific quality assessment
- Canonical ECG representation with immutable provenance
- Morphological and temporal analysis
- Foundation-model and task-specific model benchmarks
- Device/domain generalization and out-of-distribution monitoring
- Diagnostic findings and clinician adjudication workflows
- PICOTS-defined prognostic models and probability calibration
- Longitudinal ECG analysis
- Evidence, validation, model, and release registries
- A narrow, versioned MEDFLOW integration adapter

## Repository status

**Bootstrap only.** This initial commit establishes scope and boundaries. It does not contain a validated ECG parser, calibration engine, diagnostic model, prognostic model, medical-device compatibility claim, or clinical-use authorization.

## Data safety

Do not commit patient-identifiable information, raw clinical ECGs, credentials, signing keys, or institutional secrets. Public datasets must be obtained and used under their own access terms and licenses. Clinical data require institutional authorization, privacy/security review, and governed provenance before use.

## Next gate

Complete the scientific evidence register, intended-use statement, device/profile data model, metrology protocol, risk analysis, and executable signal-reference test plan before implementing clinical inference.
