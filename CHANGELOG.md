# Changelog

All notable changes to PilotTune. Format follows [Keep a Changelog](https://keepachangelog.com/), versions use [Semantic Versioning](https://semver.org/).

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
