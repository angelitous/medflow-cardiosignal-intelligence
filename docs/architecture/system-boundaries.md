# System boundaries

## Product boundary

CardioSignal owns ECG-specific acquisition, metrology, signal quality, waveform representation, morphology, model evaluation, domain generalization, ECG-derived diagnostic/prognostic research, and ECG-specific evidence.

MEDFLOW owns institutional identity, patient and encounter authority, access control, hospital workflow, general interoperability, and institutional audit. CardioSignal must not create shadow patient identities or bypass those controls.

## Logical planes

1. Acquisition: native digital formats, device adapters, source checksums, acquisition metadata.
2. Signal engineering: metrological evidence, unit conversion, signal integrity, canonical representation, transform lineage.
3. Scientific intelligence: delineation, morphology, foundation-model benchmarks, task models, OOD and domain shift.
4. Clinical intelligence: findings, adjudication, PICOTS-defined outcomes, survival, probability calibration, longitudinal analysis.
5. Evidence and governance: dataset manifests, validation cohorts, model lineage, risk controls, approvals, release records.

## Integration rule

Integration with MEDFLOW is through documented, versioned contracts and replaceable adapters. No direct dependency on MEDFLOW internal source files or database schemas is permitted.

## Deployment

Prioritize hospital-controlled on-premise execution, bounded resource use, offline-safe processing, durable local evidence, and controlled synchronization. Cloud services are not a prerequisite for core acquisition or inference workflows.

## Non-goals for the bootstrap

- No autonomous diagnosis or treatment recommendation.
- No claim of universal device compatibility.
- No physical device calibration performed by software alone.
- No assumption that resampling restores lost signal information.
- No clinical probability output without a defined and validated population, outcome, and horizon.
- No online model learning in production.
