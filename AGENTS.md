# AGENTS.md — PilotTune

Hard rules for every agent session. Read `docs/01-PRD.md`, `docs/02-ARCHITECTURE.md`, `docs/03-DATA-CONTRACTS.md`, `docs/04-ALGORITHMS-AND-TESTPACK.md`, and `docs/06-FIXTURES-AND-TESTING.md` before changing code.

## Scope

- Implement only the current PR slice from the roadmap. Do not pull work forward from PR-1…PR-5.
- v0.1 is a browser-only, offline-capable app. No mandatory backend, account, telemetry, or LLM.
- v0.1 accepts `.bbl` / `.bfl` import and clipboard CLI. v0.2 alpha adds an optional experimental WebSerial panel, local IndexedDB fleet history, and the optional offline Field Conductor audio/beep test-pack coach; keep all three optional. Do not add automatic FC writes, LLM calls, or `SharedArrayBuffer`.
- `packages/fc-client` is the v0.2 WebSerial MSP/CLI boundary. Only the explicit optional panel in `apps/web` may import it; no v0.1 flow may depend on it. WebSerial is mock-tested only until real-FC validation closes `V-5`.
- Do not write application business logic outside the owning package.

## Clean-room and licensing

- Project license is Apache-2.0. Copying GPL-3.0, GNU Affero, or GNU Lesser code into `packages/` or `apps/` is forbidden.
- Never copy code, comments, tests, or prose from `betaflight/betaflight` or `betaflight/betaflight-app` (GPL-3.0).
- Never copy code or formulas from `WTRateFinder` (proprietary, all rights reserved). Use only the transparent definitions in `docs/04-ALGORITHMS-AND-TESTPACK.md`.
- Public Betaflight CLI output, setting names, and range facts are interface facts, not copied implementation.
- Do not weaken the `check:gpl` gate or replace it with a grep for `betaflight`.

## Firmware and data safety

- Run the firmware **version gate before any key mapping or normalization**. Accept only BF `4.5.x`, `2025.12.x`, and `2026.12.x+`. Reject unknown versions.
- Always store raw CLI text, raw values, and the version tag. Compute physical units on demand. Never fill a missing CLI value with an assumed default.
- `0` is a valid value. Never use `||`, truthiness checks, or `??` to replace a finite zero. Check with `Number.isFinite`.
- Versioned D-term mapping:
  - BF 4.5: `d_min_*` = Base D (floor), `d_*` = peak D.
  - BF 2025.12+: `d_*` = Base D (floor), `d_max_*` = peak D (D Max).
- A write recommendation requires a same-session `diff all` backup and log match (`craft_name`, `build_date`, `git_hash` where present) plus the backup SHA-256. Block on mismatch or insufficient identity.
- Run the **Mechanical Health Check before aggressive tuning**. Only `scope: 'full-loop'` with `status: 'pass'` sets `aggressiveTuningAllowed: true`; every non-pass status blocks all aggressive rules, including RPM-filter rules when `MOTOR_POLES` is not `ok`. Stick-First health is always `scope: 'stick-first'`, `status: 'insufficient-data'`, `aggressiveTuningAllowed: false`.
- Stick-First plans require `StickFirstAudit` (version, RPM filters, `motor_poles`, `dyn_idle`, `thrust_linear`, `vbat_sag_compensation`, `yaw_spin_recovery`), `StickCaptureRecord`, and `FlightSymptomQuestionnaire`; persist all three in `SessionRecordV1`.
- Keep non-blocking rule diagnostics (`MISSING_CLI_VALUE`, `CONFLICT_NO_CHANGE`, suppressed aggressive rules) in `ChangePlan.diagnostics`; only `blockers` disable write recommendations.
- Raw-to-standard scales (`rcCommand`, gyro full scale, motor normalization) are `[VERIFY] V-8`. Missing or unverified scale disables the dependent metric/check; never guess.
- Maneuver labels are manual. Heuristics may only create suggestions with `suggestedByHeuristic: true`; unconfirmed suggestions never drive analysis or tuning. Heuristic threshold changes never overwrite confirmed labels.
- Separate `Hover`, `Punch-outs`, and `Split-S` analyses. Do not pool them.
- Keep streams separate: `RawStickStream` (pre-rates, pre-throttle-curve), `BlackboxRcCommandStream` (`rcCommand[0..2]` pre-rates, `rcCommand[3]` post-throttle-curve), `SetpointStream` (post-rates, post-RC-smoothing, deg/s), and `GyroStream`. Detection of RX updates must use plateau/update events, not log frame rate.
- Compute `CPR`, `CMV`, `MDI`, and all rates in continuous time using measured timestamps. Carry `sampleRateHz` and `effectiveRxRateHz`. Below 100 Hz, disable tremor analysis and flag CMV as degraded.
- Apply the hard change-step clamps in `docs/04-ALGORITHMS-AND-TESTPACK.md` after conflict resolution. Never bypass them.
- `Roll+Yaw` body-to-camera conversion is `[VERIFY]` until simulation and real-log validation. Keep the sign convention explicit and do not present it as verified.
- Unknown firmware details stay in the `[VERIFY]` register. Do not invent CLI names, headers, defaults, or Autotune formats.

## Parser and UI boundaries

- Blackbox parsing stays pure TypeScript behind `IBlackboxParser`. Keep it replaceable by the Rust `blackbox-log` WASM path.
- Large logs (50–100 MB) stream in chunks through a Web Worker with `Transferable` `ArrayBuffer`s. Do not load or decode a whole log on the main thread.
- All package boundaries and dependency directions are defined in `docs/02-ARCHITECTURE.md`.
- Keep `apps/web` local-only. Clipboard writes happen only from a user gesture.
- No external network calls, CDNs, fonts, or analytics in v0.1.

## Verification and delivery

- Every PR must pass `pnpm lint`, `pnpm check:gpl`, `pnpm typecheck`, `pnpm test`, and `pnpm build`.
- Add tests and fixtures for every new branch, parser mapping, gate, clamp, or metric. Update golden files only from reproducible synthetic fixtures.
- New `[VERIFY]` items go into `docs/01-PRD.md` and the relevant ADR/testpack. Resolved items move to docs with a dated note and a test.
- Never commit real pilot logs, GPS/home coordinates, craft IDs, API keys, or personal data. Fixtures follow `fixtures/README.md` and `docs/06-FIXTURES-AND-TESTING.md`.
- Do not disable CI checks, add `any`, or silence type errors to make a build pass.
