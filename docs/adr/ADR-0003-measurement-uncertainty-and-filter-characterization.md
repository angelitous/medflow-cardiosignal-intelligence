# ADR-0003 — Measurement uncertainty and digital FIR characterization

- Status: accepted for the engineering reference lab
- Date: 2026-12-26

## Context

The initial reference lab converted explicit units and checked sample time but did not represent uncertainty propagation, quantization assumptions, or the frequency/phase response of supplied digital FIR filters. Input handling also admitted DataView through ArrayBuffer.isView even though DataView does not implement the numeric-sequence contract expected by the functions.

## Decision

1. Introduce a shared numeric-sequence guard that accepts arrays and numeric typed arrays but excludes DataView.
2. Add root-sum-square uncertainty propagation only for explicitly uncorrelated contributions and require sensitivity coefficients.
3. Add a two-measurement comparison that takes an explicit correlation coefficient and returns numerical differences without making an acceptance decision.
4. Require an explicit coverage factor for expanded uncertainty.
5. Add an explicitly ideal quantizer estimate with assumptions in the output.
6. Evaluate frequency response only from caller-supplied real FIR coefficients. Report phase, magnitude, and group delay only when symmetric FIR coefficients justify a linear-phase result.
7. Do not infer physical device characteristics, assign acceptance thresholds, filter clinical ECGs, or claim metrological traceability in this increment.

## Consequences

- Software measurement calculations become explicit about uncertainty assumptions.
- Device characterization remains blocked until physical evidence from appropriate simulators and traceable instruments is recorded.
- Unknown analog or proprietary filter response remains unknown.
- The reference lab gains deterministic tests for numerical and input-contract behavior.