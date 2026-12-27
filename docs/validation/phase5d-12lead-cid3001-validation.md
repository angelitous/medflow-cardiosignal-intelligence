# Phase 5D — Canonical 12-Lead ECG fixture and CID 3001 validation

**Parent:** `9176497c2e0f6fc5f539ac3be32057d6e19e65ae` (Phase 5C)  
**Normative basis:** DICOM PS3.3 / PS3.16, current edition 2026e.  
**Scope:** make the synthetic 12-Lead ECG fixture representative at the channel-source layer, and make the limited CID 3001 checks explicit and negative-tested.

## 1. Correction to the Phase 5C fixture

The Phase 5C fixture labelled `12-lead` had one waveform channel sourced as Lead II. It was structurally within the 12-Lead ECG SOP Class channel-count range, but it was not a representative twelve-channel 12-lead test fixture.

Phase 5D changes the positive `12-lead` fixture to 12 waveform channels. Every channel has its own Channel Definition Sequence item and a source code from DICOM PS3.16 CID 3001. The fixture continues to use deterministic software test vectors; the values are not physiological signals and are not a patient recording.

This is a fixture-level correction. It does not redefine the SOP Class. The 12-Lead ECG IOD's published constraints allow 1–13 channels per multiplex group and no more than 13 total channels; this project fixture deliberately chooses twelve to exercise the conventional twelve-lead roster.

## 2. Exact CID 3001 entries exercised

The current DICOM CID 3001 table defines the following MDC code values and meanings used by this fixture:

| Channel label | Coding Scheme Designator | Code Value | Code Meaning |
|---|---|---|---|
| I | MDC | `2:1` | Lead I |
| II | MDC | `2:2` | Lead II |
| III | MDC | `2:61` | Lead III |
| aVR | MDC | `2:62` | aVR, augmented voltage, right |
| aVL | MDC | `2:63` | aVL, augmented voltage, left |
| aVF | MDC | `2:64` | aVF, augmented voltage, foot |
| V1 | MDC | `2:3` | Lead V1 |
| V2 | MDC | `2:4` | Lead V2 |
| V3 | MDC | `2:5` | Lead V3 |
| V4 | MDC | `2:6` | Lead V4 |
| V5 | MDC | `2:7` | Lead V5 |
| V6 | MDC | `2:8` | Lead V6 |

The preflight now rejects a source outside the explicitly tested CID 3001 subset and rejects a Code Meaning that does not match its Coding Scheme Designator and Code Value. It emits the parsed per-channel source details so the runner can independently assert the exact twelve-channel fixture roster and uniqueness.

CID 3001 is extensible, and its table note states that its listed terms may not be the complete list. The twelve-code list above is therefore the fixture's declared test subset, not a complete CID 3001 validator and not a restriction on all vendor exports.

## 3. 12-Lead Acquisition Context remains a separate concern

The 12-Lead fixture retains its Acquisition Context item for the TID 3401 Lead System concept and CID 3263 standard 12-lead electrode-placement value. That coded acquisition-context statement describes the electrode system/placement; it is not a substitute for the per-channel Channel Source Sequence items.

The two layers are validated independently:
- Acquisition Context: the existing TID 3401 / CID 3263 check.
- Channel source: the twelve CID 3001 lead codes and exact code meanings above.

## 4. Negative coverage added

The full-IOD runner now requires the following additional failure modes:
- A 12-Lead ECG instance with 14 channels must report both the per-group channel-count violation and the total-channel-count violation.
- A Channel Source code value outside the tested CID 3001 subset must report `CHANNEL_SOURCE_NOT_IN_CID_3001_TEST_SUBSET`.
- A known CID 3001 code paired with the wrong Code Meaning must report `CHANNEL_SOURCE_CODE_MEANING_MISMATCH`.

The runner also checks that the production Part 10 adapter decodes all twelve channels in the positive 12-lead fixture and that the reported coded sources are the expected unique twelve-lead roster.

These are deterministic software tests. They do not establish electrode placement, waveform lead fidelity, analog front-end calibration, amplitude accuracy, timebase accuracy, device compatibility, clinical validity or diagnostic performance.

## 5. Independent validator capability record

The external validator evidence remains intentionally bounded:

- `dicom3tools/dciodvfy` is pinned to snapshot `20260927`. It is useful as a diagnostic IOD/encoding check, but it still reports the previously documented Ambulatory ECG Acquisition Context edition discrepancy and does not recognize the General 32-bit ECG SOP Class in this build.
- The PyPI distribution page identifies `20260927` as the published release dated 2026-09-28. No newer published release was identified during this phase.
- dcm4che's `dcmvalidate` is a validator against an explicitly supplied `--iod <iod-file>`; it is not a drop-in automatic replacement for an edition-aware built-in registry of ECG Waveform IODs. It is not run in CI because this repository does not yet contain independently audited, edition-matched XML IOD definitions for these four ECG SOP Classes.
- The dciodvfy maintainer's documentation states that no official DICOM Standards Committee / NEMA certification tool or mechanism exists, and that dciodvfy may produce spurious findings or miss some complex cross-attribute errors.

The runner's JSON report now states explicitly that dcm4che `dcmvalidate` is not run and why. No validator exception was broadened or added. The two narrowly scoped dciodvfy findings from Phase 5C remain unchanged.

## 6. Acceptance criteria

Phase 5D passes only if:
1. The twelve-channel positive fixture passes the project preflight.
2. The production adapter decodes twelve channels from the Part 10 object.
3. The twelve reported source code values and meanings match the roster above exactly and are unique.
4. The three new negative cases produce their expected issue codes.
5. Existing positive ECG SOP Class fixtures, prior negative tests, parser checks and the existing dciodvfy exception map continue to pass.
6. The report continues to state `fullIodConformanceClaim = NOT_CLAIMED`.

## 7. Normative and tool references

- [DICOM PS3.16 2026e CID 3001 — ECG Lead](https://dicom.nema.org/medical/dicom/current/output/chtml/part16/sect_CID_3001.html).
- [DICOM PS3.16 TID 3401 — ECG Acquisition Context](https://dicom.nema.org/medical/dicom/current/output/chtml/part16/chapter_C.html#sect_TID_3401).
- [DICOM PS3.16 CID 3263 — Electrode Placement Value](https://dicom.nema.org/medical/dicom/current/output/chtml/part16/sect_CID_3263.html).
- [DICOM PS3.3 A.34.3 — 12-Lead ECG IOD and content constraints](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.3.3.html).
- [dicom3tools PyPI distribution and release history](https://pypi.org/project/dicom3tools/).
- [dcm4che dcmvalidate usage](https://github.com/dcm4che/dcm4che/blob/master/dcm4che-tool/dcm4che-tool-dcmvalidate/README.md).
- [dciodvfy scope and limitations](https://dclunie.com/dicom3tools/dciodvfy.html).

## 8. Explicit non-claims

- Exhaustive CID 3001 validation: **not established**.
- Complete DICOM IOD conformance for all four ECG SOP Classes: **not established**.
- Manufacturer Conformance Statement interoperability: **not performed**.
- Physical metrology or calibration: **not performed**.
- Clinical or diagnostic validation: **not performed**.
