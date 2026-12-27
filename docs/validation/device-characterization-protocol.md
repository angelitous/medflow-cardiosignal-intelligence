# Device characterization and uncertainty protocol — v0.2

## Scope

This increment adds deterministic software calculations for uncertainty propagation, measurement comparison, ideal quantization estimates, and frequency-response evaluation of explicitly supplied real FIR coefficients. It does not calibrate a physical ECG device, establish SI traceability, characterize an unknown analog filter, or define device acceptance limits.

## Measurement uncertainty

For mutually uncorrelated standard-uncertainty components with sensitivity coefficients c_i, the software computes:

u_c = sqrt(sum((c_i * u_i)^2))

The function requires every contribution and sensitivity coefficient explicitly and records the uncorrelated-input assumption. Do not use this root-sum-square helper when correlations are material. For a single observed/reference pair, the comparison helper accepts an explicit correlation coefficient rho and computes:

u_delta = sqrt(u_reference^2 + u_observed^2 - 2 * rho * u_reference * u_observed)

The result reports signed error, absolute error, relative error where defined, combined standard uncertainty, and normalized error where defined. It deliberately makes no pass/fail decision. A coverage factor for expanded uncertainty must be supplied explicitly; no default k or probability coverage is assumed.

## Quantization estimate

The ideal uniform-quantizer helper computes Delta = full_scale_span / 2^N and the ideal round-to-nearest bound Delta/2. This calculation is valid only under its stated ideal quantizer assumptions. It does not estimate ADC effective number of bits, missing codes, differential/integral nonlinearity, analog noise, saturation, or actual device resolution. These require physical characterization and traceable evidence.

## FIR frequency response

For supplied real FIR coefficients b[k], the software evaluates:

H(exp(jw)) = sum(b[k] * exp(-j*w*k))

at caller-supplied frequencies from DC through Nyquist. It returns magnitude, dB magnitude where nonzero, and wrapped phase in radians. The implementation evaluates a digital coefficient sequence only; it does not apply a filter to ECG data and does not infer a device's proprietary or analog filter response.

For symmetric FIR coefficients, the linear-phase group delay is (N-1)/2 samples, or (N-1)/(2*fs) seconds, for frequencies where the response is nonzero. Asymmetric coefficients do not receive a guessed constant group delay. Phase at response zeros is not meaningful.

## Input-array safety

Numeric conversion and measurement functions accept ordinary arrays and numeric typed arrays, reject DataView, and reject empty/non-finite measurement inputs. Structural inspection treats unsupported array-like values as invalid; it is not an ECG diagnostic-quality classifier.

## Required physical evidence per device configuration

For every exact manufacturer, model, hardware revision, firmware, acquisition mode, lead setup, and filter configuration, retain:

- device identity and configuration evidence;
- simulator and reference-instrument identity;
- instrument calibration status and traceability information;
- test setup, environment, operator, and timestamp;
- applied reference amplitudes, frequencies, timings, and channel relationships;
- raw measurement records and computed uncertainty budget;
- filter magnitude and phase response evidence where measurable;
- documented uncertainty, limitations, and approved intended tasks.

Use the applicable standard editions and manufacturer instructions. Numerical acceptance limits require intended-use analysis, applicable-standard review, measurement uncertainty analysis, risk controls, and independent evidence. This increment defines no universal acceptance threshold.

## Prohibited interpretations

- A software uncertainty calculation is not a calibration certificate.
- A quantization estimate is not measured ADC performance.
- A response calculated from FIR coefficients is not a measurement of the physical device response.
- A symmetric-FIR delay result does not establish the phase response of an unknown analog filter.
- A passing software test is not evidence of clinical performance or regulatory authorization.