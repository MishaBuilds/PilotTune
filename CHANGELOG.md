# Changelog

All notable changes to PilotTune. Format follows [Keep a Changelog](https://keepachangelog.com/), versions use [Semantic Versioning](https://semver.org/).

## [0.2.0-alpha] - Unreleased

v0.2 groundwork: experimental flight-controller access and local fleet history. The manual file + clipboard path stays the default.

### Added

- `fc-client`: clean-room MSP v1 framing (`$M<` / `$M>` with XOR checksum), WebSerial transport behind an injectable `SerialTransport`, feature detection, and stable error codes (`UNSUPPORTED`, `PERMISSION_DENIED`, `DISCONNECTED`, `TIMEOUT`, `PROTOCOL_ERROR`, `BACKUP_REQUIRED`, `WRITE_FAILED`).
- `fc-client`: CLI reads (`diff all` with SHA-256, `status` with flash size) and guarded writes. A write needs `backupConfirmed: true` plus a `diff all` captured on the same connection. A batch stops at the first CLI error, never sends `save`, and `save` is a separate explicit step that is never retried.
- `apps/web`: optional "Connect FC (WebSerial)" panel with an `experimental / untested on real FC` badge, automatic backup capture into the existing `diff all` parser, plan/rollback apply, and a separate save.
- `apps/web`: local IndexedDB fleet history (schema v1): quads, stored `SessionRecordV1` sessions, compact FFT snapshots, wear/noise comparison with a named 6 dB threshold, delete, clear-all, and JSON export/import compatibility. Falls back cleanly when IndexedDB is blocked.
- `apps/web`: 2 kHz race demo with visible motor (~240 Hz) and frame (~350 Hz) peaks, filter/RPM overlays on the FFT panel, and a one-click Fleet Wear Compare demo (fresh vs worn bearing, +12–18 dB around 350 Hz).
- `bb-parser`: relative `PILOTTUNE_REAL_LOGS` paths resolve from the invocation directory (`INIT_CWD`) or repo root.
- `apps/web`: flight picker for multi-session `.bbl` files (per-flight duration, frames, sample rate, throttle/vbat/gyro where present) with a clean analysis reset on switch; selective CLI/rollback checkboxes with a paired-rule warning; human reason cards for every `ReasonCode`.
- `tuner-rules` + `apps/web`: BF 4.5 → 2025.12 / 2026.12+ `diff all` migration wizard. Profile-aware D-term value move (`d_min`/`d` → `d`/`d_max`, keeping active D when Dynamic D is off), confirmed renames (`simplified_dmax_gain`, `dshot_idle_value`), removal of `debug_mode = GYRO_SCALED`, feedforward default-shift notes, and a commented CLI script with no automatic `save`.
- `dsp-engine` + `apps/web`: power/battery-sag diagnostics. Ten `vbat`-vs-throttle bins, pack/cell start/min and sag ΔV, an explicit cell-count estimate when `force_battery_cell_count` is absent, advisory TPA / `vbat_sag_compensation` / `thrust_linear` hints, and an honest `current channel unavailable` state instead of invented mΩ. The demo log now carries a plausible sag curve.
- `tuner-rules` + `apps/web`: 1S TinyWhoop preset references (LiHV 4.35 V / LiPo 4.20 V chemistry; 65 mm 0702 / 75 mm 0802 / 75–85 mm 1002 frames) with a review-before-paste CLI copy. Presets never overwrite the backup or the plan.
- `stick-capture` + `apps/web`: Pilot DNA transfer. Actual Rates move between quad classes and camera angles through the flat coordinated-turn yaw projection (`cos(α2) / cos(α1)`, `[VERIFY] V-7`), a conservative 0-100% blend, explicit center/max multipliers, angle and yaw-scale safety clamps, CLI-range rounding with zero-safe `expo`, and a strict portable `PilotDnaV1` JSON. The panel compares source and target curves for Roll/Pitch/Yaw and copies the target CLI with a review warning.
- `apps/web`: offline Field Conductor for the 8-maneuver test pack. A pure, jitter-safe schedule state machine (no dependencies, Node-tested) drives two editable presets (5" Race ~75 s, 1S TinyWhoop ~55 s), Web Audio beeps that work without any TTS voice, optional speech with a graceful beeps fallback, optional screen Wake Lock with quiet refusal handling, a large field-readable countdown, and a copyable pocket checklist. No network, no account, no files.
- `apps/web` + `stick-capture`: in-browser 2D Stick Trainer. Six deterministic clean-room drills (Center Hold, Throttle Sweep, Snap Stops, Gate Slalom, Yaw Turns, Free Warmup) run alone or as a Full Session on a dependency-free engine with a `idle | running | paused | finished` state machine, running RMS error and in-zone time share. A high-contrast canvas HUD (devicePixelRatio-aware, reduced-motion friendly) draws the target, live trail, and classic Mode 2 stick indicators. Input comes from the existing Gamepad capture adapter, the WebHID seam, or a clearly labelled Demo Input (pointer/keys, not a radio). The recorded `RawStickStream` keeps measured poll and unique-update rates through the existing detector, and "Apply capture to session" updates PilotMetrics and the MDI heatmap.
- `apps/web`: zero-dependency EN/RU i18n. English is the typed source dictionary and the Russian dictionary is `Record<MessageKey, string>`, so a missing translation is a TypeScript error. A reactive `useI18n()` composable persists the choice in `localStorage` (try/catch for private windows), auto-detects `navigator.language` (`ru*` → `ru`, else `en`), and mirrors the locale onto `<html lang>`. A header `EN / RU` toggle switches the main UI, panel titles, trainer exercises, conductor steps, and human reason cards. Betaflight CLI names, monospace reason codes, and `Hz / ms / deg/s / V` stay in Latin.
- `apps/web`: Shareable Team Config Card. A pure 2D-canvas renderer draws a 1200×630 card (craft name/class, BF version, camera angle, Actual Rates table and mini curves, health badge, up to six selected deltas or `Audit / Rates only`, the Pages URL, and `No raw .bbl included`). `SharedConfigV1` serializes to a compact base64url `#share=` payload with a 4 KB hard limit and strict schema validation on decode (unknown fields, bad ranges, wrong version, and corrupt base64/JSON are clean errors that never overwrite state). A valid link shows a preview banner with preview / DNA-transfer / dismiss actions; `ShareCardPanel` previews the canvas and offers `Download PNG` and `Copy share link` with the existing clipboard fallback.
- `apps/web`: PR-21 full UI/UX redesign. A single dark telemetry design system (`apps/web/src/styles/tokens.css` + `ui.css`, system fonts only, 1120px grid, 60px sticky header, consistent radii/buttons/badges/stats/tabs/disclosures/empty states) replaces the flat panel wall. The new App Shell has **Start** (landing with two path cards and quick tools), **Tune** (3-step `1. Input → 2. Analysis → 3. Plan & CLI` wizard with KPI strip and one-active analysis view), **Lab** (`Rates & Curves / Stick Trainer / Pilot DNA / Power`), and **Tools** (`Migration / Field Conductor / Fleet / FC Connect` + session export/import). Mobile uses a fixed 4-item bottom nav with safe-area padding; Share opens the Team Config Card in a modal. Recommendation cards use human titles/reasons and selection summary with `Copy CLI` / `Copy Rollback CLI`; raw `[VERIFY]` codes, reason codes, SHA-256 hashes, and audit dumps sit in collapsed **Technical details** disclosures. Charts use the new palette/grids, CLI blocks use a terminal style, and all new UI keys are covered in EN and RU. Review hardening: stale plans are hidden and blocked after mode/profile changes, risk badges read `delta.riskLevel`, fallback copy is disabled when a paired safety reset is unchecked, Share preview state is cleared on close, share-link encoding errors are handled, the Share modal traps/restores focus and marks the background inert, and segmented tabs use `aria-pressed` groups.

### Verified

- Mock transport tests: metadata happy path, checksum error, partial chunks, timeout, disconnect, write refusal without a confirmed same-session backup, partial batch error without `save`, rollback, and no save retry.
- Four real BF 4.5.2 logs parse with zero terminal errors via `pnpm test:real`.
- Browser smoke at desktop and 390 px mobile widths: one-click demos load, zero horizontal overflow, zero console errors, zero external requests; fleet sessions persist across reload, comparison reports a status, and delete works.
- PR-13 smoke at 390x844 and 1280x800: both demos load, unchecking a recommendation changes the CLI and rollback blocks (and rechecking restores them), a two-flight `.bbl` switches flights with updated facts, and the new checkbox/selector `aria-label`s are present.
- PR-15 smoke at 390x844 and 1280x800: the Migration demo renders all four tables, shows the `d_min = 0` active-D warning, enables `Copy migrated CLI` (clipboard fallback text when denied), and produces zero console errors, zero external requests, and zero horizontal overflow.
- PR-16 smoke at 390x844 and 1280x800: the 5" Race demo renders the vbat-vs-throttle chart with `ok` status and filled cards, the 1S TinyWhoop demo switches chemistry and frame presets and the reference CLI changes, with zero console errors, zero external requests, zero horizontal overflow, and zero panel/card overlaps.
- PR-17 smoke at 390x844 and 1280x800: the 5" Race demo feeds `Use current session rates`, switching the target to TinyWhoop 25° updates the SVG curves and the before/after table, `Copy Target CLI` falls back to selectable text in headless Chrome, an invalid `PilotDnaV1` file is rejected without a crash, and there are zero console errors, zero external requests, zero horizontal overflow, and zero panel/chart overlaps.
- PR-18 smoke at 390x844 and 1280x800: the Field Conductor switches 5" Race ↔ 1S TinyWhoop, Start moves the countdown, Skip advances the maneuver, Pause/Resume/Stop update the status chip, Beeps only and Silent visual run without TTS or Wake Lock failures, `Copy pocket checklist` falls back to selectable text in headless Chrome, with zero console errors, zero external requests, zero horizontal overflow, and zero card/action overlaps.
- PR-19 smoke at 390x844 and 1280x800 in headless Chrome: the TinyWhoop demo loads, the Stick Trainer runs Center Hold with Demo Input, pointer and key events move the sticks, Skip ends the drill, the canvas and Mode 2 stick area are non-empty, and "Apply capture to session" changes the capture sample count, PilotMetrics MDI value, and MDI heatmap opacities, with zero console errors, zero external requests, zero horizontal overflow, and zero trainer action-button overlaps.
- PR-20 smoke at 390x844 and 1280x800 in headless Chrome: `EN → RU` flips `<html lang>` to `ru` with Russian header/panel text and no leftover English button or tab labels, then back to `EN`; the 5" Race demo paints a non-empty 1200×630 share canvas; `Download PNG` produces a non-empty PNG blob named `pilottune-team-config.png`; `Copy share link` falls back to selectable text when clipboard access is denied; a valid `#share=` link shows a caution preview banner and applies nothing until `Load into preview`; `#share=bad!` shows a clear error without crashing; and there is zero horizontal overflow, zero overlapping panels, zero console errors, and zero external requests.
- PR-21 smoke at 390x844 and 1280x800 in headless Chrome: Start at 1280x800 has `scrollHeight = 977px` (limit 1200), 0 tables, 0 empty tables, and 0 visible `[VERIFY]` codes; both demos complete `1. Input → 2. Analysis → 3. Plan & CLI` with every analysis sub-tab, checkbox toggling that changes and restores CLI/rollback, and working Copy CLI / Copy Rollback CLI fallback; Lab (`Stick Trainer` demo canvas, `Pilot DNA` SVGs, `Power`) and Tools (`Migration` 4 tables, `Field Conductor` Start/advance, `Fleet` wear comparison, `FC Connect`) work; Share opens a painted 1200×630 canvas in a modal; EN↔RU keeps header and bottom-nav buttons unclipped at 390px and 1280px; WCAG AA contrast passes, with zero horizontal overflow, zero element/SVG overlaps, zero console errors, and zero external requests. Six local-only screenshots are kept in gitignored `fixtures/local/ui-pr21-*.png`.

### Known limitations

- **WebSerial is mock-tested only.** It has not run on a physical flight controller. MSP command IDs and CLI prompt behavior remain `[VERIFY]` on real hardware (`V-5` open).
- Wear comparison needs FFT-bearing sessions. The Fleet Wear Compare demo seeds two of them; the Stick-First demo has no FFT by design.
- No real BF 2025.12 / 2026.12+ or TinyWhoop logs are available yet.

## [0.1.0-alpha] - 2026-12-23

First public alpha. Local-first, browser-only, no backend, account, telemetry, or LLM.

### Added

- `bb-parser`: streaming Blackbox parser for text and binary `.bbl` / `.bfl`, auto-detect, firmware version gate (BF 4.5.x, 2025.12.x, 2026.12.x+), `diff all` CLI parser, and opt-in real-log test (`PILOTTUNE_REAL_LOGS`).
- `dsp-engine`: FFT, step response, and maneuver segmentation hints.
- `stick-capture`: Gamepad/WebHID stick capture with separate poll and unique-update rates, RX plateau detection, and continuous-time `CPR` / `CMV` / `MDI`.
- `tuner-rules`: versioned firmware adapters, same-session backup gate, mechanical health check, conflict resolver, hard change-step clamps, CLI and rollback output, project JSON validation.
- `apps/web`: Full Loop Mode (import, manual maneuver labels, analysis, gated plan) and Stick-First / Whoop Mode (backup audit, stick capture, symptom questionnaire, safe deltas), two one-click demos, offline PWA shell that works from root or a subpath, JSON project export/import.
- Release tooling: GitHub Pages deploy workflow, issue and PR templates, Node 24 requirement (`.nvmrc`).

### Known limitations

- No flight controller write path. PilotTune only produces a copyable CLI block; you paste it yourself. WebSerial is a v0.2 stub.
- Binary `.bbl` support is verified on spec-accurate synthetic fixtures. Real hardware logs are not yet validated.
- `Roll+Yaw` camera transform and raw-to-standard scales are unverified conventions, not settled facts.
- Maneuver labels are manual. Heuristics only suggest.
- No chirp/Autotune reading, fleet history, audio test pack, or LLM adapter.

### Awaiting real hardware

- Real-log validation of the binary decoder and 4.5 vs 2026.x header deltas (`V-3`).
- Measured Gamepad/WebHID polling rate and installed-PWA behavior (`V-5`).
- Name collision check for `PilotTune` on github.com / npmjs.com before publishing (`V-6`).
- Sign validation of the `Roll+Yaw` transform in simulation and real logs (`V-7`).
- Scale provenance for `rcCommand`, gyro full scale, and motor normalization (`V-8`).

See `docs/01-PRD.md` section 11 for the full `[VERIFY]` register.
