# ADR-004: Versioned tuner rules, safety gates, and hard step clamps

- **Status:** Accepted
- **Date:** 2026-12-22
- **Deciders:** PilotTune maintainers
- **Related:** `docs/01-PRD.md` §8, `docs/03-DATA-CONTRACTS.md` §1–2, §9–10, `docs/04-ALGORITHMS-AND-TESTPACK.md` §8–9

## Context

Tuning advice is only safe if the firmware version, actual CLI values, session identity, mechanical condition, and step size are all handled explicitly.

Confirmed facts that shape the rules:

- Target families are BF `4.5.x`, `2025.12.x`, and `2026.12.x+`.
- BF 2026.12 physical PID units: `P` = `%/100 deg/s`, `I` = `ms` reset time, `D / D Max / FF` = `ms` lead time.
- Upgrading to BF 2026.12 resets stored settings to defaults.
- D-term CLI names changed:
  - BF 4.5: `d_min_*` = Base D (floor), `d_*` = peak.
  - BF 2025.12+: `d_*` = Base D (floor), `d_max_*` = peak (D Max).
- Feedforward CLI facts:

  | Key | Range / values | BF 4.5 default | BF 2025.12+ default |
  | --- | --- | --- | --- |
  | `feedforward_jitter_factor` | 0–20 | 7 | 7 |
  | `feedforward_smooth_factor` | 0–95 | 25 | 65 |
  | `feedforward_transition` | 0–100 | 0 | 0 |
  | `feedforward_averaging` | `OFF`, `2_POINT`, `3_POINT`, `4_POINT` | `OFF` | `2_POINT` |
  | `feedforward_boost` | 0–50 | 15 | 15 |
  | `feedforward_max_rate_limit` | 0–200 | 90 | 90 |
  | `feedforward_yaw_hold_gain` | read from backup | absent | present in 2025.12+ |
  | `feedforward_yaw_hold_time` | read from backup | absent | present in 2025.12+ |

  Defaults are documentation facts, not runtime fallbacks.
- `0` is valid (for example `feedforward_transition = 0` or `feedforward_jitter_factor = 0`). Falsy fallbacks are bugs.
- `motor_poles` is a critical hardware audit item for RPM filters (typical 14 on 5-inch, 12 on 0702 / 0802 TinyWhoop motors).
- Exact 2026.12 Autotune CLI names and `.bbl` chirp segment format are `[VERIFY] V-1`, `V-2`. Betaflight Autotune (50° / 60° / 72.5° phase margin, `chirp_repeat`) is not duplicated.

## Decision

### 1. Version gate before every mapping

- Detect version from `# version` / log header before parsing keys or columns.
- Select one of three `FirmwareAdapter`s: `4.5`, `2025.12`, `2026.12+`. `2025.12` and `2026.12+` share the D-term alias layout and FF defaults in this ADR while keeping separate version identity for future divergence.
- Unsupported or missing version rejects the input; no adapter is selected.
- Adapters expose semantic fields (`baseD`, `peakD`) and generate CLI keys valid for their family.
- Raw CLI snapshots and version tags are always retained. Units are interpreted on demand by the adapter.

### 2. No silent defaults; zero is valid

- Read every setting from `diff all` / actual log data. If a required key is missing, return `MISSING_CLI_VALUE` and do not propose the dependent delta.
- Presence is checked separately from value. Use `Number.isFinite`; never `value || default`.
- When data is missing, ask for a full `dump` / defaults instead of guessing.

### 3. Explainable rule output

Every delta must carry:

```text
key, oldValue, newValue, reasonCode, confidence, riskLevel,
clamped, requestedValue, evidence[]
```

- `oldValue` and `newValue` are raw CLI tokens.
- One final delta per CLI key.
- Rule outcomes are deterministic for the same inputs and profile.
- Profiles (`5-inch-racing`, `5-inch-freestyle`, `tinywhoop-1s`) own separate weight sets; unknown profile uses no aggressive rules.

### 4. Conflict resolution and feedforward rule

Order: safety rules -> missing-input gates -> profile-weighted proposals -> conflict resolution -> hard clamps -> CLI formatting.

- Explicit safety rules dominate.
- Ties keep the old value, produce no delta for that key, and record `CONFLICT_NO_CHANGE` in `ChangePlan.diagnostics`.
- A skipped rule (for example missing CLI input) also records a diagnostic; diagnostics are non-blocking.
- When `feedforward_jitter_factor` is finite and `> 0` and `feedforward_transition` is present and non-zero, set `feedforward_transition = "0"` with `FF_TRANSITION_RESET_FOR_JITTER`.
- This transition reset is a safety directive and is exempt from the feedforward step cap. If either key is missing, emit a `MISSING_CLI_VALUE` diagnostic and do not assume defaults.

### 5. Hard change-step clamps

After conflict resolution, clamp every final numeric delta. Limits apply per plan (one iteration):

| Target | Limit |
| --- | --- |
| D family (`D`, `D Max`, Base D) | `abs(Δ) <= min(4.0, max(1.0, 0.10 * abs(old)))` CLI units |
| Feedforward numeric keys | `abs(Δ) <= min(3.0, max(1.0, 0.10 * abs(old)))` CLI units |
| P / I gains | `abs(Δ) <= min(5.0, max(1.0, 0.08 * abs(old)))` CLI units |
| Low-pass / notch cutoffs (Hz) | `old > 0`: `abs(Δ) <= 0.15 * abs(old)`; `old = 0`: re-enable is one discrete topology change, no numeric cap, value must be a valid adapter/CLI cutoff |
| Filter multipliers and notch range bounds | `abs(Δ) <= max(0.05, 0.10 * abs(old))`; bounds must not cross |
| Discrete filter changes | at most 1 per axis per plan (including cutoff enable from `0`); cannot combine with a cutoff increase on the same axis |

- Clamp toward the old value, quantize in the same direction, and preserve the raw requested token.
- A clamp result equal to the old value means no delta.
- Mark `clamped: true`, set `requestedValue`, and attach the matching clamp reason code.
- Clamps cannot be disabled by rules, profile weights, or user preference in v0.1. The only reset exempt from its cap is the explicit FF-transition safety reset.

### 6. Gates before rules

- Full Loop requires verified same-session gate. Missing backup, mismatch, insufficient identity, or firmware mismatch blocks write recommendations. No CLI block is generated.
- Stick-First uses backup-only (`not-applicable-stick-first`) and offers safe deltas only. A Stick-First plan requires complete `StickFirstAudit` (version, RPM filters, `motor_poles`, `dyn_idle`, `thrust_linear`, `vbat_sag_compensation`, `yaw_spin_recovery`), `StickCaptureRecord`, and `FlightSymptomQuestionnaire`, all persisted in `SessionRecordV1`; missing audit keys are diagnostics, never defaults.
- Mechanical Health runs before aggressive tuning. Only `scope: 'full-loop'` with `status === 'pass'` sets `aggressiveTuningAllowed: true`. Any non-pass status blocks all aggressive rules; `motor_poles` caution additionally requires `motorPolesStatus === 'ok'` for RPM-filter deltas. Stick-First reports are always `scope: 'stick-first'`, `status: 'insufficient-data'`, `aggressiveTuningAllowed: false`.
- Confirmed manual maneuver labels are required for label-dependent rules. Heuristic-only segments are ignored.
- `ChangePlan.diagnostics` carries non-blocking findings (`MISSING_CLI_VALUE`, `CONFLICT_NO_CHANGE`, suppressed aggressive rules). Only `ChangePlan.blockers` disables write recommendations and empties deltas/CLI blocks.

### 7. Output remains copy-only

- `cliBlock` and `rollbackCliBlock` contain `set key = value` lines only, no `save`.
- `rollbackCliBlock` restores exact old tokens.
- No v0.1 code writes to a flight controller. Copy happens only from a user gesture.
- v0.1 does not read chirp/Autotune 2026.12 data (`V-1`, `V-2`; v0.2+).

## Consequences

### Positive

- Same rule code works across firmware families without leaking key names into UI.
- Zero and missing values are handled safely and visibly.
- Maximum D/filter/FF step per iteration is bounded and testable.
- Users receive transparent evidence and a rollback block.

### Negative / costs

- More adapter code and fixtures for three version families.
- Hard clamps can make a strongly desired change take several flight iterations.
- Insufficient metadata or health data blocks aggressive tuning by design.
- Autotune/chirp support must wait for verified facts.

## Alternatives considered

| Alternative | Why rejected |
| --- | --- |
| Hard-code BF 4.5 D keys everywhere | Wrong on 2025.12+; silently changes the wrong semantic parameter |
| Fill missing keys with documented defaults | Actual aircraft may differ; defaults are version-dependent and resets occur |
| Treat `0` as missing | Breaks valid zero values such as FF transition |
| Allow unlimited D/filter changes | Risk of oscillation, motor heat, or fly-away; violates safety requirement |
| Emit separate P/FF/D changes across many keys to bypass caps | Violates the per-key clamp and one-step safety model |
| Copy Betaflight Autotune/CLI parsing code | GPL-3.0; clean-room violation |
| Auto-save via WebSerial | Out of v0.1 scope and unsafe without explicit hardware workflow |

## Verification

- PR-4 tests: adapter alias matrix, partial D fields, FF key names/ranges/zero handling, missing-value diagnostics, same-session matrix and identity whitespace rules, health policy and scope, `motor_poles` caution behavior, `StickFirstAudit`/capture/questionnaire validation, conflict-resolution diagnostics, every clamp boundary (including `old = 0` cases), CLI/rollback exactness, blocked-plan invariants, Stick-First plan.
- PR-5 tests: blocked/allowed UI and copy-only output.
- `V-1`, `V-2` must be resolved with evidence before any v0.2+ Autotune/chirp reader is implemented.

## Revisit triggers

- New Betaflight family changes D-term aliases, physical units, or FF semantics -> add adapter + fixtures + ADR update.
- New firmware header fields (`V-3`) or verified Autotune facts (`V-1`, `V-2`) arrive.
- v0.2 introduces `fc-client`; the same clamps and gates must remain in force for writes.
