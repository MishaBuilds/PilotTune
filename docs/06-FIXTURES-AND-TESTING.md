# Fixtures and Testing

| Field | Value |
| --- | --- |
| Status | Normative for PR-0…PR-5; version 0.1 |
| Date | 2026-12-22 |
| Related | `docs/04-ALGORITHMS-AND-TESTPACK.md`, `fixtures/README.md`, `CONTRIBUTING.md` |

## 1. Testing principles

1. **Synthetic first.** Deterministic generated inputs are preferred over real pilot logs.
2. **Test the contract and the invariant.** Each test names the ADR, contract section, or algorithm rule it protects.
3. **Zero is data.** Tests must prove finite zero values survive parsing, validation, rules, and CLI formatting.
4. **Missing is not default.** Tests must prove missing settings produce diagnostics, not guessed values.
5. **Version boundary tests are mandatory.** Every parser/rule feature is tested across BF 4.5, 2025.12, and 2026.12+ where its behavior differs.
6. **No network.** Tests run offline and make no external requests.
7. **Deterministic.** Seeded PRNG for synthetic noise; no dependence on wall-clock time or test order.
8. **Generous performance limits.** Performance tests assert bounded memory/streaming behavior and a generous upper time limit, not micro-benchmark numbers.
9. **Browser behavior needs a browser check.** Pure logic is tested in Node/Vitest; user journeys and layout are checked in a real browser in PR-5.
10. **Open facts stay open.** A test must not encode an unverified Betaflight detail as a confirmed fact unless it is explicitly marked `[VERIFY]` and isolated behind a fixture/metadata note.

## 2. Test layers and tools

| Layer | Tool | Scope | Current in PR-0 |
| --- | --- | --- | --- |
| Static checks | ESLint 10 flat config | TS, JS, Vue essential rules, `no-explicit-any: error` | Yes |
| Types | `tsc`, `vue-tsc` | strict workspace compiler options, SFC types | Yes |
| Copyleft gate | `scripts/check-license-headers.mjs` | all tracked text files; copyleft SPDX / GNU license header patterns | Yes |
| Unit / contract | Vitest 5 | package logic, pure functions, validators | Package smoke tests |
| Golden / fixture | Vitest 5 + fixtures | parser, DSP, rules outputs from synthetic fixtures | Added from PR-1 |
| Performance | Vitest 5, generated temp data | 100 MB streaming and bounded memory | Added in PR-1 |
| Browser journey | Browser automation in PR-5 | import, labels, report, copy, JSON, offline, responsive | Added in PR-5 |
| Hardware check | Manual device matrix | Gamepad/WebHID rates; future WebSerial in v0.2 | Tracked as `V-5` |

Run from the repository root:

```sh
pnpm install
pnpm lint
pnpm check:gpl
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test` runs every workspace package's `test` script. A focused run uses `pnpm --filter @pilottune/<package> test`.

## 3. Fixture policy

### 3.1 Rules

- Committed fixtures must be small (target under 250 KB each) and reproducible.
- Every fixture has a provenance record:
  - synthetic or real;
  - generator/script and version, or source and explicit redistribution permission;
  - license (Apache-2.0-compatible);
  - SHA-256 of the fixture;
  - known limitations and any `[VERIFY]` dependency.
- Real logs are accepted only if they are needed to close a `[VERIFY]` item or prove a field layout, and only after:
  - removing GPS tracks, home coordinates, pilot/craft names, device IDs, and any personal data;
  - receiving explicit permission to redistribute under Apache-2.0 terms;
  - recording the permission in the fixture metadata (without private contact details).
- Never commit credentials, API keys, `.env` files, or unredacted logs.
- Large logs (50–100 MB) are generated at test time into the OS temp directory and deleted afterward.
- Fixtures are not fetched from the network at test time.

### 3.2 Layout and naming

```text
fixtures/
  README.md
  cli/          <family>/<case>.diff-all.txt + .meta.json
  blackbox/     <family>-<feature>-<case>.bbl|.bfl + .meta.json
  sticks/       <source>-<rate>-<case>.json + .meta.json
  expected/     golden JSON outputs
  generators/   deterministic fixture generators
```

Naming: `<family>-<feature>-<case>.<ext>`, lowercase with dots/hyphens. Examples:

- `bf-4.5-synthetic-basic.bbl`
- `bf-4.5-synthetic-basic.diff-all.txt`
- `bf-2026.12-synthetic-basic.bbl`
- `bf-2026.12-synthetic-basic.diff-all.txt`
- `stick-gamepad-60hz-hover.json`

### 3.3 PR-1 synthetic fixtures

PR-1 adds two synthetic Blackbox fixtures, each with a matching `diff all` backup and metadata:

| Fixture | Purpose |
| --- | --- |
| BF 4.5 synthetic basic | Version gate, `diff all` parse, identity fields, raw parameter preservation, D-term alias baseline |
| BF 2026.12 synthetic basic | Version gate for `2026.12+`, D-term alias mapping (`d_*` base / `d_max_*` peak), feedforward yaw-hold presence, header delta check |

Both fixtures include identity anchors (`craft_name`, `build_date`, `git_hash`) that match their backup. The 2026.12 header layout is provisional until `V-3` is resolved; the fixture metadata must say so. Do not hand-craft a fixture to match an unverified assumption without flagging it.

### 3.4 PR-6 binary fixtures

PR-6 adds spec-accurate synthetic binary `.bbl` fixtures generated by `fixtures/generators/gen-binary-basic.mjs` through the clean-room encoder in `fixtures/generators/binary-lib.mjs`:

| Fixture | Purpose |
| --- | --- |
| `bf-4.5-binary-basic.bbl` | BF 4.5 binary header, `d_min` keys, all supported encodings, slow frame, sync-beep event, end-of-log |
| `bf-2026.12-binary-basic.bbl` | 2026.12 binary header, `d_max` keys, high-resolution and feedforward keys, family gate |
| `bf-2026.12-binary-multi.bbl` | Two sessions (1200 + 900 frames) in one file with ignored inter-session bytes |

Each fixture has a `.meta.json` with generator, seed, frame count, Apache-2.0 provenance, SHA-256, limitations, and the `V-3` note. They prove encoder/decoder agreement against the public format spec, not byte equality with real Betaflight hardware. Regenerate with `node fixtures/generators/gen-binary-basic.mjs`; never hand-edit binary fixture bytes.

## 4. Golden files

- Golden outputs live in `fixtures/expected/` and are generated from synthetic fixtures by committed scripts or tests.
- Golden files are reviewable JSON (stable key order, fixed numeric precision). No opaque binary snapshots.
- Update goldens only through the owning test's explicit update mechanism; never hand-edit an expected value without a matching algorithm/doc change.
- Each golden diff must be explainable by a code or fixture change in the same PR.
- Tests compare floating-point values with tolerances stated in the test; no blanket approximate comparisons that hide sign or zero errors.

## 5. Test data by PR slice

Detailed case lists are in `docs/04-ALGORITHMS-AND-TESTPACK.md` §10. Fixture focus by slice:

| Slice | Primary fixtures / generators | Critical assertions |
| --- | --- | --- |
| PR-0 | None (workspace smoke tests) | Install, lint, GPL gate, typecheck, smoke tests, build |
| PR-1 | Two synthetic `.bbl` + matching `diff all`; 1-byte chunk generator; 100 MB temp streaming generator | Version gate before mapping, event order, raw preservation, chunk invariance, Worker backpressure |
| PR-2 | Synthetic sine/noise gyro runs; first/second-order step plants; labeled segment timelines; health boundary cases | FFT peak/PSD, step metrics, grouping by Hover/Punch-outs/Split-S, hints never overwrite confirmed labels, health aggregation |
| PR-3 | Stick traces at 60/100/200/500 Hz; known 8 Hz tremor; RX plateau patterns; camera matrix cases | Time-weighted metrics, low-rate degradation, RX rate detection, camera transform signs (`V-7`) |
| PR-4 | CLI snapshots 4.5 / 2025.12 / 2026.12+; missing/zero values; identity matrix; clamp boundary cases; Stick-First audit, capture, and questionnaire records | D rename, no silent defaults, same-session blocking, health scope/policy, diagnostics vs blockers, clamps, CLI/rollback, JSON round-trip validation |
| PR-5 | Synthetic fixture bundle, Stick-First capture/questionnaire bundle + JSON project; browser test routes | Full journey, blocked states, clipboard gesture, JSON round-trip, offline/no-network, responsive/a11y |
| PR-6 | Binary `.bbl` fixtures (4.5, 2026.12, multi-session); binary encoder library; opt-in local real logs | Exact round-trip vs generator plan, family gate, chunk invariance, auto-detect, damage/truncation/wrap, every supported encoding |

## 6. PR-0 checks in detail

### 6.1 Workspace and tests

- `pnpm install --frozen-lockfile` succeeds.
- Each package and `apps/web` typechecks with strict settings.
- `pnpm test` runs Vitest in every workspace package; PR-0 smoke tests confirm package loading and the `fc-client` stub state.
- `pnpm build` emits package `dist/` files and a Vite production bundle for `apps/web`.

### 6.2 GPL / copyleft header check

`pnpm check:gpl` scans every tracked non-binary text file in the repository via `git ls-files` (falling back to a tree walk outside git), skipping `node_modules`, `dist`, `coverage`, `.vite`, and `fixtures/local`. It excludes only `LICENSE`, `scripts/check-license-headers.mjs`, and `scripts/check-license-headers.test.mjs`. Files containing NUL bytes are treated as binary and skipped. It fails on:

- any copyleft SPDX expression, including combined expressions such as `MIT OR GPL-3.0-only`;
- GPL version shorthands (such as the three-letter version form) and GNU Affero/Lesser tokens;
- full GNU copyleft license-name headers (General, Lesser, and Affero variants).

It intentionally does **not** search for `betaflight` as a forbidden word, because adapters, enums, tests, and docs legitimately reference Betaflight. Prose mentions of `GPL-3.0` without a license expression/header remain allowed.

Required verification for the gate:

1. `pnpm test:scripts` runs `scripts/check-license-headers.test.mjs` on temporary git repositories and proves combined SPDX expressions, GPL version shorthands, GNU Affero/Lesser tokens, and GNU license headers fail.
2. A tracked file containing only `betaflight` / `Betaflight` and prose `GPL-3.0` passes; an untracked file and `LICENSE` are ignored.
3. Text outside `packages/` and `apps/` (for example `tools/` or `docs/`) is covered; binary files with a NUL byte are skipped.
4. Temporary probes are removed; nothing is committed.

### 6.3 CI

`.github/workflows/ci.yml` runs on pushes to `main` and `master` and on pull requests with Node 24, pnpm 12.30.1, and a frozen lockfile:

```text
pnpm install --frozen-lockfile
pnpm lint
pnpm check:gpl
pnpm typecheck
pnpm test
pnpm build
```

A red gate must be fixed at the source. Do not skip steps, lower lint rules, add blanket ignores, or disable the GPL check.

## 7. Browser and hardware verification

- PR-5 adds browser journey tests for the main workflow at desktop and mobile viewports.
- Required browser evidence for PR-5:
  - import of a synthetic `diff all` + fixture log, or a clear fixture-generated project state;
  - manual labeling interaction and heuristic suggestion distinction;
  - report rendering and blocked-state rendering;
  - copy CLI via a user gesture, with clipboard mocked/spied where the browser denies access;
  - JSON export/import round-trip and schema rejection;
  - offline load after first load and zero external network requests;
  - keyboard navigation, focus visibility, and no horizontal overflow at mobile width.
- Real Gamepad/WebHID polling rate and WebSerial behavior in installed Android Chrome PWA cannot be proven in CI with synthetic streams. `V-5` requires a documented manual device matrix: device, browser, connection type, measured capture rate, sample count, and date. WebSerial remains out of v0.1 scope.

### 7.1 Real binary logs (opt-in, `V-3`)

Real `.bbl` / `.bfl` logs are never committed. PR-6 adds an opt-in smoke test:

```powershell
$env:PILOTTUNE_REAL_LOGS = 'C:\path\to\logs'
pnpm test:real
```

The variable accepts a directory (searched recursively) or a `;`/`,`-separated list. The test parses each log in place and asserts a `header` event, a final `summary`, and non-zero frames. It is skipped when the variable is unset. Documentation of the run (family, file count, date, result) is required before `V-3` closes.

## 8. Performance test method

See `docs/04-ALGORITHMS-AND-TESTPACK.md` §11.

- Generate the 100 MB input in the temp directory at test time.
- Feed 1 MiB slices through the Worker protocol.
- Assert backpressure (`<= 2` in-flight chunks), detached transferred buffers, exact frame count, bounded retained main-thread data, and a generous completion limit.
- Never commit large generated logs.

## 9. Flakiness and debugging

- No fixed `sleep` waits in unit tests; use fake timers or explicit promises for async coordination.
- Seeded random generators only; record the seed on failure.
- Tests must be order-independent and isolation-safe.
- A flaky test is a defect: stabilize or quarantine with an owner and issue; do not silently retry it into green.
- When a golden test fails, inspect actual vs expected and determine whether the code, fixture, or expectation is wrong. Do not mass-update goldens.

## 10. Definition of done for each slice

- [ ] Scope matches the current roadmap slice; no later-slice features pulled in.
- [ ] Contracts in `docs/03-DATA-CONTRACTS.md` updated first if a boundary changes.
- [ ] Owning package implementation and tests added.
- [ ] Synthetic fixtures/goldens added or updated with provenance.
- [ ] `[VERIFY]` register updated for any new or resolved unknown.
- [ ] `pnpm lint`, `pnpm check:gpl`, `pnpm typecheck`, `pnpm test`, `pnpm build` pass locally and in CI.
- [ ] No real personal data, secrets, GPL/proprietary copied material, or remote runtime dependency added.
- [ ] README/docs remain accurate.
