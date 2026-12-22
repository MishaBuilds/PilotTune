# ADR-006: Text-based Blackbox-like log format for v0.1 fixtures

- **Status:** Accepted
- **Date:** 2026-12-22
- **Deciders:** PilotTune maintainers
- **Related:** `docs/05-ADR/001-blackbox-parser.md`, `docs/03-DATA-CONTRACTS.md` §4, `docs/06-FIXTURES-AND-TESTING.md` §3.3, `[VERIFY] V-3`

## Context

PR-1 needs `.bbl` / `.bfl` inputs to exercise the streaming parser, the version gate, the Worker protocol, RX plateau detection (PR-3), and the 100 MB performance test. Real Betaflight logs cannot be committed (privacy and licensing: clean-room boundary with GPL-3.0 `betaflight/betaflight`), and a binary log encoder would duplicate decoder logic that a future Rust `blackbox-log` WASM adapter (V-4) will replace anyway.

The PR-1 design decision (already accepted, not relitigated here): PilotTune v0.1 defines its **own text-based Blackbox-like log format** for synthetic fixtures, modeled on the public Betaflight text log concept (interface facts only, clean-room).

## Decision

The v0.1 synthetic fixture format is a line-oriented UTF-8 text file:

- `H key:value` header lines. Keys include `Product`, `Firmware revision` (e.g. `Betaflight 4.5.0`), `craft_name`, `build_date`, `git_hash`, `board_info`, and `Field names` (comma-separated, `time` first, in `I` value order).
- `I v1,v2,...` intra-frame lines with values in the declared `Field names` order; `time` is integer microseconds.
- `P`, `E`, `S` lines are accepted loosely (no columns, no warning).
- `G` and unknown line types are skipped with a `MALFORMED_FRAME` warning; the `ParseIssue` union has no dedicated code for a known-but-unsupported frame type, so the closest code plus an explicit message was chosen and documented in the parser.
- Multi-session: any `H` line after frames opens a new session header block. A new `header` event is emitted and batches continue with a global `startIndex`. The parse-level identity anchor is the first session's header. A second session with a different firmware family is a terminal `VERSION_UNSUPPORTED` error carrying the second session's raw version.
- The version gate runs on `H Firmware revision` before any column mapping; `Field names` must exist, be non-empty, duplicate-free, and start with `time`, otherwise `MALFORMED_HEADER`.
- A stream cut inside a header block before any version line is `MALFORMED_HEADER`; a truncated final frame line is a non-fatal `DROPPED_FRAME` warning with the frames before the cut kept.
- The `time` column is exposed as `batch.timeUs`; `batch.columns` carries every other declared field name. No column is ever filled with synthetic values.

## Consequences

### Positive

- Fixtures are reviewable text, tiny (< 250 KB), deterministic (seeded PRNG), and regenerate via committed generators in `fixtures/generators/`.
- The same format drives the 100 MB performance test (generated into the OS temp directory, never committed).
- The parser stays a pure TypeScript state machine with chunk-boundary invariance, replaceable later by the WASM adapter behind `IBlackboxParser`.

### Negative / costs

- The format is not a real Betaflight log; header/field layout fidelity to real 4.5 / 2026.x logs remains `[VERIFY] V-3`. Until V-3 closes with real fixtures, no consumer may treat the synthetic layout as a confirmed Betaflight fact.
- RX plateau structure in fixtures is synthetic (repeated `rcCommand` values between updates at a modeled RX rate); PR-3 must not calibrate detection thresholds against it.

## Alternatives considered

| Alternative | Why rejected |
| --- | --- |
| Commit real logs | Privacy (craft names, GPS) and redistribution permission; also GPL-adjacent provenance risk |
| Binary `.bbl` encoder in bb-parser | Duplicates decoder work the WASM path replaces (V-4); larger review surface in PR-1 |
| Skip log fixtures until real ones exist | PR-1/PR-3 testpack requires parseable logs now; V-3 has no owner-provided fixtures yet |

## Verification

- PR-1 tests: fixture end-to-end parses, raw header retention, chunk invariance (1-byte), multi-session, truncation, Worker protocol, and the docs/04 §11 performance method.
- Fixtures carry `.meta.json` provenance (synthetic, generator, seed, Apache-2.0, SHA-256, limitations, V-3 note).

## Revisit triggers

- V-3 closes with real 4.5 / 2026.x header fixtures -> add real-layout fixtures and, if needed, a layout adapter; keep the synthetic format for performance tests.
- V-4 confirms the Rust WASM adapter -> the synthetic format remains the test-pack input; only the production decode path changes behind `IBlackboxParser`.

## Amendment (PR-5, 2026-12-22): PilotTune-SYNTH-1 scale headers

Both synthetic `.bbl` fixtures gained header keys declaring the synthetic family's own raw-to-normalized scales:

```text
H Log format:PilotTune-SYNTH-1
H rc_full_scale:500
H throttle_min:1000
H throttle_max:2000
H gyro_full_scale_dps:2000
H motor_min:1000
H motor_max:2000
```

Values match the generators' actual raw ranges: `rcCommand` axes stay within ±500, throttle within `[1000, 2000]`, gyro within ±2000, and motor outputs are clamped to `[1000, 2000]`.

These headers exist so the app can build `RcCommandScale {source: 'verified-adapter', verified: true}`, `GyroStream.fullScaleDps`, and a normalized `MotorStream` **by construction for the PilotTune-SYNTH-1 family only**: the same generator that writes the values defines the ranges, so the mapping is self-consistent and reproducible. They are not Betaflight facts.

Consequences:

- `RcCommandScale`, gyro full scale, and motor normalization are **verified for the PilotTune-SYNTH-1 synthetic family only**; stick-normalized metrics, throttle curve, gyro clipping, and motor checks may run on these fixtures.
- Real Betaflight logs remain `[VERIFY] V-8` open: an app seeing a foreign or absent `Log format` must treat the scales as unavailable (`INPUT_SCALE_UNAVAILABLE` / `insufficient-data`), never guessed.
- The amendment changes no parser behavior: unknown `H` keys were already retained verbatim in `rawHeaders`.
