# Phase 5B — DICOM File Meta and Waveform IOD Validation

**Status:** implemented preflight and external-validator execution; no full IOD-conformant fixture claim.  
**Branch:** feat/phase5b-waveform-bitsstored-iod-fix-20261227  
**Normative baseline:** DICOM PS3.3 2026e, PS3.10 2026e and PS3.16 2026e, checked 2026-12-27.

## 1. Purpose and boundary

Phase 5B adds a narrow, auditable preflight for selected PS3.10 File Meta Type 1 attributes and PS3.3 C.10.9 Waveform Module Type 1/1C core rules. It separately executes dciodvfy from dicom3tools and DCMTK dcmdump against synthetic negative fixtures.

The pydicom preflight is not a full DICOM IOD validator. dciodvfy is executed as an external independent diagnostic validator; the harness retains its filtered finding lines (up to 60) and exit code per fixture. The pinned dicom3tools wheel is dated 2026-09-27 and predates the DICOM 2026e edition, so its diagnostics are not the sole normative acceptance oracle. The synthetic data sets intentionally omit other mandatory patient/study/series/equipment/acquisition modules, so their dciodvfy findings are expected and are not interpreted as successful IOD conformance.

The Part 10 parser and adapter are corrected to reflect the per-channel location of Waveform Bits Stored. The Phase 3 raw-value decoder is unchanged; the adapter validates every decoded channel against its own declared width after decoding.

## 2. Normative rules covered by the explicit preflight

### PS3.10 2026e Table 7.1-1

The File Meta preflight requires the presence of:
- File Meta Information Group Length (0002,0000), Type 1.
- File Meta Information Version (0002,0001), Type 1; it checks that the version-1 bit is set, without requiring all other version bits to be zero.
- Media Storage SOP Class UID (0002,0002), Type 1.
- Media Storage SOP Instance UID (0002,0003), Type 1.
- Transfer Syntax UID (0002,0010), Type 1.
- Implementation Class UID (0002,0012), Type 1.

It checks the File Meta SOP Class/Instance UIDs against the Data Set UIDs. Group Length value/boundary consistency and complete File Meta encoding are additionally reported by dciodvfy; this narrow preflight does not replace full byte-level validation of every File Meta field.

### PS3.3 2026e C.10.9 Waveform Module

The preflight checks:
- A non-empty Waveform Sequence (5400,0100).
- Waveform Originality (003A,0004) present with ORIGINAL or DERIVED.
- Required multiplex-group fields consumed by the parser: Number of Waveform Channels, Number of Waveform Samples, Sampling Frequency, Waveform Bits Allocated, Waveform Sample Interpretation and Waveform Data.
- Channel Definition Sequence (003A,0200) present and cardinality equal to Number of Waveform Channels. Waveform Bits Stored (003A,021A) is a Type 1 attribute within every channel item; Waveform Channel Number (003A,0202) and Channel Label (003A,0203) are Type 3 and remain optional.
- Channel Source Sequence (003A,0208) present for every channel, with exactly one item and the Code Sequence Macro core code fields (Code Value or an alternative value field, Coding Scheme Designator, Code Meaning).
- At least one of Channel Time Skew (003A,0214) or Channel Sample Skew (003A,0215) present for every channel; each is Type 1C conditional on absence of the other.
- If Channel Sensitivity (003A,0210) is present, Channel Sensitivity Units Sequence (003A,0211), Channel Sensitivity Correction Factor (003A,0212) and Channel Baseline (003A,0213) must be present; the units sequence must contain one item.
- If Acquisition Time Synchronized (0018,1800) is Y, Multiplex Group Time Offset (0018,1068) is present in every Waveform Sequence item.

The preflight does not evaluate every filter-characteristics, waveform status, annotation, acquisition-context, coded-context-group, or SOP Class-specific conditional requirement. It does not make an IOD-wide pass/fail determination.

## 3. Independent tools

- dciodvfy from dicom3tools==20260927 is installed from its platform wheel. The distribution publishes Windows x86_64, Linux x86_64/aarch64 and macOS binaries.
- dcmdump from the Ubuntu dcmtk package is used only for independent structural inspection of the Channel Source Sequence in selected files. It is not the raw Waveform Data concordance oracle.

The harness records the tool version, exit code and finding lines. The pinned dicom3tools wheel is dated 2026-09-27 and predates the 2026e DICOM edition; its diagnostics are therefore captured as independent evidence, not treated as the sole normative acceptance oracle. dciodvfy non-zero exits are not automatically treated as harness failures because these intentionally incomplete fixtures are expected to violate other full-IOD requirements. Tool launch failures, missing tool output, unexpected core-preflight findings, or failures of the negative assertions fail the harness.

## 4. Synthetic negative corpus

Thirteen files are generated under a temporary directory and removed when the harness exits:
1. Core Waveform Module baseline that passes only the explicitly implemented Type 1/1C subset.
2. Missing File Meta Information Group Length.
3. Missing File Meta Information Version.
4. Missing Implementation Class UID.
5. Missing per-channel Waveform Bits Stored.
6. Invalid per-channel Waveform Bits Stored outside 1..Waveform Bits Allocated.
7. Waveform Bits Stored incorrectly placed at multiplex-group level.
8. Missing/invalid Waveform Originality.
9. Missing Channel Source Sequence.
10. Missing both Channel Time Skew and Channel Sample Skew.
11. Channel Sensitivity present without units.
12. Channel Sensitivity present without correction factor.
13. Acquisition Time Synchronized is Y without Multiplex Group Time Offset.

Negative cases verify the preflight emits their expected deterministic issue codes. The valid baseline is not a full IOD conformance fixture.

## 5. Commands

Install Python dependencies into an isolated Python 3.12 environment:
    py -3.12 -m venv .phase5-venv
    .\\.phase5-venv\\Scripts\\Activate.ps1
    python -m pip install --requirement requirements\\phase5-validation.txt

Install DCMTK on Ubuntu:
    sudo apt-get update
    sudo apt-get install -y dcmtk

Run:
    npm run test:dicom:iod

To retain temporary fixtures:
    $env:CARDIOSIGNAL_KEEP_PHASE5B_FIXTURES = "1"

On Windows, dicom3tools supplies dciodvfy through the Python wheel. Install DCMTK separately and ensure dcmdump.exe is available on PATH before running the complete command.

## 6. Interpretation

A green harness means:
- The selected File Meta/Waveform core Type 1/1C preflight rules behaved as expected for the baseline and negative fixtures.
- dciodvfy was executed and its findings captured.
- DCMTK successfully inspected the selected structure.

It does not mean the baseline DICOM file is a fully conformant SOP Instance, that the implementation meets all PS3.3 modules/conditions, or that a signal is calibrated or clinically valid. The exact IOD/SOP Class, edition, validator version and findings must be retained with every future device fixture.

## 7. Standards references

- PS3.3 2026e C.10.9 Waveform Module: https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.10.9.html
- PS3.3 2026e 12-Lead ECG IOD content constraints: https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_A.34.3.4.html
- PS3.10 2026e Table 7.1-1 File Meta Information: https://dicom.nema.org/medical/dicom/current/output/chtml/part10/chapter_7.html
- PS3.16 2026e CID 3001 ECG Lead: https://dicom.nema.org/medical/dicom/current/output/chtml/part16/sect_CID_3001.html
- dicom3tools/dciodvfy: https://manpages.ubuntu.com/manpages/noble/man1/dciodvfy.1.html
- dicom3tools PyPI binary wheel distribution: https://pypi.org/project/dicom3tools/
- DCMTK dcmdump: https://support.dcmtk.org/docs/dcmdump.html
