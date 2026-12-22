# ADR-001: Streaming Blackbox parser behind `IBlackboxParser`

- **Status:** Accepted
- **Date:** 2026-12-22
- **Deciders:** PilotTune maintainers
- **Related:** `docs/02-ARCHITECTURE.md` §5, `docs/03-DATA-CONTRACTS.md` §4, `docs/04-ALGORITHMS-AND-TESTPACK.md` §11

## Context

PilotTune must read Betaflight Blackbox logs (`.bbl` / `.bfl`) that are commonly 50–100 MB. The app is a client-side PWA served from static hosting. Blocking the main thread or retaining a full decoded log would freeze the UI and increase memory use.

Additional constraints:

- Betaflight 4.5, 2025.12, and 2026.12+ are target families. Their log headers and fields can differ; the 4.5 vs 2026.x delta for `motor` / `setpoint` / `rcCommand` is `[VERIFY] V-3`.
- The version gate must run before any key or column mapping.
- v0.1 must not require `SharedArrayBuffer` or COOP/COEP headers.
- `betaflight/betaflight` and `betaflight/betaflight-app` are GPL-3.0 and cannot be copied.
- A Rust `blackbox-log` WASM adapter is a possible future implementation, but support for 2025.12+ / 2026.12 (PR #168) is `[VERIFY] V-4`.

## Decision

1. Implement the first parser in **pure TypeScript** behind the `IBlackboxParser` interface:

   ```ts
   parse(
     input: AsyncIterable<Uint8Array>,
     options?: ParseOptions,
   ): AsyncIterable<ParseEvent>;
   ```

2. Parse a **streaming, chunked async iterator** inside a Web Worker.
   - Main thread slices the file into 1 MiB chunks (max 4 MiB).
   - Each `ArrayBuffer` is sent with `postMessage(message, [buffer])` and is detached on the main thread.
   - At most two unacknowledged chunks are in flight; the Worker acknowledges consumed chunks.
   - Parsed batches are columnar typed arrays and are transferred back.
   - No full-file read and no full decoded log retention on the main thread.

3. Make the first parser stage the **version gate**:
   - Detect `# version` / the log header before mapping columns.
   - Accept BF `4.5.x`, `2025.12.x`, and `2026.12.x+`; reject other versions.
   - A successful parse emits `header` before any `batch`, then ends with `summary`.
   - An unsupported version emits a single terminal `error` event with no `header`, `batch`, or `summary`; the Worker maps it to an `error` response.
   - Keep raw headers, raw version text, and discovered field names.

4. Use versioned field mapping after the gate. Column names are discovered from the header; they are not hard-coded from one firmware family. Header differences are resolved with fixtures collected under `V-3`.

5. Keep `IBlackboxParser` as the replacement seam for a future **Rust `blackbox-log` WASM** adapter. The WASM path is not part of v0.1 and must pass license review and `V-4`.

6. Do not use `SharedArrayBuffer` in v0.1. Worker communication uses structured cloning with transfer lists only.

## Consequences

### Positive

- Large logs can be processed without freezing the main thread or requiring COOP/COEP.
- Pure TypeScript core is easy to test in Node and Vitest without a browser.
- Raw headers/version retention supports diagnostics and future firmware families.
- A future WASM parser can be swapped in without changing UI or downstream contracts.

### Negative / costs

- Chunk-boundary state machines for text and binary Blackbox formats are harder than whole-buffer parsing.
- Worker protocol and backpressure need dedicated tests.
- Resampling/decoding of irregular logs remains the consumer's responsibility; the parser returns columnar batches, not final streams.
- Pure TS performance may be lower than Rust WASM on very large logs; the performance test defines the acceptable baseline.

## Alternatives considered

| Alternative | Why rejected |
| --- | --- |
| Parse on the main thread | Freezes UI on 50–100 MB logs; blocks rendering and file I/O |
| Read whole file into memory and parse synchronously | Peak memory too high; defeats the 100 MB requirement |
| Adopt Rust `blackbox-log` WASM immediately | Support for 2025.12+/2026.12 (`V-4`) unconfirmed; adds build/WASM complexity before the seam is proven |
| Reuse Betaflight decoder/application code | GPL-3.0; forbidden in this Apache-2.0 repository |
| Use `SharedArrayBuffer` for zero-copy sharing | v0.1 must run on static hosting without COOP/COEP headers |

## Verification

- PR-1 tests: version-gate accept/reject matrix, event ordering, chunk-boundary invariance (including 1-byte chunks), raw header retention, two synthetic fixtures, Worker backpressure/transfer tests, 100 MB generated stream test in `docs/04-ALGORITHMS-AND-TESTPACK.md` §10.2 and §11.
- `docs/06-FIXTURES-AND-TESTING.md` defines fixture provenance and golden output rules.

## Revisit triggers

- `V-4` confirms `blackbox-log` support for 2025.12+ / 2026.12 and pure TS performance misses the budget on 100 MB logs -> evaluate a WASM adapter behind the same interface.
- `V-3` reveals layout differences that cannot fit the columnar batch contract -> update contracts and fixtures before changing field mapping.
- Static hosting constraints change and `SharedArrayBuffer` becomes optional v0.2+; it still must not become required for core parsing.
