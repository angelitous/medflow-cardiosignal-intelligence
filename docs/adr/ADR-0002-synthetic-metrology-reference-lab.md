# ADR-0002 — Synthetic metrology reference lab

- Status: accepted for initial engineering implementation
- Date: 2026-12-26

## Context

Before parsing vendor-specific ECG exports or implementing clinical inference, the project needs deterministic, executable checks for units, timebase, reference waveform generation, and basic structural integrity. These checks must not be misrepresented as physical calibration or clinical validation.

## Decision

Implement a dependency-free Node.js 22+ test harness using `node:test`, strict domain validators, explicit unit/timebase conversion, deterministic synthetic reference signals, and structural signal inspection. Keep JSON Schema contracts versioned under `contracts/v1`.

## Consequences

- The first increment is reproducible without external services or datasets.
- Unknown acquisition scale/frequency is rejected by conversion functions rather than guessed.
- Synthetic fixtures are visibly marked synthetic and clinically unvalidated.
- Structural signal inspection does not decide diagnostic fitness.
- Physical characterization with appropriate simulator/instrumentation remains a separate required activity.