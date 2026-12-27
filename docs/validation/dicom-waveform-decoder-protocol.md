# DICOM Waveform Data value decoder — protocol v0.2 — protocol v0.1

## Scope boundary

This component decodes the already-parsed value bytes of one DICOM Waveform Sequence multiplex group. It is **not** a DICOM Part 10 file parser, transfer-syntax transcoder, DICOM networking client, IOD conformance validator, or clinical ECG interpreter. A caller must parse the DICOM object with a conformant library, supply the transfer-syntax byte order explicitly, and pass the selected multiplex group's metadata and Waveform Data bytes.

## Standards basis

The DICOM Waveform Module defines one or more multiplex groups; channels within a multiplex group share a sampling frequency. Each channel is represented by its ordered Channel Definition Sequence item. Waveform Data samples are interleaved sample-major, channel-minor (C1S1, C2S1, …, CnS1, C1S2, …). Waveform Bits Allocated, Waveform Bits Stored and Waveform Sample Interpretation jointly determine the sample encoding. Signed samples whose stored width is smaller than allocated width must be sign-extended. See DICOM PS3.3 C.10.9 and PS3.5 8.3.

## Implemented encodings

- SB, UB: 8-bit signed/unsigned linear.
- SS, US: 16-bit signed/unsigned linear.
- SL, UL: 32-bit signed/unsigned linear.
- SV, UV: 64-bit signed/unsigned linear, only where decoded values are exactly representable as JavaScript safe integers.
- Explicit byte order supplied by the Part 10 parser and Transfer Syntax UID. Little Endian is required for non-retired Transfer Syntaxes; the Big Endian path is retained only for explicitly identified historical/retired inputs and is not a claim of current Transfer Syntax support.
- One trailing zero value-padding byte only when the expected 8-bit payload byte count is odd.

MB (mu-law) and AB (A-law) are intentionally rejected pending a separately tested G.711 decoder. Unknown and non-linear encodings are never interpreted as linear samples.

The input must be an ArrayBuffer or a one-byte typed-array view. Multi-byte numeric typed arrays are rejected: their in-memory byte order is not an acceptable substitute for the source DICOM Value Field bytes. The caller remains responsible for extracting the correct Value Field bytes and validating the element VR and Transfer Syntax.

## Channel physical conversion

Raw encoded samples are always retained. Physical mV values are produced only when Channel Sensitivity, Channel Sensitivity Units Sequence, Channel Sensitivity Correction Factor and Channel Baseline are all present, the coding scheme is UCUM, and the unit code is explicitly supported (`V`, `mV`, `uV`, `nV`). The implemented formula follows the DICOM-defined nominal sensitivity, correction multiplier and Channel Baseline offset:

`physical_mV = (encoded_sample * ChannelSensitivity * ChannelSensitivityCorrectionFactor + ChannelBaseline) * UCUM_scale_to_mV`

Unknown, non-UCUM or incomplete units preserve raw samples and produce an explicit non-conversion status.

Channel Time Skew and Channel Sample Skew are retained independently. If exactly one is supplied, its corresponding time offset is exposed. If both are supplied, both candidate representations are exposed, the canonical start offset remains null, and the consistency state is marked `not_reconciled`; the decoder does not select a preferred attribute or invent a tolerance. Channel Offset remains separate metadata. The decoder does not resample, align, interpolate or filter channels.

## Integrity and validity metadata

The SHA-256 digest is calculated over the supplied Waveform Data value bytes, including any DICOM value padding byte. The declared Waveform Padding Value is represented as a separate per-channel mask and must be null/absent or an integer in the declared stored-value range. The DICOM Value Field's even-length byte padding is not treated as a waveform sample. Channel Status, filter metadata and all enumerable attributes supplied in each parsed Channel Definition Sequence item are recursively copied into the channel metadata snapshot, including nested source-waveform, derivation, filter-characteristics and impedance sequences when the parser supplies them. Fields omitted by the upstream parser cannot be recovered here. Channel Minimum/Maximum Values are preserved as declared valid-range metadata and are not assumed to be the observed signal extrema.

## Explicit limitations

The decoder does not resolve conflicting or simultaneously supplied skew representations. When both skew attributes are present it preserves both and leaves the canonical offset unresolved. The metadata snapshot reflects the parsed channel-definition item received by this component; it does not prove that the upstream parser extracted every attribute required by a particular IOD.

- No DICOM Part 10 parsing or SOP Class/IOD validation.
- No compressed transfer syntax decoding; caller must supply decoded Waveform Data value bytes.
- No channel interpolation or alignment when skew is present.
- No physical hardware calibration or verification.
- No validation of manufacturer-specific Conformance Statements.
- No universal device compatibility claim.
- No diagnostic quality, arrhythmia, morphology or outcome prediction.
- No automatic patient identity extraction or mapping; patient/encounter authority remains external to this module.

## Required next tests

Run against de-identified, legally accessible DICOM ECG fixtures from independent toolchains and manufacturer Conformance Statements. Cover transfer syntaxes, waveform IOD variants, data lengths, channel counts, status values, padding, coded units, time skew, unsupported encodings, and raw-byte digest preservation. Any real-device profile requires a separate validation record tied to the exact model, firmware and acquisition configuration.