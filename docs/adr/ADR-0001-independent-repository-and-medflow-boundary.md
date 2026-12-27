# Initial architecture decision record

- Status: accepted as repository boundary decision
- Scope: repository separation and initial engineering constraints

## Decision

Develop MEDFLOW CardioSignal Intelligence in an independent repository. Integrate with MEDFLOW only through versioned contracts and adapters after the ECG-specific capability has its own evidence, validation, security, and release controls.

## Rationale

The ECG acquisition, signal-processing, metrology, model-evaluation, and clinical-validation lifecycle has specialized scientific and safety requirements. It should evolve independently while reusing MEDFLOW's institutional services at a clear integration boundary.

## Consequences

- Independent source tree, CI, tests, releases, and model/evidence registries.
- No duplication of MEDFLOW identity, patient/encounter authority, authorization, or general audit services.
- Contract compatibility must be tested explicitly.
- This decision does not imply clinical readiness or medical-device authorization.
