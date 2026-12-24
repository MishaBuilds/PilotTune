# PilotTune

Local-first Betaflight tuning workbench for FPV pilots. PilotTune reads a `diff all` backup, Blackbox logs (`.bbl` / `.bfl`), and stick input to produce explainable tuning steps with a copyable CLI block and rollback block. Everything runs in your browser — no backend, no account, no upload.

> **Status: `v0.2.1-alpha` safety hotfix released (2026-12-24, PR-0 → PR-24).** Live: https://mishabuilds.github.io/PilotTune/ — free, open-source (Apache-2.0), offline-first in the browser (no backend, account, login, telemetry, or LLM). Full Loop Mode (backup gate, streaming binary/text log parse, manual labels, FFT, step response, pilot metrics, mechanical health, gated CLI plan) and Stick-First / Whoop Mode (backup audit, Gamepad/WebHID stick capture with separate poll and unique-update rates, symptom questionnaire, safe deltas) are implemented. v0.2 adds an **experimental** WebSerial MSP/CLI panel (mock-tested only, never validated on a real FC), a local IndexedDB fleet history with FFT wear comparison, a `diff all` migration wizard, power-sag diagnostics, Pilot DNA transfer, an offline Field Conductor, a 2D Stick Trainer, an **EN/RU** interface with dynamic message localization, a shareable Team Config Card (PNG + compact `#share=` link), the pit-lane telemetry UI with an App Shell (`Start / Tune / Lab / Tools`), lazy-loaded secondary panels, and service worker `pilottune-shell-v7` for offline reloads. `v0.2.1-alpha` closes the final-audit safety findings: WebSerial writes bind to the plan backup SHA-256, evidence changes hide and block stale plans, multi-session headers stay per flight, `thrust_linear` is numeric/diagnostic-only, log retention is bounded, and workers/parser/service-worker scopes are hardened. The default FC path is still manual: paste the CLI yourself. Binary `.bbl` is verified on spec-accurate synthetic fixtures and four real BF 4.5.2 logs; real BF 2025.12 / 2026.12 logs, a real TinyWhoop log, and real hardware validation (`V-3`, `V-5`, `V-7`, `V-8`) are still awaited. See `CHANGELOG.md` and `docs/RELEASE-ANNOUNCEMENT.md`.

## Navigation

- **Start** — clean landing with two guided path cards: **Full Loop** (`Open Full Loop` / `Try 5" Race demo`) and **Stick-First** (`Open Stick-First` / `Try 1S Whoop demo`), plus quick links to migration, Stick Trainer, Field Conductor, and the local Fleet Wear demo.
- **Tune** — a guided 3-step wizard: `1. Input` (backup + log, or Stick-First inputs), `2. Analysis` (KPI strip + one active view: `Segments`, `FFT & Filters`, `Power`, `Pilot & Curves`), and `3. Plan & CLI` (human recommendation cards, selection summary, `Copy CLI` / `Copy Rollback CLI`). Raw `[VERIFY]` codes, reason codes, hashes, and audit dumps stay inside collapsed **Technical details** disclosures.
- **Lab** — `Rates & Curves`, `Stick Trainer`, `Pilot DNA`, and `Power` tabs.
- **Tools** — `Migration`, `Field Conductor`, `Fleet`, `FC Connect` (experimental), plus session file export/import.
- **Mobile** (`<= 720px`) uses a fixed 4-item bottom navigation bar with safe-area padding; the header stays compact with the `EN / RU` toggle and, once a session exists, the **Share** button (opens the Team Config Card in a modal).

## Trying it instantly

`pnpm dev` opens the Start screen with two one-click demos, no files needed:

- **Try 5" Race demo** loads a paired BF 2026.12 `diff all` and a compact binary `.bbl` through the Full Loop pipeline (parse in Worker, demo labels, analysis, plan).
- **Try 1S TinyWhoop demo** loads a BF 4.5 `diff all` with `dshot_idle_value` and RPM keys plus a 60 Hz synthetic stick capture, showing honest degradation (tremor disabled, CMV degraded) and the safe plan delta.

Both demos use committed synthetic, seeded data. They are not a substitute for a real log or a real radio.

## Trying the test fixtures

Start the dev server with `pnpm dev`, then:

- **Full Loop Mode:** load `fixtures/cli/bf-2026.12/bf-2026.12-synthetic-basic.diff-all.txt` into the backup panel, then `fixtures/blackbox/bf-2026.12-synthetic-basic.bbl` as the log. The pair verifies through the same-session gate (matching `craft_name` / `build_date` / `git_hash`). Label maneuvers on the timeline (heuristic suggestions appear after "Run analysis"; accept, edit, or reject them), then build the plan.
- **Stick-First / Whoop Mode:** load the same `diff all` backup, switch the mode selector, then import `fixtures/sticks/stick-gamepad-60hz-hover.json` as the stick capture (60 Hz: tremor disabled, CMV degraded — shown explicitly), fill the symptom questionnaire, and build the plan. Or press **Start capture** with a gamepad connected.

All committed fixtures are synthetic, seeded, and byte-reproducible (`fixtures/README.md`). No real pilot data is committed.

## Development

Requirements: Node.js `>=24` (see `.nvmrc`) and pnpm `12.30.1`.

```sh
pnpm install
pnpm dev
pnpm lint
pnpm check:gpl
pnpm typecheck
pnpm test
pnpm build
```

`pnpm dev` builds the workspace packages first, then starts the `apps/web` Vite development server, so a clean checkout works without a separate build step. `pnpm build` builds all workspace packages and the web app; the production bundle registers a tiny same-scope service worker (`pilottune-shell-v7`) for offline use. By default Vite uses a relative base (`./`), which works at the origin root or on any subpath with no `VITE_BASE_URL`. The Pages workflow sets `VITE_BASE_URL=/PilotTune/`, which emits absolute `/PilotTune/...` asset URLs; use that exact project path for the deployed site, and rebuild with `VITE_BASE_URL=/` (or omit it) for a custom domain or root/user site.

Real-log testing is opt-in and skips cleanly without the variable:

```sh
PILOTTUNE_REAL_LOGS=/path/to/your/logs pnpm test:real
PILOTTUNE_REAL_LOGS=fixtures/local pnpm test:real
```

Relative paths resolve from where you invoked pnpm (`INIT_CWD`, normally the repository root), not from the package directory. Absolute paths work unchanged, and `;` / `,` separates multiple roots. On PowerShell:

```powershell
$env:PILOTTUNE_REAL_LOGS="fixtures/local"; pnpm test:real
```

Never commit real logs. `fixtures/local/` is gitignored for local copies.

## Deploying to GitHub Pages

1. Push the repository to GitHub with `main` as the default branch.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main` (or run the `Deploy to GitHub Pages` workflow manually). `.github/workflows/deploy.yml` builds `apps/web` with `VITE_BASE_URL=/PilotTune/` and deploys it.
4. The site appears at `https://<owner>.github.io/PilotTune/`. The workflow build sets `VITE_BASE_URL=/PilotTune/`, so that build is tied to the `/PilotTune/` subpath. For a custom domain or a root/user site (`https://<owner>.github.io/`), rebuild with the default relative base or `VITE_BASE_URL=/` instead; the shell, `manifest.webmanifest`, `sw.js`, and favicon resolve relative to the deployed scope.

## Privacy

Files never leave the device. No telemetry, no analytics, no remote fonts or CDNs. Project export embeds the raw `diff all` backup text (never the log bytes) and carries a privacy warning; import validates the whole JSON before anything is accepted.

## Why PilotTune

- **Local by default.** Processing runs in the browser. No mandatory backend, account, telemetry, or LLM.
- **Explainable.** Every proposed setting change carries old value, new value, reason, confidence, and risk.
- **Version-aware.** Betaflight 4.5, 2025.12, and 2026.12+ use different PID units and D-term CLI names. PilotTune gates the firmware version before mapping any key.
- **Safe by construction.** Same-session backup checks, mechanical health gating, manual maneuver labels, and hard change-step clamps prevent blind tuning.

## Current scope

- Import `.bbl` / `.bfl` Blackbox logs and `diff all` CLI backups, plus clipboard CLI input.
- **Full Loop Mode** for 5-inch builds and TinyWhoops with Blackbox: backup gate, streaming log parse, manual labels for 8 maneuvers (`Hover`, `Slow throttle sweeps`, `Snap rolls`, `Snap flips`, `Yaw spins`, `Punch-outs`, `Split-S`, `Land`), FFT and step response, pilot metrics, mechanical health check, and a gated CLI plan.
- **Stick-First / No-Blackbox Mode** for 1S TinyWhoops without dataflash: `diff all` audit, Gamepad/WebHID stick capture, flight symptom questionnaire, and safe deltas.
- **Field Conductor:** an offline voice/beep coach for the 8-maneuver test pack (5" Race and 1S TinyWhoop presets, editable durations, optional screen wake lock) that needs no network and no installed TTS voices.
- **Stick Trainer:** a built-in 2D canvas mini-trainer with six drills, a Mode 2 HUD, demo/gamepad/WebHID input, honest poll vs unique-update rates, and one-click capture into the session metrics and MDI heatmap.
- Local JSON project export/import.
- v0.2 alpha: local **fleet history** in IndexedDB (quads, saved sessions, FFT noise/wear comparison, delete and clear-all; JSON export/import compatible) with a graceful fallback when storage is unavailable.
- v0.2 alpha: optional **experimental WebSerial** panel for MSP v1 metadata, `diff all` capture, `status`, guarded plan/rollback CLI apply, and a separate explicit `save`. Writes require a same-session backup confirmation. **Mock-tested only; untested on real FC hardware.** Manual file + clipboard remains the default path.
- Built-in **migration wizard** for `diff all`: BF 4.5 → 2025.12 / 2026.12+ with profile-aware D-term value moves (never zeroes an active D), confirmed renames, and manual-review flags. It prints a commented CLI script; it never saves.
- **Power & battery sag** diagnostics: `vbat` vs throttle bins, pack/cell minimum and sag, an explicit cell-count estimate, and advisory TPA / sag-compensation hints. Internal resistance stays unavailable when the log has no verified current channel. Stick-First adds review-only **1S TinyWhoop presets** (LiHV/LiPo chemistry, 65/75/85 mm frames) that never overwrite your backup.
- **Pilot DNA transfer**: carry Actual Rates between quad classes and camera angles with an explicit blend and scale, source-vs-target SVG curves, a before/after table, and a portable `PilotDnaV1` JSON. Tilt geometry is `[VERIFY] V-7`.
- **EN/RU interface**: a typed zero-dependency i18n layer (a missing Russian key is a TypeScript error), a header `EN / RU` toggle, `localStorage` persistence with a private-mode fallback, `navigator.language` auto-detection, and `<html lang>` updates. Betaflight CLI names, reason codes, and units stay in Latin.
- **Shareable Team Config Card**: a 1200×630 PNG card (craft, firmware, camera angle, Actual Rates table and curves, health badge, up to six selected deltas, `No raw .bbl included`) plus a compact `#share=` link. The link carries only small validated fields (no raw `.bbl`, no raw `diff all`), has a hard size limit, and strict decode validation. Opening a valid link shows a preview banner that applies nothing until you choose to load it into the preview or send it to DNA Transfer.

Still out of scope: reading Betaflight Autotune/chirp data, a mandatory LLM adapter, and `SharedArrayBuffer`.

## Repository layout

```text
apps/web                 Vue 3 + Pinia + Vite PWA scaffold
packages/bb-parser       Streaming Blackbox parser and version gate (PR-1)
packages/dsp-engine      FFT, step response, segmentation hints (PR-2)
packages/stick-capture   Gamepad/WebHID capture and pilot metrics (PR-3)
packages/tuner-rules     Firmware adapters, gates, rules, clamps, CLI output (PR-4)
packages/fc-client       v0.2 WebSerial MSP v1 / guarded CLI client (mock-tested)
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
- [Release announcement drafts](docs/RELEASE-ANNOUNCEMENT.md)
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
| PR-6 | `bb-parser`: binary Blackbox decoder, auto-detect, binary fixtures, opt-in real-log test |
| PR-7 | `stick-capture` + `apps/web`: WebHID adapter, honest poll/update rates, one-click demos, UI polish, subpath PWA |
| PR-8 | Release hardening: real-log verification (`V-3`, `PILOTTUNE_REAL_LOGS`) and real-device verification (`V-5`) |
| PR-9 | v0.1 polish, `v0.1.0-alpha` GitHub Release, announcement drafts |
| PR-10 | `fc-client`: experimental WebSerial MSP v1 + guarded CLI, mock tests, optional web panel |
| PR-11 | `apps/web`: IndexedDB fleet history and FFT wear comparison |
| PR-12 | `apps/web`: 2 kHz FFT demo, filter/RPM overlays, fleet wear demo |
| PR-13 | `apps/web`: multi-session picker, selective CLI checkboxes, human reason cards |
| PR-14 | `apps/web`: Actual Rates and throttle-curve visualizer with MDI heatmap |
| PR-15 | `tuner-rules` + `apps/web`: BF 4.5 → 2025.12 / 2026.12+ `diff all` migration wizard |
| PR-16 | `dsp-engine` + `apps/web`: power-sag diagnostics and 1S TinyWhoop presets |
| PR-17 | `stick-capture` + `apps/web`: Pilot DNA rate transfer across classes and camera angles |
| PR-18 | `apps/web`: offline audio Field Conductor for the 8-maneuver test pack |
| PR-19 | `apps/web`: in-browser 2D stick calibration mini-trainer |
| PR-20 | `apps/web`: EN/RU i18n and the shareable Team Config Card (PNG + `#share=` link) |
| PR-21 | `apps/web`: full UI/UX redesign — design system, Start/Tune/Lab/Tools App Shell, guided Tune wizard, visual polish |
| PR-22 | `apps/web`: pit-lane telemetry visual system and full RU coverage |
| PR-23 | `apps/web`: dynamic RU localization, async code-splitting, SW v6, and `v0.2.0-alpha` release |
| PR-24 | PR-24a/b/c final-audit safety, robustness, CI/docs/release hotfix and `v0.2.1-alpha` release |

## License and clean-room policy

PilotTune is licensed under [Apache-2.0](LICENSE). It is an independent clean-room implementation. No GPL-3.0 code from `betaflight/betaflight` or `betaflight/betaflight-app`, and no proprietary code or formulas from `WTRateFinder`, may be copied into this repository. See [CONTRIBUTING.md](CONTRIBUTING.md).
