# Phase 5A — Cross-Parser Concordance Protocol

**Status:** implementation increment; synthetic concordance only.  
**Branch:** feat/phase5-cross-parser-validation-20261226  
**Baseline:** Phase 4A commit 8c4a7905798bc7742cc8dfd4915ed40066388b91.

## 1. Objective and boundaries

Phase 5A compares the existing MEDFLOW DICOM Part 10 parser/adapter and Phase 3 waveform value decoder against an independent implementation, pydicom 3.0.2. The comparison is limited to deterministic synthetic ECG Waveform Storage fixtures. It does not establish IOD conformance, compatibility with a manufacturer/device, metrological calibration, diagnostic signal quality, clinical validity, or regulatory acceptance.

The production decoder in src/acquisition/dicom-waveform/decode.js and the Phase 4A parser/adapter are treated as immutable inputs to this validation increment. Phase 5A adds a harness and reference probe; it does not duplicate or replace either implementation.

## 2. Independent oracle

The Python probe uses pydicom==3.0.2 to read Part 10 objects and expose file-meta/data-set attributes, and NumPy 2.2.6 with pydicom.waveforms.multiplex_array(dataset, index, as_raw=True) to obtain the raw integer sample matrix.

pydicom documents the raw Waveform Data Value Field and the (samples, channels) shape of multiplex_array(..., as_raw=True). The as_raw=True option is mandatory here: corrected physical values must not be compared against MEDFLOW encoded integer samples.

Python 3.12 is used in CI. The user's Python 3.14 runtime may be used for exploration, but pydicom 3.0.2's published compatibility classifiers list Python 3.10–3.12; Python 3.14 is therefore not the pinned CI baseline for this protocol.

## 3. Synthetic corpus

The harness creates temporary files and removes them after the run unless CARDIOSIGNAL_KEEP_PHASE5_FIXTURES=1 is set. It never writes fixtures into the repository or exports patient identifiers.

Coverage includes the full Cartesian product of four ECG Waveform Storage SOP Class UIDs, three transfer syntaxes implemented by Phase 4A (Implicit VR Little Endian, Explicit VR Little Endian, Deflated Explicit VR Little Endian), and eight supported linear interpretations (SB, UB, SS, US, SL, UL, SV, UV).

Additional cases exercise signed 12-bit stored values in 16-bit allocated words, per-channel heterogeneous Bits Stored values, two multiplex groups with two channels, and the even-length Value Field pad byte for an odd number of 8-bit samples. These fixtures are software test vectors, not clinically representative ECG recordings or full IOD conformance fixtures.

## 4. Comparison procedure

For every fixture, the harness compares:
1. SHA-256 of the exact received Part 10 byte stream.
2. SOP Class UID and SOP Instance UID.
3. Transfer Syntax UID.
4. Multiplex group count and sequence order.
5. Number of channels and samples.
6. Sampling Frequency.
7. Waveform Bits Allocated and Waveform Sample Interpretation at multiplex-group level, and Waveform Bits Stored per Channel Definition item.
8. Raw Waveform Data Value Field length and SHA-256, including DICOM value padding.
9. Decoded integer samples, after transposing pydicom's (samples, channels) matrix into MEDFLOW's channel-major representation.
10. Channel number/label, sensitivity, correction factor, baseline, Channel Time Skew, and coded sensitivity unit identifiers.

Integer sample equality and raw-byte SHA-256 equality are exact requirements. Sampling frequency and decimal metadata are compared as numeric values with an absolute tolerance of 1e-12; this tolerance is a representation comparison tolerance, not a metrological uncertainty allowance.

Any parser exception, unsupported fixture, missing multiplex group, shape mismatch, raw-byte digest mismatch, or sample mismatch fails the harness. pydicom warnings are retained in the oracle output but are not silently converted into IOD pass/fail conclusions.

## 5. Commands

Install into an isolated environment on Windows:
    py -3.12 -m venv .phase5-venv
    .\.phase5-venv\Scripts\Activate.ps1
    python -m pip install --requirement requirements\phase5-validation.txt
    $env:CARDIOSIGNAL_PYTHON = (Get-Command python).Source

Run the independent comparison:
    npm run test:dicom:cross-parser

To retain generated synthetic fixtures for investigation, set CARDIOSIGNAL_KEEP_PHASE5_FIXTURES=1 before running the command.

## 6. CI acceptance criteria

The Phase 5A CI job must run npm run check, the existing npm test regression suite, Python 3.12 with the exact pinned pydicom/NumPy dependencies, and npm run test:dicom:cross-parser without skipping the oracle. The report records oracle versions, file count, multiplex-group count, and sample count.

A green CI run demonstrates deterministic synthetic software concordance for the tested profile only.

## 7. Separate Phase 5B IOD gap register

The existing Phase 4A parser is not an IOD validator. Specific gaps to test with an independent IOD validator include:

- File Meta Information Type 1 requirements in PS3.10 Table 7.1-1, including File Meta Information Group Length (0002,0000), File Meta Information Version (0002,0001), and Implementation Class UID (0002,0012). The current parser warns rather than rejects when Group Length is absent/mismatched and does not require all Type 1 File Meta attributes.
- Waveform Module requirements in PS3.3 C.10.9 and the applicable ECG Waveform IOD: Waveform Originality (003A,0004), the Channel Definition Sequence requirements, Channel Source Sequence (003A,0208), and conditional timing/skew requirements. The current parser defaults absent Waveform Originality to unknown and does not enforce all applicable Type 1/1C rules.
- SOP Class-specific modules and conditional requirements outside the subset consumed by the parser.

This list is a gap register, not a claim that every listed condition applies identically to every object. The exact IOD and edition must be selected for each fixture/device export before issuing conformance findings.

dcmdump is a structural inspection aid; it is not the raw-value concordance oracle. Large binary values may be reported as not loaded. dciodvfy may be introduced as a separately recorded IOD-validation adapter after its version, SOP Class coverage, and exit/finding semantics have been verified. Neither tool is currently required for the Phase 5A pass criterion.

## 8. Next evidence required

After the synthetic harness passes:
1. Add legally obtained public/de-identified real ECG DICOM instances with documented provenance and checksums.
2. Run the same byte/sample comparisons and archive the full reports.
3. Run DCMTK inspection and an independently versioned IOD validator; preserve tool versions and complete diagnostics.
4. Obtain manufacturer Conformance Statements and device/firmware/configuration-specific samples.
5. Only then design physical-reference experiments for amplitude, timebase, frequency response, channel timing, and uncertainty.

## 9. References

- DICOM PS3.3, Waveform Module C.10.9: https://dicom.nema.org/medical/dicom/current/output/html/part03.html
- DICOM PS3.5: https://dicom.nema.org/medical/dicom/current/output/html/part05.html
- DICOM PS3.10, File Meta Information: https://dicom.nema.org/medical/dicom/current/output/html/part10.html
- pydicom 3.0.2 waveform guide: https://pydicom.github.io/pydicom/3.0/guides/user/working_with_waveforms.html
- pydicom 3.0.2 waveform API: https://pydicom.github.io/pydicom/3.0/reference/generated/pydicom.waveforms.numpy_handler.html
- DCMTK dcmdump documentation: https://support.dcmtk.org/docs/dcmdump.html
