# PilotTune — Product Requirements Document (v0.1 baseline, v0.2 alpha additions)

| Field | Value |
| --- | --- |
| Status | Accepted for PR-0 |
| Date | 2026-12-22 |
| Product | `PilotTune` |
| License | `Apache-2.0` |
| Docs and code language | English |
| Target release | v0.1 (`0.1.0-alpha` released), v0.2 (`0.2.1-alpha` safety hotfix released 2026-12-24) |

## 1. Product summary

PilotTune is a local-first tuning workbench for FPV pilots. It combines a Betaflight `diff all` backup, Blackbox flight logs (`.bbl` / `.bfl`), and optionally captured stick input into a transparent tuning report. The report explains every proposed change and provides a copyable CLI block plus a CLI rollback block.

PilotTune is a **client-side PWA**. It has **zero mandatory backend** and **zero mandatory LLM**. All required processing runs in the browser and works offline. An optional LLM plugin (BYOK or Ollama) is a v0.3 feature and is never required for core functionality.

## 2. Problem

FPV pilots often tune by copying rate and PID presets that were built for another pilot, frame, or firmware version. The result is hard to explain and occasionally unsafe:

- Betaflight 4.5, 2025.12, and 2026.12+ use different D-term CLI names and different physical PID units.
- A `diff all` backup and a Blackbox log from different sessions can look compatible while carrying different settings.
- A mechanical problem (vibration, motor saturation, wrong `motor_poles`, clipping) can be made worse by aggressive filtering or D-gain changes.
- Logs are large (50–100 MB) and pilots need local processing without uploading flight data.
- TinyWhoops frequently have no dataflash, so a log-only workflow excludes a large part of the community.

## 3. Goals and non-goals

### Goals for v0.1

1. Produce an explainable tuning plan from a `.bbl` / `.bfl` log and a same-session `diff all` backup.
2. Support a second, log-free workflow for 1S TinyWhoops using a backup audit, stick capture, and a symptom questionnaire.
3. Be correct across Betaflight 4.5 and 2025.12 / 2026.12+ through explicit version adapters.
4. Keep data on the user's device. No account, no upload, no telemetry, no external network dependency.
5. Show the evidence behind each delta: old value, new value, reason code, confidence, and risk level.
6. Never present unconfirmed heuristic segments or unverified firmware assumptions as facts.

### Non-goals for v0.1

- No flight-controller firmware, custom Betaflight fork, or replacement for Betaflight Configurator.
- No mandatory server-side processing, cloud sync, or user accounts.
- No WebSerial connection, FC profile read, or FC write in v0.1. v0.2 adds an **experimental** WebSerial MSP/CLI panel; it is mock-tested only and untested on real FC hardware.
- No reimplementation of Betaflight Autotune or chirp analysis. Autotune phase margins (50°, 60°, 72.5°) and `chirp_repeat` remain Betaflight features.
- No fleet history database in IndexedDB in v0.1 (local JSON only). v0.2 adds a local IndexedDB fleet history.
- No audio test-pack conductor and no LLM adapter.
- No automatic adjustment or overwrite of pilot-confirmed maneuver labels.
- No claim of replacing a test flight. Every change still follows apply → test → re-log.

## 4. Target users and priority

| Priority | Segment | Typical setup | Default workflow | Notes |
| --- | --- | --- | --- | --- |
| 1 | Drone racing, 5-inch | 6S, camera angle 45–60°, ELRS 250–1000 Hz, dataflash Blackbox | Full Loop Mode | Highest tuning priority |
| 2 | TinyWhoops, 1S | 65 / 75 mm, 1S, often no dataflash / Blackbox | Stick-First Mode; Full Loop Mode when a log exists | `motor_poles` typically 12 on 0702 / 0802 motors |
| 3 | Freestyle, 5-inch | 5-inch, dataflash Blackbox | Full Loop Mode with separate rule weights | Separate `5-inch-freestyle` weight profile |

Profile identity is stored with each session. Rule weights are profile-specific; the product must not reuse racing weights for freestyle or TinyWhoop sessions.

## 5. Scope and release boundaries

### v0.1 input boundary

- Import `.bbl` and `.bfl` Blackbox logs.
- Import / paste a `diff all` backup.
- Paste or import clipboard CLI settings. No WebSerial in v0.1.
- Optionally capture stick input from a Gamepad or WebHID device for Stick-First Mode.
- Export / import a local JSON project file.
- v0.2 alpha only: optional experimental WebSerial MSP/CLI panel (explicit user action) and local IndexedDB fleet history with JSON export/import compatibility.

### Deferred items

| Item | Target | Reason and boundary |
| --- | --- | --- |
| WebSerial and `fc-client` writing profiles 1–4 | v0.2 (experimental in `0.2.0-alpha`) | `fc-client` implements MSP v1 metadata reads and guarded CLI apply/rollback/save. Mock-tested only: no real-FC validation yet. v0.1 has no FC write path. |
| Reading chirp / Autotune 2026.12 data | v0.2+ | Do not duplicate Betaflight Autotune (50° / 60° / 72.5° phase margin, `chirp_repeat`). Exact CLI names and chirp segment format remain `[VERIFY]`. |
| Fleet history in IndexedDB | v0.2 (implemented in `0.2.0-alpha`) | Local garage of quads and sessions plus FFT wear comparison; JSON export/import stays compatible. |
| Optional LLM adapter (BYOK / Ollama) | v0.3 | Optional only; never needed for parsing, analysis, or tuning. |
| Audio test-pack conductor (Field Conductor) | v0.2 (implemented in `0.2.0-alpha`, hardened in `0.2.1-alpha`) | Optional offline voice/beep coach and Wake Lock panel; no network, no LLM, and not required for parsing or tuning. |
| `SharedArrayBuffer` | Optional v0.2+ | Not in v0.1, so static hosting does not need COOP/COEP headers. |

## 6. User workflows

### 6.1 Full Loop Mode (5-inch builds and TinyWhoops with Blackbox)

1. **Backup gate.** The pilot provides `diff all`. PilotTune stores the raw CLI snapshot, firmware version, identity fields, and SHA-256. The same-session gate checks the backup against the `.bbl` / `.bfl` log and blocks write recommendations on mismatch.
2. **Import and parse.** PilotTune streams the log in a Web Worker, gates the firmware version before mapping keys, and extracts frame data, headers, and identity fields.
3. **Manual maneuver timeline.** The pilot labels the timeline using eight maneuvers: `Hover` → `Slow throttle sweeps` → `Snap rolls` → `Snap flips` → `Yaw spins` → `Punch-outs` → `Split-S` → `Land`. Heuristics may only suggest boundaries or labels. Suggestions carry `suggestedByHeuristic: true` and never feed analysis until the pilot confirms them.
4. **Mechanical Health Check.** Before any aggressive tune, PilotTune checks evidence of mechanical or configuration problems, including `motor_poles`, motor saturation, clipping, dropouts, and abnormal vibration. A failed or insufficient check blocks aggressive deltas.
5. **Signal analysis.** PilotTune computes FFT and Step Response per axis, with separate analysis for `Hover`, `Punch-outs`, and `Split-S`. Streams are never mixed.
6. **Pilot metrics.** PilotTune reports `CPR`, `CMV`, `MDI`, tremor, throttle curve, and the `Roll+Yaw` camera-angle view. All time-dependent metrics use continuous time and carry `sampleRateHz` and `effectiveRxRateHz`.
7. **Explainable deltas.** Rules produce changes with `oldValue`, `newValue`, `reasonCode`, `confidence`, and `riskLevel`. Conflicts are resolved deterministically, then hard change-step clamps are applied.
8. **Output.** The report shows a CLI block to apply changes and a rollback CLI block to restore the old values. Clipboard copy requires a user gesture. Nothing is written to the flight controller.

### 6.2 Stick-First / No-Blackbox Mode (TinyWhoop 1S without dataflash)

1. **Backup audit.** Parse `diff all` and audit Betaflight version, RPM filters, `motor_poles`, `dyn_idle`, `thrust_linear`, `vbat_sag_compensation`, and `yaw_spin_recovery`. Missing values are requested, never replaced by assumed defaults.
2. **Stick capture.** Capture `RawStickStream` through Gamepad API or WebHID. The stream is pre-rates and pre-throttle-curve. Effective capture/update rate is reported.
3. **Symptom questionnaire.** The pilot records flight symptoms and preferences in a structured form.
4. **Safe deltas.** Rules produce only safe, explainable changes for missing backup data, using `raw` stick evidence and the profile's rule weights. The same conflict resolver, hard clamps, and CLI + rollback output apply.

## 7. Functional requirements

### FR-1 Import, parsing, and version safety

- Accept `.bbl` / `.bfl` logs and CLI text. Reject unsupported file types with a clear diagnostic.
- Determine `BetaflightVersion` from `# version` / the log header **before** any key mapping or normalization.
- Accept only BF `4.5.x`, `2025.12.x`, and `2026.12.x+`. Reject unrecognized versions and keep the raw version string in the diagnostic.
- Always store raw CLI lines, raw setting tokens, and the version tag. Compute physical units on demand.
- Stream logs of 50–100 MB asynchronously in chunks inside a Web Worker using `Transferable` `ArrayBuffer`s. Do not parse on the main thread.
- Never assume CLI defaults silently. Read actual values from `diff all` or the log header. If a required value is absent, emit a missing-value diagnostic and ask for a full `dump` / defaults.
- `0` is a valid value. Use `Number.isFinite`; falsy fallbacks such as `val || default` are prohibited.

### FR-2 Same-session backup gate

- Require a `diff all` backup before any write recommendation.
- Compare the backup and log identity using `craft_name`, `build_date`, and `git_hash` where present.
- Store the SHA-256 of the `diff all` snapshot and bind the change plan to that hash.
- Require at least one comparable identity field and no contradictions. Missing identity or a mismatch blocks Full Loop write recommendations.
- Stick-First has no log pair. It uses a backup-only check (`not-applicable-stick-first`) that still records the backup SHA-256; it does not claim same-session verification.
- Do not apply partial identity matches silently.

### FR-3 Manual segmentation

- Provide the eight fixed maneuvers in the workflow order: `Hover`, `Slow throttle sweeps`, `Snap rolls`, `Snap flips`, `Yaw spins`, `Punch-outs`, `Split-S`, `Land`.
- Labels are edited by the pilot on a timeline.
- Heuristics may propose segments, with `suggestedByHeuristic: true` and confidence. Unconfirmed suggestions are visibly distinct and excluded from analysis and tuning.
- Analysis reports group at least `Hover`, `Punch-outs`, and `Split-S` separately. `all` is shown only as an additional whole-flight view.

### FR-4 Mechanical Health Check

- Run before aggressive tuning in Full Loop Mode and audit the hardware configuration in Stick-First Mode.
- Check `motor_poles` against the selected craft profile (typical 14 for 5-inch, typical 12 for 0702 / 0802 TinyWhoop motors). A mismatch is a reviewable flag, critical for RPM filter changes.
- Check motor saturation, motor output imbalance, gyro clipping, abnormal vibration / resonance, and log dropouts when the required streams exist.
- Report `scope: 'full-loop' | 'stick-first'`, `status: 'pass' | 'caution' | 'fail' | 'insufficient-data'`, and checks. Only a Full Loop report with `status: 'pass'` sets `aggressiveTuningAllowed: true`. Any other Full Loop status blocks all aggressive rules and explains which check failed. A `MOTOR_POLES` mismatch is a `caution` and therefore blocks every aggressive rule, including RPM-filter rules; RPM-filter rules additionally require `motorPolesStatus === 'ok'`.
- Stick-First health reports contain only backup-derived checks, always have `status: 'insufficient-data'`, `aggressiveTuningAllowed: false`, and never offer aggressive deltas.

### FR-5 DSP and pilot metrics

- FFT uses `GyroStream` only (filtered and, when available, unfiltered gyro). Step Response uses `SetpointStream` → `GyroStream`, both post-rates / post-RC-smoothing as applicable. Stick and `rcCommand` data never substitute for gyro or setpoint.
- Compute FFT on filtered and, when available, unfiltered gyro; report peaks and band energy.
- Compute Step Response from setpoint to gyro per axis and report delay, rise time, overshoot, bandwidth, tracking error, and coherence with report-level and per-axis quality flags.
- Raw-to-standard scale provenance (`rcCommand` normalization, gyro full scale, motor normalization) is `[VERIFY] V-8`; when unavailable, the affected metric or check is explicitly disabled/insufficient, never guessed.
- Compute `CPR`, `CMV`, `MDI`, tremor, throttle curve histogram / percentiles, and `Roll+Yaw` camera-frame view.
- Use continuous time (`Δt` from timestamps) for every rate and metric. Carry `sampleRateHz` and `effectiveRxRateHz`.
- At `effectiveRxRateHz < 100 Hz`, disable tremor analysis and mark CMV as degraded with an explicit warning.
- `Roll+Yaw` uses the camera tilt (`camera_angle`) and the first-principles transform in `docs/04-ALGORITHMS-AND-TESTPACK.md`. It remains `[VERIFY]` until simulation and real-log validation.

### FR-6 Tuner rules and output

- Rules are pure and version-adapter driven. No version-specific key names are hard-coded in UI or generic rule code.
- Every delta contains `oldValue`, `newValue`, `reasonCode`, `confidence`, `riskLevel`, and evidence references.
- Apply the hard step clamps for D-gain, filters, feedforward, and P/I from `docs/04-ALGORITHMS-AND-TESTPACK.md` after conflict resolution.
- Include a feedforward conflict rule: when `feedforward_jitter_factor` is active (finite and `> 0`), set `feedforward_transition` to `0`.
- Produce a CLI block (`set key = value` lines) and a rollback CLI block using raw old values. Do not emit a CLI block when write recommendations are blocked.
- `confidence` values and thresholds are rule-defined and tested; UI must show them as guidance, not a guarantee.

### FR-7 Stick-first mode

- Audit `diff all` for version, RPM filters, `motor_poles`, `dyn_idle`, `thrust_linear`, `vbat_sag_compensation`, and `yaw_spin_recovery`. Represent every required item in `StickFirstAudit` with raw values, presence, and diagnostics. Missing values are requested, never replaced by assumed defaults.
- Capture sticks via Gamepad API / WebHID at up to 1 kHz when the browser and device allow it. Store a JSON-safe `StickCaptureRecord` and report the real measured rate; never advertise a nominal rate that was not observed.
- Combine stick metrics with a structured symptom questionnaire (`FlightSymptomQuestionnaire`) stored in the session.
- Keep `RawStickStream` separate from Blackbox streams; do not pretend a stick capture is a log.
- A Stick-First session with a plan must persist `stickFirstAudit`, `stickCapture`, and `questionnaire` and round-trip them through JSON export/import.

### FR-8 Persistence, privacy, and UI

- v0.1 stores work locally and supports JSON export/import. v0.2 adds a local IndexedDB fleet history that stores the same `SessionRecordV1` shape, so garage data still exports and imports as project JSON.
- No network calls are required at runtime. No remote fonts, CDNs, analytics, or third-party scripts.
- Clipboard copy occurs only from a user gesture. No automatic FC write.
- UI is responsive, keyboard-accessible, and usable at mobile and desktop widths.
- JSON export must validate `schemaVersion` on import and reject unsupported versions without partial import.

## 8. Firmware facts and clean-room constraints

### 8.1 Clean-room and licenses

- `betaflight/betaflight` and `betaflight/betaflight-app` are **GPL-3.0**. Copying their code into this Apache-2.0 repository is forbidden.
- `WTRateFinder` is **proprietary** ("All rights reserved"). Do not copy its code or proprietary formulas. PilotTune metrics are defined independently in `docs/04-ALGORITHMS-AND-TESTPACK.md`.
- No tracked text file may contain a copyleft SPDX license identifier or a GNU copyleft license header. CI enforces this across all tracked text files (except `LICENSE` and the gate script/tests) without banning the legitimate word `betaflight`.

### 8.2 Target firmware

| Family | Target | Notes |
| --- | --- | --- |
| BF 4.5 | BF `4.5.x` | D-term alias mapping differs from 2025.12+ |
| BF 2025.12 | BF `2025.12.x` | Calendar-versioned family; D-term mapping is same as 2026.12+ |
| BF 2026.12+ | BF `2026.12.x` and later | Upgrading to 2026.12 resets stored settings to defaults. |

Firmware upgrade to 2026.12 resets stored settings to defaults. This is another reason the backup gate and explicit defaults handling are mandatory.

### 8.3 BF 2026.12 physical PID units

- `P`: `% / 100 deg/s`
- `I`: `ms` reset time
- `D`, `D Max`, `FF`: `ms` lead time

Raw CLI values and the firmware version remain stored. Physical interpretation is applied only through the matching version adapter.

### 8.4 Feedforward CLI facts

| CLI key | Range | Default / behavior |
| --- | --- | --- |
| `feedforward_jitter_factor` | 0–20 | Default 7 |
| `feedforward_smooth_factor` | 0–95 | Default 25 in BF 4.5; default 65 in BF 2025.12+ |
| `feedforward_transition` | 0–100 | Default 0. Conflict rule: set `0` when `feedforward_jitter_factor` is active. |
| `feedforward_averaging` | `OFF`, `2_POINT`, `3_POINT`, `4_POINT` | Default `OFF` in BF 4.5; default `2_POINT` in BF 2025.12+ |
| `feedforward_boost` | 0–50 | Default 15 |
| `feedforward_max_rate_limit` | 0–200 | Default 90 |
| `feedforward_yaw_hold_gain` | — | Present in BF 2025.12+; exact range/default read from backup, never assumed |
| `feedforward_yaw_hold_time` | — | Present in BF 2025.12+; exact range/default read from backup, never assumed |

Defaults above are documentation facts only. Runtime rules must use the values actually present in the backup or log header. Missing values produce a diagnostic, not a fallback.

### 8.5 D-term alias mapping

| Semantic field | BF 4.5 CLI key | BF 2025.12+ / 2026.12+ CLI key |
| --- | --- | --- |
| Base D (floor) | `d_min_roll` / `d_min_pitch` / `d_min_yaw` | `d_roll` / `d_pitch` / `d_yaw` |
| Peak D | `d_roll` / `d_pitch` / `d_yaw` | `d_max_roll` / `d_max_pitch` / `d_max_yaw` |

The adapter exposes semantic `baseD` and `peakD`; CLI output must always use the key valid for the session's firmware family.

## 9. Non-functional requirements

- **Offline and static hosting:** production build works from a static host without COOP/COEP headers. No `SharedArrayBuffer` in v0.1.
- **Performance:** a 50–100 MB log is parsed as a stream in a Worker; the main thread stays responsive. Peak memory must not grow with the full decoded log where streaming summaries suffice.
- **Determinism:** parser, DSP, and tuner outputs are reproducible from the same inputs and fixture versions. No hidden randomness.
- **Transparency:** every metric and delta cites its definition/rule id, evidence, and quality flags.
- **Accessibility:** keyboard reachable controls, visible focus, semantic structure, readable contrast, reduced-motion support.
- **Privacy:** files never leave the device. No analytics. Export files include a privacy warning when they contain raw backups.
- **Testability:** Vitest unit/synthetic tests, golden outputs for deterministic algorithms, and package boundaries that allow direct testing without the browser.

## 10. v0.1 acceptance criteria

1. A user can load a supported `diff all` + `.bbl` / `.bfl` pair and see a same-session gate result with identity evidence and backup SHA-256.
2. An unsupported firmware version, a mismatched identity, or missing identity evidence blocks write recommendations with a reason code.
3. A pilot can manually label all eight maneuvers; heuristic suggestions are marked `suggestedByHeuristic: true` and excluded until confirmed.
4. FFT and Step Response results are shown for `Hover`, `Punch-outs`, and `Split-S` separately, with quality flags.
5. `CPR`, `CMV`, `MDI`, tremor, throttle curve, and `Roll+Yaw` display values or explicit disabled/degraded states with reasons. A `< 100 Hz` input disables tremor and warns on CMV.
6. Mechanical Health Check runs before aggressive deltas and blocks them on failure or insufficient data.
7. Deltas contain old/new values, reason code, confidence, and risk level. Hard clamps are visible when applied.
8. The report offers a copyable CLI block and rollback block only when write recommendations are allowed.
9. Stick-First Mode audits the required CLI settings and produces safe deltas without any Blackbox log.
10. JSON export/import round-trips a session and rejects unsupported schema versions.
11. The app builds and works offline as a static bundle, with no mandatory backend or LLM.
12. `pnpm lint`, `pnpm check:gpl`, `pnpm typecheck`, `pnpm test`, and `pnpm build` pass in CI.

## 11. Open `[VERIFY]` register (IDs V-1…V-9; 8 open, V-6 closed)

These items are not settled facts. They must be resolved with cited evidence and tests before the dependent behavior is trusted.

| ID | Item | Blocks | Evidence needed |
| --- | --- | --- | --- |
| V-1 | Exact CLI names of Autotune parameters in BF 2026.12 | v0.2+ chirp/Autotune reader | Betaflight source/CLI docs for 2026.12; explicit CLI dump |
| V-2 | Chirp segment signature in `.bbl`: `debug_mode`, fields, completion flag | v0.2+ chirp reader | Documented debug mode + decoded 2026.12 log |
| V-3 | `.bbl` header delta between 4.5 and 2026.x for `motor`, `setpoint`, `rcCommand` | Parser field mapping (PR-1) | Synthetic + real decoded logs for each family |
| V-4 | Support of `blackbox-log` for 2025.12+ / 2026.12 (PR #168) | Rust WASM return path | Upstream PR/release verification and fixture test |
| V-5 | WebSerial in installed Android Chrome PWA and real Gamepad/WebHID polling rate in browser | v0.2 FC transport; v0.1 Stick-First expectations | Device/browser test matrix, measured capture logs |
| V-7 | Validation of `Roll+Yaw` body-to-camera transform in simulation and real logs | v0.1 `Roll+Yaw` metric sign convention | Simulated known rotations + signed real-log check |
| V-8 | Raw-to-standard scale provenance: `rcCommand[0..3]` normalization, gyro full scale, motor output normalization | v0.1 normalized Full Loop stick metrics, throttle curve, clipping/saturation health, clipping window filter | Verified header fields/adapter mappings for BF 4.5, 2025.12, 2026.12+ and synthetic logs with known inputs |
| V-9 | Exact Betaflight throttle-curve formula and `thr_hover` semantics (2025.12+ / 2026.12+) | PR-14 throttle preview and hover marker | Public CLI/docs plus a real curve dump per family; then update the preview formula and tests |

**Closed:** `V-6` (2026-12-23) — direct GitHub repository search returned 0 repositories named `PilotTune`, the npm registry had no `pilottune` package (HTTP 404), and `<owner>/PilotTune` was free before publishing; the repository now lives at `MishaBuilds/PilotTune` with GitHub Pages at `https://mishabuilds.github.io/PilotTune/`.

**Status at `0.1.0-alpha` (2026-12-23):** eight items remain open (V-1…V-5, V-7…V-9). `V-3` has real-log evidence for BF 4.5.2 (four logs parse with zero issues via `pnpm test:real`; an I-frame predictor-reset bug was fixed, see ADR-007) but still needs real 2025.12 / 2026.12+ and TinyWhoop logs. `V-8` now has a numeric cross-check on those same four logs: every row `blackbox_decode` decoded matched PilotTune exactly for `loopIteration`, `time`, `rcCommand[0..3]`, `setpoint[0..3]`, `gyroADC[0..2]` (raw and scaled), `motor[0..3]`, `vbatLatest`, and `debug[0..7]`; the check found and fixed a `NEG_14BIT` decode bug (ADR-007). Scale provenance stays open because `gyro_scale` was `0x3f800000` (1.0) in every log, and the `rcCommand`/motor adapter mappings are still unverified. `V-5` and `V-7` wait for real hardware logs or devices. `V-1`, `V-2`, and `V-4` are v0.2+ items.

**Status at `0.2.0-alpha`:** the WebSerial MSP/CLI client in `packages/fc-client` is verified on mock transports only (checksum, partial chunks, timeout, disconnect, guarded writes, rollback). It has **not** run on a physical flight controller, so `V-5` stays open. Local fleet history (IndexedDB) is browser-checked for persistence across reload, comparison status, and delete at desktop and mobile widths.

**Status at `0.2.1-alpha` (2026-12-24):** safety hotfix PR-24 closes the final-audit Critical/Major findings: WebSerial write gate bound to the plan backup SHA-256, evidence-revision stale-plan blocking, multi-session headers stored per `session.index`, numeric `thrust_linear` diagnostic-only handling, bounded log retention, worker/parser hardening, and the `pilottune-shell-v7` service worker. `V-5` remains open until real-FC/device validation.

## 12. Roadmap

| PR | Scope | Exit condition |
| --- | --- | --- |
| PR-0 | Docs, AGENTS.md, CONTRIBUTING.md, LICENSE, README, monorepo skeleton, CI | Skeleton passes lint, typecheck, tests, build, GPL check |
| PR-1 | `bb-parser`: streaming parser, version gate, `diff all` parser, 2 synthetic fixtures | Version gate, parser events, and identity extraction pass fixture tests |
| PR-2 | `dsp-engine`: FFT, Step Response, maneuver segmentation hints | Deterministic spectra/step metrics with quality flags and tests |
| PR-3 | `stick-capture`: capture + continuous-time `CPR` / `CMV` / `MDI`, `BlackboxRcCommand` RX-rate detection | Continuous-time invariance and RX plateau tests pass |
| PR-4 | `tuner-rules`: BF 4.5 / 2025.12 / 2026.12+ adapters, same-session gate, conflict resolver, step clamps | Gate, zero-safety, adapter, clamp, and CLI/rollback tests pass |
| PR-5 | `apps/web`: import → manual labels → report → copy CLI + JSON export/import | End-to-end acceptance criteria pass in browser |
| PR-6 | `bb-parser`: real binary `.bbl`/`.bfl` decoder, auto-detect, binary synthetic fixtures, opt-in real-log test | Binary fixtures round-trip exactly; damage, truncation, wrap, and encodings tested; `V-3` opt-in run documented |
| PR-7 | `stick-capture` + `apps/web`: WebHID adapter behind the existing seam, honest poll vs unique-update rates, one-click Full Loop and Stick-First demos, chart/UI polish, subpath-ready PWA shell | WebHID branches pass on mocks; a fast poll loop never inflates the device update rate; both demos run in the browser with no external requests |
| PR-8 | Release hardening and real-device verification | `V-3` closed by real logs supplied via `PILOTTUNE_REAL_LOGS`; `V-5` closed by a real Gamepad/WebHID app; final acceptance checklist passes |
| PR-9 | v0.1 polish, GitHub Release `v0.1.0-alpha`, announcement drafts | Relative `PILOTTUNE_REAL_LOGS` works from the invocation directory; release and drafts published |
| PR-10 | `packages/fc-client`: WebSerial MSP v1 + guarded CLI for v0.2 | Mock transport tests cover metadata, checksum, partial chunks, timeout, disconnect, write refusal, partial batch without save, rollback |
| PR-11 | `apps/web`: local IndexedDB fleet history and wear comparison | Browser smoke proves persistence across reload, comparison status, delete, and mobile/desktop layout |
| PR-12 | `apps/web`: 2 kHz FFT demo, filter/RPM overlays, fleet wear demo | Demo shows motor/frame peaks and wear comparison |
| PR-13 | `apps/web`: multi-session picker, selective CLI checkboxes, human reason cards | Multi-session switch, selection, and reason cards pass |
| PR-14 | `apps/web`: Actual Rates and throttle-curve visualizer with MDI heatmap | Rates/throttle previews and `thr_hover` `[VERIFY]` note render |
| PR-15 | `tuner-rules` + `apps/web`: BF 4.5 → 2025.12 / 2026.12+ `diff all` migration wizard | Migration tables and copyable script pass tests |
| PR-16 | `dsp-engine` + `apps/web`: power-sag diagnostics and 1S TinyWhoop presets | Sag hints and review-only presets render |
| PR-17 | `stick-capture` + `apps/web`: Pilot DNA rate transfer across classes and camera angles | `PilotDnaV1` transfer, clamps, and comparison pass |
| PR-18 | `apps/web`: offline audio Field Conductor for the 8-maneuver test pack | Conductor schedule, audio fallback, and checklist pass |
| PR-19 | `apps/web`: in-browser 2D stick calibration mini-trainer | Trainer drills, capture, and cleanup pass |
| PR-20 | `apps/web`: EN/RU i18n and shareable Team Config Card (PNG + `#share=` link) | Localized UI, strict share validation, and canvas pass |
| PR-21 | `apps/web`: full UI/UX redesign — design system, App Shell, guided Tune wizard | Browser smoke, focus, and mobile layout pass |
| PR-22 | `apps/web`: pit-lane telemetry visual system and full RU coverage | Full RU coverage and mobile checks pass |
| PR-23 | `apps/web`: dynamic RU localization, async code-splitting, SW v6, and `v0.2.0-alpha` release | Lazy chunks, demos, and release published |
| PR-24 | PR-24a/b/c final-audit safety, robustness, CI/docs/release hotfix | `v0.2.1-alpha` release, CI/Deploy green, smoke and offline reload pass |

PR-7 and the PR-8 release hygiene (Pages deploy, templates, changelog, Node 24) are implemented. PR-9…PR-23 shipped `v0.1.0-alpha` and `v0.2.0-alpha`; PR-24 shipped the `v0.2.1-alpha` safety hotfix. Real BF 4.5.2 logs now parse with zero issues and match `blackbox_decode` field by field (`V-3`/`V-8` evidence, local-only), but real 2025.12 / 2026.12+ and TinyWhoop logs are still missing, and `V-5` still waits for a real app/device measurement. Synthetic fixtures prove encoder/decoder agreement; the 4.5.2 cross-check adds hardware equality for that family only.

## 13. Risks

| Risk | Mitigation |
| --- | --- |
| Firmware header/layout changes in 2026.x | Version gate, `[VERIFY]` V-3, synced fixtures, raw data retention |
| Unsafe recommendation caused by bad log or mechanical fault | Same-session gate, mechanical health gate, manual labels, hard clamps, explicit risk levels |
| Large logs freeze the page | Worker streaming, chunked parser, backpressure, transferable buffers, performance tests |
| Accidental copyleft contamination | Clean-room policy, `check:gpl` CI, no copy-paste from Betaflight or WTRateFinder |
| Metric misinterpretation | Transparent definitions, confidence/quality flags, `[VERIFY]` for the camera transform, no guarantee language |
| Browser API limits (Gamepad/WebHID/WebSerial) | Measure real rate, explicit degraded states; WebSerial stays experimental and mock-tested until real-FC validation |
