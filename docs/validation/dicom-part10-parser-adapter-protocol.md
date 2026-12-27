# DICOM Part 10 ECG Waveform Parser Adapter — protocol v0.1

## Normative baseline

The profile is reconciled against the current DICOM editions by Part, rather than assuming one edition number applies to the entire Standard: PS3.3 2026e C.10.9 (Waveform Module), PS3.5 2026d Sections 6.2, 7, 8.3 and 10/Annex A (Value Encoding, Part 10 transfer syntax behavior and Waveform Data encoding), PS3.6 2026e (Data Element and UID registries), and PS3.10 2026d Section 7.1 (Part 10 File Meta Information). Re-check the exact editions at every standards-baseline change. This profile does not claim conformance to all conditions or IOD modules in those editions.

## Purpose and boundary

Phase 4A introduces an in-memory DICOM Part 10 parser profile for ECG Waveform Storage objects and an adapter to the existing Phase 3 Waveform Data value decoder. It is an acquisition parser spike, not a general-purpose DICOM implementation, not a complete DICOM IOD validator, and not a clinical ECG interpretation system.

The adapter supports the following ECG Storage SOP Classes:

- 12-lead ECG Waveform Storage — `1.2.840.10008.5.1.4.1.1.9.1.1`
- General ECG Waveform Storage — `1.2.840.10008.5.1.4.1.1.9.1.2`
- Ambulatory ECG Waveform Storage — `1.2.840.10008.5.1.4.1.1.9.1.3`
- General 32-bit ECG Waveform Storage — `1.2.840.10008.5.1.4.1.1.9.1.4`

Other SOP Classes are rejected. Device-specific binary exports and non-DICOM formats require separate adapters and contracts.

## Supported Part 10 transfer syntaxes

- Implicit VR Little Endian — `1.2.840.10008.1.2`
- Explicit VR Little Endian — `1.2.840.10008.1.2.1`
- Deflated Explicit VR Little Endian — `1.2.840.10008.1.2.1.99`, using raw DEFLATE and a configurable inflated-data-set limit (256 MiB by default)

Explicit VR Big Endian is retired and deliberately outside this first profile. Encapsulated/compressed transfer syntaxes, private transfer syntaxes, and unsupported encodings are rejected instead of guessed or silently normalized.

## Parsed profile

The parser reads the Part 10 preamble and `DICM` prefix, the Explicit VR Little Endian File Meta Information group, Transfer Syntax UID, Data Set SOP Class/Instance UIDs, Waveform Sequence, multiplex group fields, Channel Definition Sequence, coded sensitivity units, and Waveform Data value bytes. It preserves Multiplex Group Time Offset and Trigger Time Offset in milliseconds, Trigger Sample Position as a one-based sample index, Channel Time Skew in seconds, Channel Sample Skew in samples, and Channel Offset in seconds; no time unit is silently substituted for another.

It checks:

- File Meta / Data Set SOP Class and SOP Instance UID agreement when both values are present.
- Positive channel count, sample count and sampling frequency.
- Waveform Bits Allocated, the actual Waveform Bits Stored attribute (003A,021A), and Waveform Sample Interpretation compatibility for SB/UB/SS/US/SL/UL/SV/UV.
- Timing fields retain their DICOM units: multiplex/trigger offsets in milliseconds; channel time skew/offset in seconds; sample skew and trigger position in samples.
- Even Value Field lengths, duplicate tag rejection within a data set/item, exact parent/sequence/item boundaries, and Waveform Data byte length equal to channels × samples × bytes/sample (with only the required trailing NULL value pad when that payload length is odd). Waveform Bits Stored must be between 1 and Waveform Bits Allocated; it is never silently equated to Bits Allocated.
- Channel Definition Sequence item count against Number of Waveform Channels.
- Waveform Data VR: OB for 8-bit samples and OW for wider sample encodings; Waveform Padding Value must use the same VR.
- Defined- and undefined-length sequence/item boundaries and zero-length delimiters.
- Declared value lengths against their containing data set/item boundaries.
- Scalar VM=1 for the waveform metadata consumed by this profile; multi-valued scalar metadata is rejected rather than silently taking its first entry.
- Element count, nesting depth and deflate output limits.

For Implicit VR, this profile has an explicit mini-dictionary for the ECG waveform tags it consumes and the coded-unit sequence. It is not a complete PS3.6 dictionary. A defined-length element outside that profile can be skipped/read as raw bytes; an unrecognized undefined-length Implicit VR value is rejected because the parser cannot safely determine whether it is a sequence.

Only the default DICOM character repertoire (`ISO_IR 6`) and UTF-8 (`ISO_IR 192`) are accepted in this profile. Text bytes are checked against the declared repertoire and ill-formed UTF-8 is rejected. Other Specific Character Set values are rejected; this implementation is not a complete DICOM character-set transcoder.

## Waveform bits and padding

The Waveform Module includes the distinct Waveform Bits Stored attribute (003A,021A). It also defines Multiplex Group Time Offset (0018,1068) and Trigger Time Offset (0018,1069) in milliseconds, Trigger Sample Position (0018,106E) as a one-based sample position, Channel Time Skew (003A,0214) in seconds, Channel Sample Skew (003A,0215) in samples, and Channel Offset (003A,0218) in seconds. The adapter preserves these distinct units without silently converting or aligning channels. The parser reads it and validates `1 <= WaveformBitsStored <= WaveformBitsAllocated`; the adapter passes that exact value to the Phase 3 decoder so sub-word sign extension and stored-range checks remain effective.

The Waveform Data Value Field is hashed by the Phase 3 decoder, including any DICOM even-length value padding byte. The declared Waveform Padding Value uses the VR selected for Waveform Data and is interpreted using Waveform Sample Interpretation; it is passed separately to the decoder as a per-sample mask. The even-length Value Field pad byte is not treated as a sample.

## Provenance and diagnostics

The adapter returns:

- SHA-256 of the entire received Part 10 file, including File Meta and value padding.
- Allowlisted non-patient acquisition/device provenance: Manufacturer, model, serial number, Device UID/ID, software versions, station, protocol, modality and acquisition date/time. Patient Name, Patient ID and other patient identifiers are not copied into this adapter result.
- A tag-keyed snapshot of parsed File Meta and waveform-group attributes, including VR and value length; bulk waveform bytes are represented by byte-length descriptors and hashes, not duplicated into JSON metadata.
- The Transfer Syntax UID/name, SOP Class/Instance UIDs and Data Set byte length.
- Waveform Data VR, value offset/length/offset-space and raw-value SHA-256.
- The Phase 3 decoded channel arrays, calibration status and metadata snapshots.
- File Meta Group Length warnings where the group can still be delimited structurally.
- An explicit `iodValidation.status = not_performed` and `clinicalInterpretation.status = not_performed`.

For uncompressed transfer syntaxes, element/value offsets are measured from the first byte of the Data Set immediately after File Meta Information (`dataset_byte_stream`), not from absolute file byte zero. For Deflated Explicit VR Little Endian, offsets are measured from the first byte of the inflated Data Set (`inflated_dataset`). The result reports `offsetSpace` so callers cannot confuse the two coordinate systems. `fileMeta.byteOffsetOfDataset` supplies the original file position of the uncompressed Data Set.

The parser operates on an already available in-memory byte buffer; it is not a streaming or zero-copy file/HTTP source API. Waveform values are views into the caller's input bytes until the decoder consumes them. Callers must not mutate the input buffer during parsing/decoding.

## Explicit non-goals

- Full PS3.3 IOD conformance or conditional Type 1C/2C validation.
- Full PS3.6 dictionary and arbitrary private-creator/private-VR handling.
- General Specific Character Set support.
- Explicit VR Big Endian, compressed/encapsulated transfer syntaxes, or private transfer syntaxes.
- DICOM networking, PACS query/retrieve, or DIMSE association handling.
- Streaming reads of very large files or DICOMweb multipart processing.
- Hardware calibration, ECG signal-quality certification, filtering/resampling/alignment, morphology interpretation, diagnosis or prognosis.

A successful parse means only that this constrained parser profile could extract the required structure and waveform values. It does not mean the object conforms to the full IOD, the source device is calibrated, the signal is diagnostically adequate, or the output is clinically validated.

## Synthetic verification

The fixtures under `tests/fixtures/` are generated in memory and contain fictional UIDs and deterministic synthetic sample values. They cover Explicit/Implicit VR Little Endian, Deflated Explicit VR Little Endian, undefined-length sequence/item delimiters, 8-bit even-length padding, multiple channels, multiple multiplex groups, all eight linear sample interpretations, sub-word sign extension, mismatched VR, malformed lengths and resource limits. No real patient information or clinical ECG files are stored in Git.

These tests verify parser/adapter software behavior only. They are not external parser concordance evidence.

## Required Phase 4B work

1. Compare the same lawful public/de-identified ECG fixtures with pydicom and DCMTK; compare exact raw Waveform Data bytes before comparing decoded samples.
2. Evaluate an IOD validator independently, recording its edition, SOP Class coverage, conditional-rule limitations and findings.
3. Expand fixture coverage to every supported ECG SOP Class, multiple multiplex groups, multiple channels, all eight linear sample interpretations, every supported transfer syntax, and malformed nested sequences.
4. Obtain manufacturer Conformance Statements and validate model/firmware-specific exports under documented permissions.
5. Add streaming/file-source parsing only after bounded-memory and offset semantics have been specified and tested.

## Normative references

- DICOM PS3.3, Waveform Module C.10.9 and ECG Waveform IODs.
- DICOM PS3.5, data element encoding, transfer syntaxes, Waveform Data encoding §8.3 and Deflated Explicit VR Little Endian Annex A.5.
- DICOM PS3.10, Part 10 media storage file format §7.

The applicable edition of each DICOM part must be recorded independently in the evidence register; a single edition label must not be applied to all parts without verification.
