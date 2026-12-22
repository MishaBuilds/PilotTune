# ADR-002: Dual-mode operation and same-session backup gate

- **Status:** Accepted
- **Date:** 2026-12-22
- **Deciders:** PilotTune maintainers
- **Related:** `docs/01-PRD.md` §6–7, `docs/03-DATA-CONTRACTS.md` §3, `docs/05-ADR/004-tuner-rules-and-safety.md`

## Context

PilotTune serves two different realities:

- **Full Loop Mode:** 5-inch racing/freestyle builds and TinyWhoops with Blackbox dataflash. The pilot has both a `diff all` backup and a `.bbl` / `.bfl` log.
- **Stick-First Mode:** 1S TinyWhoops (65 / 75 mm) that often have no dataflash. The pilot has a `diff all` backup and can capture stick input, but no log.

A tuning plan computed from a backup and a log from different sessions can apply changes to the wrong configuration. Identity fields are not always complete. Betaflight 2026.12 also resets stored settings to defaults on upgrade, raising the cost of mixing sessions or assuming settings survived an upgrade.

v0.1 also has a strict safety boundary: no WebSerial and no FC profile writes. The output is a copyable CLI plan plus a rollback block.

## Decision

### 1. Two modes with separate evidence rules

| | Full Loop Mode | Stick-First Mode |
| --- | --- | --- |
| Inputs | `diff all`, `.bbl` / `.bfl` | `diff all`, Gamepad/WebHID stick capture, symptom questionnaire |
| Backup requirement | Required | Required |
| Log requirement | Required | None |
| Gate | Same-session pair gate | Backup-tagged (`not-applicable-stick-first`) with backup SHA-256 |
| Analysis | Manual labels, DSP, pilot metrics, mechanical health | `diff all` audit, stick metrics, symptoms |
| Aggressive deltas | Allowed only after `pass` mechanical health | Never offered; safe deltas only |
| FC access | None in v0.1 | None in v0.1 |

### 2. Same-session gate for Full Loop

- Require `kind: 'diff-all'` and a gated log header from the same firmware family.
- Compare `craft_name`, `build_date`, and `git_hash` where present: trim leading/trailing ASCII whitespace only (preserve internal whitespace), compare `craft_name`/`build_date` case-sensitively, lowercase `git_hash`.
- Any field present on both sides and unequal -> `mismatch`.
- No comparable identity field on both sides -> `insufficient-identity`. This blocks write recommendations rather than passing silently.
- Store `backupSha256 = SHA-256(UTF-8(rawText))`. The hash binds every `ChangePlan` to the exact backup snapshot.
- `pairVerified` is true only for `status === 'verified'`.
- If the pair is not verified, analysis may still be visible for diagnostics, but `writeRecommendationsAllowed` is false and `deltas`, `cliBlock`, and `rollbackCliBlock` are empty.

### 3. Stick-First is explicitly not a pair verification

Stick-First uses `status: 'not-applicable-stick-first'`, `pairVerified: false`, `backupSha256` set, and no log fields. It is not labeled as verified same-session. It may produce safe deltas because it has no log to contradict. A complete Stick-First session stores `StickFirstAudit` (firmware version, RPM filters, `motor_poles`, `dyn_idle`, `thrust_linear`, `vbat_sag_compensation`, `yaw_spin_recovery`), a JSON-safe `StickCaptureRecord`, and a `FlightSymptomQuestionnaire`; all three persist in `SessionRecordV1` and are required for a Stick-First plan.

### 4. Mechanical Health before aggressive tuning

- Full Loop computes Mechanical Health with `scope: 'full-loop'` from log/DSP evidence, `diff all` hardware audit, and labels.
- Only `scope: 'full-loop'` with `status === 'pass'` sets `aggressiveTuningAllowed: true`. `caution`, `fail`, and `insufficient-data` suppress all aggressive rules and surface the checks; safe rules may still produce a plan.
- `motor_poles` is audited from `diff all` (typical 14 on 5-inch, 12 on 0702 / 0802 TinyWhoop motors). A mismatch is `caution` and therefore blocks every aggressive rule, including RPM-filter rules; RPM-filter deltas additionally require `motorPolesStatus === 'ok'`.
- Stick-First has no flight-dynamics health evidence: its report uses `scope: 'stick-first'`, `status: 'insufficient-data'`, `aggressiveTuningAllowed: false`, and it never offers aggressive deltas.
- Non-blocking rule diagnostics (`MISSING_CLI_VALUE`, `CONFLICT_NO_CHANGE`, suppressed aggressive rules) are stored in `ChangePlan.diagnostics` and do not empty a plan; only `blockers` disable write recommendations.

### 5. Deferred persistence and write paths

- v0.1 keeps sessions in memory and local JSON export/import. Fleet history in IndexedDB is v0.2.
- WebSerial and `fc-client` profile 1–4 read/write are v0.2. `fc-client` stays a stub in v0.1.
- The v0.1 plan ends at clipboard copy, generated from an explicit user gesture. There is no `save` line and no automatic serial write.

## Consequences

### Positive

- Clear separation between log-backed and stick-only evidence.
- Mixed backups/logs cannot produce write recommendations.
- Missing identity is treated conservatively, not as a pass.
- Safe output and rollback are available without giving the browser control of the FC.

### Negative / costs

- Full Loop users with incomplete identity metadata cannot receive write recommendations until they provide a dump with identity fields or use Stick-First.
- Stick-First cannot claim same-session verification and cannot offer aggressive tuning.
- Additional UI states (`mismatch`, `insufficient-identity`, `not-applicable-stick-first`, health statuses) must be designed and tested in PR-5.

## Alternatives considered

| Alternative | Why rejected |
| --- | --- |
| Apply recommendations without a backup | Loses rollback and version assurance |
| Trust only `craft_name` | Often missing or shared by multiple craft; identity must use all available anchors |
| Treat all missing identity as matched | Unsafe; could apply a 2026.12 plan to a reset configuration |
| Block Stick-First entirely | Excludes the priority TinyWhoop use case with no dataflash |
| Use Stick-First to justify aggressive tuning | No log evidence and no mechanical health data |
| Add WebSerial in v0.1 | Expands scope and risk; approved boundary is export/copy only |

## Verification

- PR-4 tests cover every same-session status, identity-field combination, backup SHA binding, plan invariants, and Stick-First status.
- PR-5 browser tests cover blocked vs allowed plan UI, copy gesture, JSON round-trip, and absence of any FC write path.
- `[VERIFY] V-6` (name collision check) must be completed by the owner before the repository is published.

## Revisit triggers

- Betaflight adds reliable session IDs to backups/logs -> add them as a higher-priority identity field in a new ADR.
- v0.2 introduces `fc-client`: write gating must keep the same pair-verification and user-confirmation rules, with new tests.
- User research shows `insufficient-identity` blocks too many legitimate pilots -> improve metadata collection/instructions, not weaken the gate silently.
