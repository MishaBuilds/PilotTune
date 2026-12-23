# PilotTune v0.1.0-alpha

First public alpha of PilotTune, a local-first Betaflight tuning workbench for FPV pilots. Everything runs in the browser: no backend, account, telemetry, or LLM.

Live site: https://mishabuilds.github.io/PilotTune/

## What works

- Full Loop Mode: `diff all` backup gate, streaming `.bbl` / `.bfl` parse in a Worker, manual maneuver labels, FFT, step response, pilot metrics, mechanical health check, and a gated CLI plan with rollback block.
- Stick-First / Whoop Mode: backup audit, Gamepad / WebHID capture with separate poll and update rates, symptom questionnaire, and safe deltas.
- Two one-click demos (5-inch race Full Loop, 1S TinyWhoop Stick-First), no files needed.
- Local JSON project export / import. Files never leave the device.
- Firmware gate accepts BF 4.5.x, 2025.12.x, and 2026.12.x+; unknown versions are rejected.

## Validation

- Binary `.bbl` decoding verified on the committed spec-accurate synthetic fixtures.
- Four real BF 4.5.2 logs parse with zero terminal errors (`pnpm test:real`, logs kept local and never committed).

## Known limitations

- No flight-controller write path in this alpha. PilotTune produces a copyable CLI block; you paste it yourself.
- Real hardware validation is incomplete: `V-3` (4.5 vs 2026.x header deltas), `V-5` (measured radio/WebHID rates), `V-7` (`Roll+Yaw` sign), `V-8` (raw-to-standard scales).
- Maneuver labels are manual. Heuristics only suggest.
- No chirp / Autotune reading, fleet history, audio test pack, or LLM adapter.

Clean-room Apache-2.0 implementation. See `docs/01-PRD.md` section 11 for the `[VERIFY]` register.
