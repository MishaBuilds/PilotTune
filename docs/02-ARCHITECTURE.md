# Architecture

| Field | Value |
| --- | --- |
| Status | Accepted for PR-0 |
| Date | 2026-12-22 |
| Scope | v0.1 architecture plus the v0.2 alpha additions (experimental WebSerial, local fleet history), with explicit v0.3 extension points |
| Related ADRs | `docs/05-ADR/001` … `007` |

## 1. Architectural principles

1. **Local-only core.** Parsing, DSP, metrics, rules, and CLI generation run in the browser. There is no mandatory backend, account, or LLM.
2. **Pure domain libraries at the center.** Parsing, signal processing, stick metrics, and tuning rules are pure TypeScript behind explicit contracts. Browser APIs stay at the edges.
3. **Version gate first.** A firmware version is detected and accepted before any CLI key or log column is normalized.
4. **Evidence before recommendations.** Same-session backup matching, mechanical health, confirmed labels, and quality flags gate every write recommendation.
5. **Streams are not interchangeable.** Raw stick input, `rcCommand`, `setpoint`, and gyro data keep separate types and consumers.
6. **Static-host friendly.** v0.1 uses no `SharedArrayBuffer`, so it does not require COOP/COEP headers. WebSerial is absent from v0.1.
7. **Replaceable parser seam.** Pure TypeScript parsing sits behind `IBlackboxParser`, leaving the Rust `blackbox-log` WASM adapter as a documented return path.

## 2. System context

```mermaid
flowchart LR
  Pilot([Pilot])

  subgraph Browser["Browser — local-only PWA on static hosting"]
    UI["apps/web<br/>Vue 3 + Pinia + Vite"]
    Parser["@pilottune/bb-parser<br/>Worker + streaming parser"]
    Stick["@pilottune/stick-capture<br/>Gamepad / WebHID"]
    DSP["@pilottune/dsp-engine<br/>FFT / Step Response / hints"]
    Rules["@pilottune/tuner-rules<br/>adapters / gates / clamps"]
    FC["@pilottune/fc-client<br/>v0.2 WebSerial boundary (mock-tested)"]
    Project["Project JSON<br/>export / import"]
  end

  LocalFiles["Local .bbl / .bfl,<br/>diff all, clipboard"] <--> UI
  UI <--> Project
  UI <-->|"chunks + Transferable buffers"| Parser
  UI --> DSP
  UI --> Stick
  UI --> Rules
  Stick --> Rules
  DSP --> Rules
  UI <-->|"Gamepad API / WebHID"| Hardware["Radio / USB controller"]
  FC -. "v0.2 only: WebSerial" .-> FlightController["Flight controller"]
  UI -. "v0.3 optional: BYOK / Ollama" .-> LLM["LLM plugin"]
```

v0.1 has no arrow from `apps/web` to `fc-client` at runtime. v0.2 adds one optional arrow, used only from the explicit WebSerial panel. The optional LLM plugin is v0.3 and is not part of the core runtime graph. The offline Field Conductor audio test-pack coach is an optional v0.2 alpha panel; it is not required for parsing, analysis, or tuning.

## 3. Full Loop Mode data flow

```mermaid
flowchart TD
  A["Import diff all"] --> B["Raw CLI snapshot<br/>version tag + identity + SHA-256"]
  C["Import .bbl / .bfl"] --> D["Web Worker<br/>chunked stream parsing"]
  D --> E{"Version gate<br/>before key mapping"}
  E -- unsupported --> X["Reject version<br/>keep raw version in diagnostic"]
  E -- supported --> F["Parser events<br/>header, columnar batches, summary"]
  B --> G["Same-session gate"]
  F --> G
  G -- "mismatch / insufficient identity" --> Y["Write recommendations blocked"]
  G -- verified --> L["Tuner rules"]
  F --> H["Manual timeline labeling<br/>8 maneuvers"]
  H --> H2["Heuristic suggestions only<br/>suggestedByHeuristic = true; unconfirmed excluded"]
  H --> I["Mechanical Health Check"]
  I -- "fail / insufficient" --> I2["Aggressive tuning blocked"]
  I -- pass --> L
  F --> J["DSP: FFT + Step Response<br/>grouped by Hover / Punch-outs / Split-S"]
  H --> J
  F --> K["Pilot metrics in continuous time<br/>CPR / CMV / MDI / tremor / throttle / Roll+Yaw"]
  H --> K
  J --> L
  K --> L
  L --> M["Conflict resolver → hard step clamps"]
  M --> N["Report + CLI block + rollback block"]
```

The diagram is a conceptual flow. Every arrow into `Tuner rules` passes a complete input snapshot and quality flags; `apps/web` performs that adaptation. A rule with missing required input does not invent defaults.

## 4. Module boundaries

| Module | Owns | Must not own | PR |
| --- | --- | --- | --- |
| `packages/bb-parser` | `IBlackboxParser`, streaming chunk parser, text and binary Blackbox decoders with auto-detect, firmware version gate, `diff all` parser, header/identity extraction, Worker protocol | DSP, tuning policy, Vue UI, network calls | PR-1, PR-6 |
| `packages/dsp-engine` | Welch FFT, step-response estimation, maneuver segmentation hints, DSP quality flags | File I/O, CLI parsing, firmware key mapping, tuning deltas | PR-2 |
| `packages/stick-capture` | Gamepad/WebHID capture adapters, `RawStickStream`, RX plateau/update detection for `BlackboxRcCommandStream`, `CPR` / `CMV` / `MDI` / tremor / throttle curve / `Roll+Yaw` metrics | FC write, WebSerial, parser internals, tuner rules | PR-3 |
| `packages/tuner-rules` | BF 4.5 / 2025.12 / 2026.12+ adapters, `diff all` audit, same-session gate, Mechanical Health policy, profile-weighted rules, conflict resolver, hard clamps, CLI and rollback generation | Raw parsing, signal processing, DOM APIs, automatic FC write | PR-4 |
| `packages/fc-client` | v0.2 WebSerial boundary: MSP v1 metadata reads, CLI backup/status reads, guarded CLI apply/rollback and separate save, injectable transport | Any v0.1 runtime behavior, tuning policy, UI | PR-10 |
| `apps/web` | Vue 3 + Pinia UI, Worker lifecycle, file/clipboard I/O, playback timeline, report, copy actions, JSON export/import, optional WebSerial panel, IndexedDB fleet history | Duplicated DSP, rule logic, parser state machines, hidden defaults | PR-5, PR-10, PR-11 |

**Dependency direction**

- `apps/web` is the only composition root. It depends on the workspace packages and adapts their outputs at the rule boundary.
- `bb-parser`, `dsp-engine`, `stick-capture`, and `tuner-rules` have no runtime dependency on each other. They exchange plain contract DTOs defined in `docs/03-DATA-CONTRACTS.md`.
- Type-only sharing is allowed when it does not create a runtime cycle; the preferred pattern is for the consumer package to declare the structural input DTO it needs.
- `fc-client` is imported only by the explicit, optional v0.2 WebSerial panel in `apps/web`; no v0.1 flow depends on it.
- No package imports from `apps/web`.

## 5. Blackbox parser and streaming boundary

### 5.1 Seam

```ts
export interface IBlackboxParser {
  parse(
    input: AsyncIterable<Uint8Array>,
    options?: ParseOptions,
  ): AsyncIterable<ParseEvent>;
}
```

`ParseEvent` is a discriminated union of `header`, `batch`, `summary`, or `error`. PR-1 finalizes the payload types; the stable invariants are:

- A successful parse emits `header` first, then zero or more `batch` events, then `summary`.
- The version gate runs on the header before any field mapping. Unsupported or missing version emits a single terminal `error` event and no `header`, `batch`, or `summary`; no normalized batches exist.
- `error` is terminal for both direct parser callers and the Worker protocol (the Worker maps it to an `error` response).
- Frames are delivered as columnar typed arrays so batches can be transferred without per-sample object allocation.
- Column names are discovered from the log header, not assumed from one firmware family. Differences between 4.5 and 2026.x are tracked in `[VERIFY] V-3`.
- Raw header fields and raw version text are retained in the header contract.

### 5.2 Worker streaming

1. `apps/web` passes a `File` slice size of 1 MiB (maximum 4 MiB) per chunk to the parser Worker.
2. For each chunk, the main thread calls `file.slice(offset, end).arrayBuffer()` and posts it with `postMessage(message, [buffer])`. The `ArrayBuffer` is transferred, not copied.
3. The Worker pushes the buffer into an async queue that implements `AsyncIterable<Uint8Array>` and consumes it with `IBlackboxParser.parse`.
4. The Worker allows at most two chunks in flight. It posts an acknowledgement after each chunk is consumed, giving backpressure to the main thread.
5. Decoded frame batches are returned as transferable columnar buffers. The main thread retains summaries and bounded views needed by the UI; it does not keep the entire decoded log.
6. Cancellation uses an `AbortSignal` in the Worker and `worker.terminate()` as the final fallback.

The Worker refines the async iterator; it does not defeat streaming. No code path reads a 50–100 MB log into a single main-thread array.

### 5.3 Return path

The Rust `blackbox-log` WASM implementation can replace the pure TypeScript parser behind `IBlackboxParser`. This is not part of v0.1. Its support for 2025.12+ / 2026.12 and upstream PR #168 are `[VERIFY] V-4`; any adapter also requires a license review.

## 6. Stream topology

```mermaid
flowchart LR
  GP["Gamepad API"] --> Raw["RawStickStream<br/>pre-rates, pre-throttle-curve"]
  HID["WebHID"] --> Raw

  RC["rcCommand[0..2] pre-rates / pre-mixer<br/>rcCommand[3] post-throttle-curve"] --> RCS["BlackboxRcCommandStream"]
  SP["setpoint (deg/s)<br/>post-rates, post-RC-smoothing"] --> SPS["SetpointStream"]
  GY["gyro / unfiltered gyro"] --> GYS["GyroStream"]

  Raw --> PM["Pilot metrics<br/>CPR / CMV / MDI / tremor / throttle / Roll+Yaw"]
  RCS --> PM
  RCS --> RX["RX plateau + update detection"]

  SPS --> STEP["Step Response"]
  GYS --> STEP
  GYS --> FFT["FFT (gyro only)"]
  GYS --> HEALTH["Mechanical Health"]
  SPS --> CAM["Roll+Yaw camera transform"]
  SPS --> HINT["Maneuver hint features"]
```

### Stream rules

| Stream | Source | Stage | Allowed consumers |
| --- | --- | --- | --- |
| `RawStickStream` | Gamepad API, WebHID | Pre-rates, pre-throttle-curve | Stick-First pilot metrics, rate-response evidence |
| `BlackboxRcCommandStream` | `rcCommand[0..2]`, `rcCommand[3]` | Axes 0–2 pre-rates / pre-mixer; throttle post-throttle-curve | Full Loop pilot metrics, RC update detection |
| `SetpointStream` | `setpoint` | Post-rates, post-RC-smoothing, deg/s | Step Response, `Roll+Yaw`, maneuver hint features |
| `GyroStream` | `gyroADC` and unfiltered gyro | Filtered / raw gyro, deg/s | FFT (only gyro input), Step Response, mechanical health |

- Never feed `SetpointStream` to stick-precision metrics.
- Never feed `SetpointStream` or `rcCommand` to FFT. FFT uses `GyroStream` only.
- Never feed `rcCommand` to Step Response as a substitute for `setpoint`.
- `rcCommand[3]` is post-throttle-curve. `RawStickStream` throttle is pre-throttle-curve. The throttle curve metric records which phase it used.
- Raw-to-standard scales (`rcCommand`, `GyroStream.fullScaleDps`, motor outputs) are `[VERIFY] V-8`. Missing or unverified scales disable the dependent metric or make the health check `insufficient-data`; they are never guessed.
- AXES are body-frame unless explicitly converted to camera frame.

### RX update detection

`BlackboxRcCommandStream` is updated at RX packet rate, not Blackbox frame rate. The log may contain multiple identical frames between RX updates (plateaus). Detection:

1. Form the tuple of raw `rcCommand[0..3]` values per log frame.
2. Mark an RX update when the tuple changes from the previous frame.
3. Compute `effectiveRxRateHz` from update timestamps, excluding gaps longer than 250 ms and requiring enough updates.
4. If nearly every log frame changes, RX rate is at or above log rate; report `reliable: false` with `RX_RATE_AT_OR_ABOVE_LOG_RATE` and treat the observed rate as a lower bound.
5. If updates are too sparse, report `TOO_FEW_UPDATES`.

Details and contract fields are in `docs/03-DATA-CONTRACTS.md` and `docs/04-ALGORITHMS-AND-TESTPACK.md`.

## 7. Tuner pipeline and gates

```text
Validated inputs + quality flags
  → choose firmware adapter by BetaflightVersion
  → audit settings / hardware / Stick-First inputs / mechanical health
  → same-session gate (Full Loop) or backup-tagged input check (Stick-First)
  → collect rule proposals (profile-weighted; Stick-First = safe rules only)
  → conflict resolver (one final value per CLI key)
  → hard change-step clamps
  → CLI block + rollback CLI block
  → explainable ChangePlan
```

Gate precedence is strict:

1. **Version gate** must pass before any adapter is selected.
2. **Backup/session gate:** Full Loop requires a same-session `verified` pair before any write recommendation or CLI block. Stick-First requires backup-tagged mode (`not-applicable-stick-first`) plus non-null `StickFirstAudit`, `StickCaptureRecord`, and `FlightSymptomQuestionnaire`.
3. **Mechanical Health Check** must return `scope: 'full-loop'` + `status: 'pass'` before aggressive rules may run. Any non-pass result blocks all aggressive rules (including RPM-filter rules); safe rules may still produce a plan. Stick-First reports are `scope: 'stick-first'`, `status: 'insufficient-data'`, `aggressiveTuningAllowed: false` and never offer aggressive rules.
4. **Manual labels** are required for labeled maneuver analyses and for label-dependent rules. Heuristic-only segments are ignored.
5. **Hard clamps** run after conflict resolution and cannot be disabled by a rule or profile weight. Safety resets (for example the feedforward-transition conflict rule) are explicit and recorded.

### ChangePlan rules

- One final delta per CLI key, with `oldValue`, `newValue`, `reasonCode`, `confidence`, and `riskLevel`.
- `oldValue` and `newValue` are raw CLI tokens. Numeric helpers use `Number.isFinite`; `0` is preserved.
- If a requested change exceeds a hard clamp, store the clamped value, set `clamped: true`, and keep `requestedValue` for transparency.
- `diagnostics` carries non-blocking findings (`MISSING_CLI_VALUE` on a skipped rule, `CONFLICT_NO_CHANGE`, suppressed aggressive rules). It never empties an allowed plan.
- If any **blocker** exists, `writeRecommendationsAllowed` is `false`, no CLI block is generated, and deltas are empty. Diagnostics are not blockers.
- The rollback block restores every changed key to its exact old token.
- Output is clipboard-ready text only. v0.1 never opens a serial port or sends CLI to a flight controller.

## 8. State, persistence, and export

- v0.1 keeps the active project in memory in Pinia and persists only through explicit JSON file export/import.
- v0.2 adds a thin IndexedDB repository in `apps/web` (`fleet-db.ts`, schema v1: `quads`, `sessions` with a `by-quad` index). It stores the same `SessionRecordV1` shape as project JSON plus a compact FFT snapshot. When IndexedDB is unavailable or blocked, it resolves to null and the JSON path remains.
- `PilotTuneProjectV1` stores schema version, export metadata, session settings, raw `diff all`, Stick-First audit/capture/questionnaire records, segments, computed summaries, and plans.
- Raw `.bbl` / `.bfl` buffers are not embedded in project JSON. Store file name, byte length, and SHA-256; the user re-imports the log to replay it. This keeps exports small and avoids duplicating sensitive flight data. Stick capture is stored as JSON-safe number arrays (`StickCaptureRecord`), not typed arrays.
- JSON import validates `schemaVersion` and all required fields before replacing state. Unknown newer versions are rejected with a clear error.

## 9. Security, privacy, and offline behavior

- v0.1 bundle performs no runtime network requests. No remote fonts, CDNs, analytics, or third-party scripts.
- File input is parsed as untrusted data. Parser errors are diagnostics, not uncaught exceptions that break the UI.
- No `innerHTML` or template injection from file names, craft names, or CLI text.
- Clipboard write uses `navigator.clipboard.writeText` only inside a user gesture, with a fallback selection UI if permission is denied.
- Project JSON import treats all fields as untrusted and validates enums, ranges, and finite numbers.
- PWA service worker and manifest are delivered in PR-5 for offline app shell caching. They must not cache remote resources.
- No `SharedArrayBuffer`; no COOP/COEP requirement on the static host.

## 10. Performance and reliability budgets

| Concern | Design budget | Verification |
| --- | --- | --- |
| Chunk transfer | 1 MiB default, ≤ 4 MiB per chunk, ≤ 2 chunks in flight | Unit test on Worker protocol / fake port |
| Main-thread work | Per-message parse dispatch stays small; no full decoded log retained | Long synthetic log test; heap growth bounded |
| Large log | 50–100 MB log processed via streaming chunks | Generated 100 MB fixture in PR-1 performance test |
| FFT segment | 256–1024 samples power of two, selected by sample rate | DFT/PSD golden tests with known sine waves |
| Timebase | All time values monotonic seconds; no frame-count shortcuts | Continuous-time invariance tests |
| Scroll / timeline | Time-series views are downsampled for rendering | Browser interaction check in PR-5 |

## 11. Failure handling

- Expected failures use discriminated union errors with stable `code` values: unsupported version, malformed log, missing CLI value, identity mismatch, low RX rate, mechanical health failure, clamp violation, invalid export schema.
- No fallback to an assumed firmware version, assumed default, or assumed camera angle. Missing `camera_angle` disables the camera-frame view until the user supplies it; `0` is accepted as a real value.
- A failed gate still allows the user to view diagnostics and raw evidence, but not to receive write recommendations.

## 12. Extension points

| Version | Extension | Boundary |
| --- | --- | --- |
| v0.2 | WebSerial MSP v1 metadata and guarded CLI | `fc-client` behind a transport interface, invoked only by explicit user action. Implemented experimentally; **mock-tested only, no real-FC validation**. |
| v0.2 | Chirp / Autotune 2026.12 data | New reader in `bb-parser` / `tuner-rules` after `[VERIFY] V-1`, `V-2` |
| v0.2 | Fleet history | IndexedDB repository in `apps/web`, same `SessionRecordV1` shape. Implemented in `0.2.0-alpha`, hardened in `0.2.1-alpha`. |
| v0.2 | Offline Field Conductor | Optional audio/beep test-pack coach panel in `apps/web`; no network, no LLM, and no coupling to parser or gates. |
| v0.2+ | `SharedArrayBuffer` | Optional optimization only if static hosting gains COOP/COEP; never required |
| v0.3 | Optional LLM adapter (BYOK / Ollama) | Optional plugin boundary; core results and CLI must work without it |

## 13. Decision records

- [ADR-001: Blackbox parser](05-ADR/001-blackbox-parser.md)
- [ADR-002: Dual mode and same-session gate](05-ADR/002-dual-mode-and-same-session-gate.md)
- [ADR-003: Streams, continuous-time metrics, and camera transform](05-ADR/003-streams-and-metrics.md)
- [ADR-004: Tuner rules, firmware adapters, and safety](05-ADR/004-tuner-rules-and-safety.md)
- [ADR-005: Frontend stack](05-ADR/005-frontend-stack.md)
