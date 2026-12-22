# PilotTune

Local-first Betaflight tuning workbench for FPV pilots. PilotTune reads a `diff all` backup, Blackbox logs (`.bbl` / `.bfl`), and stick input to produce explainable tuning steps with a copyable CLI block and rollback block. Everything runs in your browser — no backend, no account, no upload.

> **Status: v0.1 complete (PR-0…PR-5).** Full Loop Mode (backup gate, streaming log parse, manual labels, FFT, step response, pilot metrics, mechanical health, gated CLI plan) and Stick-First / Whoop Mode (backup audit, gamepad stick capture, symptom questionnaire, safe deltas) are implemented. There is no FC write path: you paste the CLI yourself.

## Trying the test fixtures

Start the dev server with `pnpm dev`, then:

- **Full Loop Mode:** load `fixtures/cli/bf-2026.12/bf-2026.12-synthetic-basic.diff-all.txt` into the backup panel, then `fixtures/blackbox/bf-2026.12-synthetic-basic.bbl` as the log. The pair verifies through the same-session gate (matching `craft_name` / `build_date` / `git_hash`). Label maneuvers on the timeline (heuristic suggestions appear after "Run analysis"; accept, edit, or reject them), then build the plan.
- **Stick-First / Whoop Mode:** load the same `diff all` backup, switch the mode selector, then import `fixtures/sticks/stick-gamepad-60hz-hover.json` as the stick capture (60 Hz: tremor disabled, CMV degraded — shown explicitly), fill the symptom questionnaire, and build the plan. Or press **Start capture** with a gamepad connected.

All committed fixtures are synthetic, seeded, and byte-reproducible (`fixtures/README.md`). No real pilot data is committed.

## Development

Requirements: Node.js `>=22.18.0` and pnpm `12.30.1`.

```sh
pnpm install
pnpm dev
pnpm lint
pnpm check:gpl
pnpm typecheck
pnpm test
pnpm build
```

`pnpm dev` starts the `apps/web` Vite development server. `pnpm build` builds all workspace packages and the web app; the production bundle registers a tiny same-origin service worker for offline use.

## Privacy

Files never leave the device. No telemetry, no analytics, no remote fonts or CDNs. Project export embeds the raw `diff all` backup text (never the log bytes) and carries a privacy warning; import validates the whole JSON before anything is accepted.

## Why PilotTune

- **Local by default.** Processing runs in the browser. No mandatory backend, account, telemetry, or LLM.
- **Explainable.** Every proposed setting change carries old value, new value, reason, confidence, and risk.
- **Version-aware.** Betaflight 4.5, 2025.12, and 2026.12+ use different PID units and D-term CLI names. PilotTune gates the firmware version before mapping any key.
- **Safe by construction.** Same-session backup checks, mechanical health gating, manual maneuver labels, and hard change-step clamps prevent blind tuning.

## v0.1 scope

- Import `.bbl` / `.bfl` Blackbox logs and `diff all` CLI backups, plus clipboard CLI input. No WebSerial.
- **Full Loop Mode** for 5-inch builds and TinyWhoops with Blackbox: backup gate, streaming log parse, manual labels for 8 maneuvers (`Hover`, `Slow throttle sweeps`, `Snap rolls`, `Snap flips`, `Yaw spins`, `Punch-outs`, `Split-S`, `Land`), FFT and step response, pilot metrics, mechanical health check, and a gated CLI plan.
- **Stick-First / No-Blackbox Mode** for 1S TinyWhoops without dataflash: `diff all` audit, Gamepad/WebHID stick capture, flight symptom questionnaire, and safe deltas.
- Local JSON project export/import.

Out of scope for v0.1: WebSerial and profile writes (v0.2), reading Betaflight Autotune/chirp data (v0.2+), fleet history in IndexedDB (v0.2), audio test pack and LLM adapter (v0.3), and `SharedArrayBuffer`.

## Repository layout

```text
apps/web                 Vue 3 + Pinia + Vite PWA scaffold
packages/bb-parser       Streaming Blackbox parser and version gate (PR-1)
packages/dsp-engine      FFT, step response, segmentation hints (PR-2)
packages/stick-capture   Gamepad/WebHID capture and pilot metrics (PR-3)
packages/tuner-rules     Firmware adapters, gates, rules, clamps, CLI output (PR-4)
packages/fc-client       Deferred v0.2 WebSerial boundary stub
fixtures/                Synthetic test data policy and future fixtures
docs/                    PRD, architecture, data contracts, algorithms, ADRs, test policy
scripts/                 Repository checks
```

## Documentation

- [PRD](docs/01-PRD.md)
- [Architecture](docs/02-ARCHITECTURE.md)
- [Data contracts](docs/03-DATA-CONTRACTS.md)
- [Algorithms and test plan](docs/04-ALGORITHMS-AND-TESTPACK.md)
- [Architecture decision records](docs/05-ADR/README.md)
- [Fixtures and testing](docs/06-FIXTURES-AND-TESTING.md)
- [Contributing and clean-room policy](CONTRIBUTING.md)
- [Agent rules for follow-up PRs](AGENTS.md)

Open research items are tracked as `[VERIFY]` in the PRD and related documents. They are not settled facts.

## Roadmap

| Slice | Deliverable |
| --- | --- |
| PR-0 | Docs, governance, monorepo skeleton, CI |
| PR-1 | `bb-parser`: streaming parser, version gate, `diff all` parser, 2 synthetic fixtures |
| PR-2 | `dsp-engine`: FFT, step response, maneuver segmentation hints |
| PR-3 | `stick-capture`: stick capture and continuous-time `CPR` / `CMV` / `MDI`; RX-rate detection |
| PR-4 | `tuner-rules`: BF 4.5 / 2025.12 / 2026.12+ adapters, same-session gate, conflict resolver |
| PR-5 | `apps/web`: import, manual labels, report, copy CLI, JSON export/import |

## License and clean-room policy

PilotTune is licensed under [Apache-2.0](LICENSE). It is an independent clean-room implementation. No GPL-3.0 code from `betaflight/betaflight` or `betaflight/betaflight-app`, and no proprietary code or formulas from `WTRateFinder`, may be copied into this repository. See [CONTRIBUTING.md](CONTRIBUTING.md).
