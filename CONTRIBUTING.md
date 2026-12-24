# Contributing to PilotTune

PilotTune is an Apache-2.0, clean-room project. Contributions are welcome when they preserve the safety rules, contracts, and licensing boundary below.

## Clean-room policy

PilotTune must remain independent of copyleft and proprietary implementations.

**Forbidden sources for copied material**

- `betaflight/betaflight` and `betaflight/betaflight-app`: GPL-3.0. Do not copy source code, comments, tests, documentation prose, or patches.
- `WTRateFinder`: proprietary, "All rights reserved". Do not copy code, formulas, weights, thresholds, or assets. The metrics in `docs/04-ALGORITHMS-AND-TESTPACK.md` are PilotTune's own definitions.
- Any other copyleft (GNU Affero/Lesser) or proprietary source, unless a maintainer has recorded a license review before the contribution.

**Allowed inputs**

- Public Betaflight CLI output, documented CLI setting names, value ranges, and Blackbox header facts. These are interface facts, not implementation.
- Your own code and tests written from the contracts in `docs/`.
- Synthetic fixtures and logs you own or have explicit permission to redistribute after scrubbing.
- Permissively licensed libraries compatible with Apache-2.0, after checking their license and notice requirements.

**Rules**

1. Do not paste code or comments from a forbidden source into an issue, PR, test, or commit.
2. Do not paraphrase proprietary formulas line by line. Derive algorithms from first principles and document assumptions in `docs/04-ALGORITHMS-AND-TESTPACK.md`.
3. Never add copyleft SPDX expressions or GNU copyleft license headers to any tracked file. The `pnpm check:gpl` CI gate scans all tracked text files (except `LICENSE` and the gate script/tests) and fails on them; its behavior is covered by `scripts/check-license-headers.test.mjs`. It intentionally does not reject the word `betaflight`, which is legitimate in adapters, enums, and docs.
4. State the origin of every new fixture in its README or metadata. Never commit real GPS coordinates, home points, craft IDs, pilot names, or API keys.

## Development setup

Requirements: Node.js `>=24` and pnpm `12.30.1`.

```sh
pnpm install
pnpm dev
```

`pnpm dev`, `pnpm typecheck`, `pnpm test`, and `pnpm build` build the workspace packages first (or automatically via pre-steps), so a clean checkout never hits missing `dist/` outputs. `pnpm test` also runs the license-gate script tests.

Before opening a PR, run the full local gate:

```sh
pnpm lint
pnpm check:gpl
pnpm typecheck
pnpm test
pnpm build
```

CI runs the same commands on a clean checkout. Do not weaken or bypass them.

## Change workflow

1. Pick the next roadmap slice from `docs/01-PRD.md`. Do not mix slices in one PR.
2. Read the relevant ADRs, contracts, algorithms, and testpack before editing.
3. Keep package boundaries from `docs/02-ARCHITECTURE.md`. Put parsing in `bb-parser`, signal math in `dsp-engine`, stick capture and pilot metrics in `stick-capture`, tuning policy and CLI generation in `tuner-rules`, and UI orchestration in `apps/web`.
4. Add or update strict TypeScript types in `docs/03-DATA-CONTRACTS.md` first when a boundary changes. Then implement the same shape in the owning package.
5. Add tests and synthetic fixtures. See `docs/06-FIXTURES-AND-TESTING.md` and `fixtures/README.md`.
6. Update docs when behavior changes. New unknowns go into the `[VERIFY]` table in `docs/01-PRD.md` with an owner and the evidence needed to close them.

## Engineering constraints

- TypeScript is `strict` with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `verbatimModuleSyntax`. Avoid `any`.
- All parsing, gates, metrics, and rules are deterministic pure functions unless they touch browser APIs. Keep browser I/O at the edges.
- Use `Number.isFinite` for numeric checks. Zero is valid; falsy fallbacks are bugs.
- No silent defaults for missing firmware settings. Return a missing-value diagnostic instead.
- No backend, telemetry, remote fonts, or mandatory LLM calls in v0.1.
- No `SharedArrayBuffer` in v0.1; the app must run on static hosting without COOP/COEP headers.
- Keep WebSerial optional and mock-tested in v0.2. The default path remains manual `diff all` + clipboard; never auto-write to a flight controller.
- UI changes must keep the app keyboard-accessible, responsive, and legible at mobile and desktop widths.

## Tests and fixtures

- Each PR adds the tests listed in its row in `docs/04-ALGORITHMS-AND-TESTPACK.md`.
- Prefer small deterministic tests with seeded synthetic data over large opaque binary fixtures.
- Golden files are generated from reproducible scripts and reviewed in the diff. Do not hand-edit expected values without explaining why.
- Tests must cover zero values, missing settings, version boundaries, identity mismatches, and low-rate degradation where relevant.
- Performance tests check streaming behavior and bounded memory; CI timing limits must stay generous and stable.

## Documentation and ADRs

- Project docs and code comments are written in English.
- Use an ADR in `docs/05-ADR/` when changing an accepted architecture decision. ADR status is `Proposed`, `Accepted`, `Superseded`, or `Rejected`.
- `[VERIFY]` marks an open question. Never describe a `[VERIFY]` item as a confirmed Betaflight fact.
- Keep README commands and repository layout accurate.

## Security and privacy

- Report security issues privately to the maintainers rather than in a public issue with exploit details.
- Do not attach unscrubbed logs. Blackbox logs can contain craft names, GPS tracks, and hardware identifiers.
- Clipboard writes must be triggered by an explicit user action. Never auto-write to a flight controller; v0.1 has no write path at all.
