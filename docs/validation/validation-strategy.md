# Validation strategy — initial outline

## Signal/metrology validation

- Known amplitude, offset, timebase, frequency, and multichannel synchronization references.
- Quantization, clipping, saturation, missing channels, corruption, and noise.
- Filter magnitude/phase response and task-specific morphology preservation.
- Independent physical simulator/instrument verification for device characterization; software-only tests do not establish hardware calibration.

## Data and ML validation

- Patient-level split and leakage checks.
- Frozen train, model-selection, recalibration, external-validation, and prospective-evaluation cohorts.
- Device-, manufacturer-, hospital-, population-, and time-separated evaluations.
- Calibration and uncertainty metrics matched to each task and outcome.
- OOD and abstention testing.

## Clinical validation

- Expert annotations with independent review and adjudication.
- PICOTS definitions for each outcome and intended use.
- Retrospective external validation followed by prospective silent evaluation.

No numerical acceptance threshold is established by this bootstrap. Thresholds require standards review, clinical risk analysis, intended-use justification, and evidence.
