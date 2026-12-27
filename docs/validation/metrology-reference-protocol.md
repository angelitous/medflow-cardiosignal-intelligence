# Metrology and signal-reference protocol — v0.1

## Status and scope

This is an executable software-reference protocol. It verifies deterministic arithmetic and structural behavior of CardioSignal code. It does **not** calibrate a physical electrocardiograph, certify a device, establish metrological traceability, validate clinical morphology, or establish clinical safety.

## Implemented software checks

- ADC-count to mV conversion when `millivolts_per_count` and baseline offset are explicitly supplied.
- µV to mV unit conversion.
- Sample-index to time conversion when sampling frequency is explicitly supplied.
- Deterministic sine reference generation with a Nyquist guard.
- A simplified P-QRS-T-shaped synthetic fixture, explicitly marked `clinical_validity: not_established`.
- Peak-to-peak measurement.
- Structural checks for empty arrays, non-finite values, constant signals, and ADC rail contact only when explicit rails are supplied.

## Physical device characterization still required

For each exact manufacturer/model/hardware/firmware/acquisition configuration, use an appropriate ECG simulator and traceable measurement instruments to characterize, as applicable:

- amplitude gain and linearity;
- timebase and sampling accuracy;
- frequency and phase response;
- noise and common-mode behavior;
- clipping/saturation behavior;
- multichannel synchronization;
- filter configuration and diagnostic-mode behavior.

Record instrument identity, calibration status, method, environmental conditions, uncertainty, raw evidence, device configuration, firmware, date, and operator. Follow the applicable edition and scope of the relevant IEC/AAMI standards and manufacturer instructions.

## Prohibited interpretations

- Software reference tests are not hardware calibration.
- More samples after resampling do not restore information lost at acquisition.
- A simplified synthetic morphology fixture is not a clinical ECG simulator or gold-standard waveform.
- A structural `valid` result is not an ECG diagnostic-quality decision.
- No universal signal-quality threshold is established in this increment.

## Acceptance policy

This increment sets no device-level acceptance tolerance. Numerical limits require a documented intended-use analysis, applicable standards review, measurement uncertainty budget, clinical risk analysis, and independent evidence.