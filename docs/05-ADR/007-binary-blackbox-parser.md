# ADR-007: Real binary Blackbox decoder (`.bbl` / `.bfl`)

- **Status:** Accepted
- **Date:** 2026-12-22
- **Deciders:** PilotTune maintainers
- **Related:** `docs/05-ADR/001-blackbox-parser.md`, `docs/05-ADR/006-synthetic-text-log-format.md`, `docs/03-DATA-CONTRACTS.md` §4, `docs/06-FIXTURES-AND-TESTING.md` §3.4, `[VERIFY] V-3`, `[VERIFY] V-4`

## Context

PR-1 shipped a streaming parser for PilotTune-SYNTH-1, a text Blackbox-like format used by synthetic fixtures. Real pilots bring real Betaflight binary logs (`.bbl` / `.bfl`), and the v0.1 product cannot tune anything without reading them. The binary format is documented publicly by Betaflight, and the project must stay clean-room against GPL-3.0 firmware and blackbox-tools sources.

The binary format is self-describing per session: ASCII `H key:value` headers declare the field names, signedness, predictors, and encodings, then `I`/`P`/`S`/`G`/`H`/`E` frames follow with no length or checksum. A decoder must therefore be a streaming state machine, not a fixed-layout reader.

## Decision

Add `BinaryBlackboxParser` behind the existing `IBlackboxParser`, plus `AutoDetectBlackboxParser` as the Worker default.

- **Clean-room source:** only the public Blackbox format documentation and its numeric interface facts (frame markers, predictor/encoding ids, header line names, documented bit patterns). No code, comments, or tests copied from Betaflight or blackbox-tools.
- **Streaming:** `ByteStream` is chunk-backed with mark/restore. Every frame decode is transactional: a frame that needs more bytes rewinds to its start. Results are invariant to chunk boundaries, including 1-byte chunks.
- **Supported subset, Data version 2 only:**
  - encodings `0` (SIGNED_VB), `1` (UNSIGNED_VB), `3` (NEG_14BIT), `6` (TAG8_8SVB), `7` (TAG2_3S32), `8` (TAG8_4S16), `9` (NULL);
  - predictors `0..11`, except GPS home-coordinate predictor `7`, which is rejected in v0.1 because the `G`/`H` mapping is not documented precisely enough;
  - predictor `6` (increment) is implemented as `previous + 1`, a documented v0.1 simplification, not the skipped-iteration semantics;
  - Elias-delta encodings `4`/`5` and `TAG2_3SVARIABLE` `10` are rejected with a typed diagnostic.
- **Rejected inputs are terminal diagnostics:** unsupported `Data version`, missing or unparseable firmware revision, unsupported firmware family, malformed field lists, and encodings/predictors v0.1 cannot decode. The firmware version gate runs before any field mapping.
- **Frames:** main `I`/`P` frames become `timeUs` plus raw named columns. `S`/`G`/`H` frames are decoded and discarded from their own specs. Documented `E` events are length-checked; `E 0xFF "End of log\0"` ends a session. Multi-log `.bbl` files are discovered by the documented log start marker, and inter-session bytes are reported and skipped.
- **Validation and resync:** the byte after a decoded frame must be a frame marker, and `time` must not move backwards. A rejected frame starts a resync scan for the next `I` intraframe. Damage is reported as `MALFORMED_FRAME` / `DROPPED_FRAME` issues; it is never silent.
- **Honest resync limit:** after a mid-interval cut, P-frame second-order predictors (`STRAIGHT_LINE`, `AVERAGE_2`) reference history that no longer exists. Recovery after damage is best-effort and must not be treated as trustworthy tuning data. Frames before the cut are kept, emitted time stays monotonic, and the summary carries the issues.
- **Auto-detect:** both formats start with `H` lines. `Field I name:` selects the binary decoder; `Field names:` selects the SYNTH-1 text decoder. The buffered prefix is replayed unchanged, so a delegate's result equals a direct call.
- **Identity:** `Craft name` / `craft_name`, `Firmware date` / `build_date`, and `git_hash` or a parenthesized hash inside `Firmware revision`. A wrong guess can only block the same-session gate, never fake a match.

## Consequences

### Positive

- Real `.bbl` / `.bfl` logs parse through the same streaming contract as synthetic logs, so Worker, version gate, and downstream packages need no second path.
- The decoder is pure TypeScript and replaceable by the future Rust `blackbox-log` WASM adapter (`V-4`) behind `IBlackboxParser`.
- Committed binary fixtures are small, deterministic, reviewable through their generator, and exercise multi-session, damage, truncation, time wrap, and every supported encoding.

### Negative / costs

- Real-hardware layout equality is `[VERIFY] V-3`. The committed binary fixtures are produced by PilotTune's own encoder from the public spec, so they prove encoder/decoder agreement on a self-consistent basis, not Betaflight byte equality.
- The decoder does not cover Elias-delta, `TAG2_3SVARIABLE`, GPS home-coordinate prediction, or the full increment predictor semantics.
- Resync after damage is heuristic and can lose or misdecode frames; the summary issues are the only guarantee.

## Alternatives considered

| Alternative | Why rejected |
| --- | --- |
| Ship only the SYNTH-1 text parser | The product cannot read real pilot logs; PR-6 exists for that. |
| Use or port blackbox-tools / Betaflight decoder code | GPL-3.0 contamination; violates the clean-room rule. |
| Commit real flight logs as fixtures | Privacy (craft names, GPS/home coordinates) and redistribution permission; `V-3` real logs stay opt-in and local. |
| Fixed field layout per firmware family | The format is self-describing; a fixed layout would break on every header change. |
| Load the whole log before decoding | Violates the 50–100 MB streaming requirement and the Worker transfer contract. |

## Verification

- PR-6 tests: exact round-trip against the generator's value plan for BF 4.5 and 2026.12 fixtures, family gating, multi-session start indexes, 1/3/997-byte chunk invariance, auto-detect binary vs text, unsupported-version terminal error, damage/resync reporting, truncated tail, unknown event code, 32-bit time wrap, and every supported encoder/decoder pair.
- Committed binary fixtures carry `.meta.json` provenance (synthetic, generator, seed, Apache-2.0, SHA-256, limitations, `V-3`/`V-8` notes).
- `pnpm test:real` is opt-in: `PILOTTUNE_REAL_LOGS=<dir or files>` parses local real logs in place and asserts header + summary + non-zero frames. No real log is copied or committed. `V-3` closes only when that run is documented for each accepted family.
- Real-log validation (2026-12-23, local only, logs not committed): four Betaflight **4.5.2** `.bbl` logs (`eddycek/fpvpidlab` test data, GPL-3.0 repo, data used locally only) parse end to end with zero issues through `pnpm test:real`. One 4.6 MB log decodes 109,814 main frames; the reference `blackbox_decode` (blackbox-tools) emits 109,796 rows for the same file, with the last timestamp 149.680 s vs 149.688 s (18-frame tail difference, 0.015 %). Cross-check found and fixed one real decoder bug: an I intraframe resets the predictor pair to its own values; the decoder used to shift it like a P frame, which drifted `STRAIGHT_LINE` time by one step per P frame after every I frame. Regression is covered by the synthetic round-trip fixtures (`fixtures/generators/binary-lib.mjs` now models the same rule) with an absolute-time assertion in `binary-parser.test.ts`.
- Numeric cross-check against `blackbox_decode` CSV (2026-12-23, local only, all four 4.5.2 logs, aligned by `loopIteration`): zero mismatches for `loopIteration`, `time`, `rcCommand[0..3]`, `setpoint[0..3]`, `gyroADC[0..2]` (raw and `raw * gyro_scale`), `motor[0..3]` (also inside `motorOutput`), `vbatLatest`, and `debug[0..7]`. PilotTune decoded 18/12/29/11 frames more than the reference, which dropped unreadable frames; no reference row was missing from PilotTune. This check found and fixed a `NEG_14BIT` bug: the stored value is `(-delta) mod 2^14`, so the decoder must undo the modulo (`stored 0x3FFF` is `+1`), not return `-(stored)`. A synthetic regression covers positive deltas. `gyro_scale` was `0x3f800000` (1.0) in every log, so a non-unit scale remains unverified.
- Still unvalidated for `V-3`: real **2025.12** and **2026.12+** logs, and a TinyWhoop-class log. Older logs (BF 3.1.5, 4.2.x) are correctly rejected by the version gate.

## Revisit triggers

- `V-3` closes with owner-provided real logs -> add sanitized evidence to the docs and adjust the header mapping.
- `V-4` confirms the Rust WASM adapter -> the binary TypeScript decoder remains the test oracle; the production path changes behind `IBlackboxParser`.
- A real log needs a rejected encoding or predictor -> extend the decoder with the public spec section and a fixture, never guess.
