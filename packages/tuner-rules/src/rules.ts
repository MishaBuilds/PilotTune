/**
 * Rule set (docs/04-ALGORITHMS-AND-TESTPACK.md section 9.1 pipeline steps
 * 5-6, ADR-004 sections 3-4). Clean-room, first-principles, deterministic.
 *
 * Design principles:
 * - Every rule cites evidence refs and a reason code.
 * - The FF transition safety reset is the only rule with a normative
 *   reason code (FF_TRANSITION_RESET_FOR_JITTER); all other rule deltas
 *   carry PROFILE_WEIGHT_DECISION because the docs/03 ReasonCode union has
 *   no per-rule codes, and clamp codes replace it when a request is reduced.
 * - When evidence is weak, emit a diagnostic, not a delta.
 * - Keys without a docs/04 section 9.2 clamp category (dyn_idle_min_rpm,
 *   vbat_sag_compensation) never receive numeric deltas in v0.1: an
 *   unbounded change would violate the hard-clamp pipeline.
 */
import { AXES, FF_KEYS, dTermKeyNames } from './adapters.js';
import { findCliSetting, isCliOff, parseCliSettings, toNumericSetting } from './cli-settings.js';
import type {
  Axis3,
  CraftProfile,
  DspGroup,
  DspReport,
  EvidenceRef,
  FeedforwardSettings,
  FirmwareAdapter,
  FlightSegment,
  HardwareAudit,
  ManeuverKind,
  ParsedCliSetting,
  PilotMetrics,
  PlanDiagnostic,
  RawCliBackup,
  ReasonCode,
  RiskLevel,
  FlightSymptomQuestionnaire,
} from './types.js';

/** Profile task-name mapping (documented decision, not a rename in data):
 * race-5inch -> '5-inch-racing', freestyle-5inch -> '5-inch-freestyle',
 * whoop-1s-65 / whoop-1s-75 -> 'tinywhoop-1s'. 65 vs 75 mm whoops are NOT a
 * separate weight set in v0.1; both use the tinywhoop-1s weights.
 */

export interface ProfileWeights {
  /** Fraction of old peak D proposed back per overshoot rule; 0 disables. */
  readonly dOvershootReduction: number;
  readonly rpmFilterAdjust: boolean;
  readonly ffJitterAdvice: boolean;
}

export const PROFILE_WEIGHTS: Readonly<Record<CraftProfile, ProfileWeights>> = {
  '5-inch-racing': { dOvershootReduction: 0.1, rpmFilterAdjust: true, ffJitterAdvice: true },
  '5-inch-freestyle': { dOvershootReduction: 0.08, rpmFilterAdjust: true, ffJitterAdvice: true },
  'tinywhoop-1s': { dOvershootReduction: 0.05, rpmFilterAdjust: false, ffJitterAdvice: false },
  unknown: { dOvershootReduction: 0, rpmFilterAdjust: false, ffJitterAdvice: false },
};

/** Initial defaults (docs/04 section 8 VIBRATION caution band; tunable via
 * a versioned change only, never silently). */
export const D_OVERSHOOT_PCT_THRESHOLD = 30;
export const VIBRATION_BAND_RMS_DPS_THRESHOLD = 200;
export const TREMOR_PCT_THRESHOLD = 15;

/** Documented feedforward_jitter_factor range (docs/01 section 8.4). */
export const FF_JITTER_FACTOR_MAX = 20;

export interface RuleProposal {
  readonly ruleId: string;
  readonly safety: boolean;
  readonly key: string;
  readonly kind: 'numeric' | 'discrete';
  readonly category: 'd' | 'ff' | 'pi' | 'cutoff-hz' | 'multiplier' | 'range' | null;
  readonly oldToken: string;
  readonly oldNumeric: number | null;
  readonly requestedNumeric: number | null;
  readonly requestedToken: string; // discrete new token
  readonly exemptFromCap: boolean;
  readonly axis: Axis3 | null;
  readonly otherBoundOld: number | null;
  readonly reasonCode: ReasonCode;
  readonly confidence: number;
  readonly riskLevel: RiskLevel;
  readonly evidence: readonly EvidenceRef[];
}

export interface RuleEvaluation {
  readonly proposals: readonly RuleProposal[];
  readonly diagnostics: readonly PlanDiagnostic[];
}

function diag(
  code: ReasonCode,
  severity: 'info' | 'warning',
  key: string | null,
  message: string,
): PlanDiagnostic {
  return { code, severity, key, message };
}

function cliRef(key: string): EvidenceRef {
  return { kind: 'cli-backup', ref: key };
}

/**
 * Feedforward conflict rule (docs/04 section 9.3, normative safety rule).
 * Active jitter (finite > 0) plus a present non-zero transition forces
 * `feedforward_transition = "0"` with FF_TRANSITION_RESET_FOR_JITTER, exempt
 * from the FF step cap. Jitter 0 means inactive: no reset. Either key
 * missing: MISSING_CLI_VALUE diagnostic, no reset, never a default.
 */
export function ffConflictRule(
  backup: RawCliBackup,
  adapter: FirmwareAdapter,
): RuleEvaluation {
  const proposals: RuleProposal[] = [];
  const diagnostics: PlanDiagnostic[] = [];
  const ff = adapter.readFeedforward(backup);
  if (ff.jitterFactor === null || ff.transition === null) {
    const missingKey =
      ff.jitterFactor === null ? FF_KEYS.jitterFactor : FF_KEYS.transition;
    diagnostics.push(
      diag(
        'MISSING_CLI_VALUE',
        'warning',
        missingKey,
        `${missingKey} is absent from the backup; no forced transition reset (defaults are never assumed)`,
      ),
    );
    return { proposals, diagnostics };
  }
  if (ff.jitterFactor.value > 0 && ff.transition.value !== 0) {
    proposals.push({
      ruleId: 'ff-conflict-transition-reset',
      safety: true,
      key: FF_KEYS.transition,
      kind: 'numeric',
      category: 'ff',
      oldToken: ff.transition.rawValue,
      oldNumeric: ff.transition.value,
      requestedNumeric: 0,
      requestedToken: '0',
      // The only safety reset exempt from the feedforward step cap.
      exemptFromCap: true,
      axis: null,
      otherBoundOld: null,
      reasonCode: 'FF_TRANSITION_RESET_FOR_JITTER',
      confidence: 1,
      riskLevel: 'low',
      evidence: [cliRef(FF_KEYS.jitterFactor), cliRef(FF_KEYS.transition)],
    });
  }
  return { proposals, diagnostics };
}

/**
 * Motor-poles advisory diagnostics derived from the hardware audit; present
 * in both modes so a poles mismatch is always visible before RPM advice.
 */
export function motorPolesDiagnostics(audit: HardwareAudit): PlanDiagnostic[] {
  const diagnostics: PlanDiagnostic[] = [];
  if (audit.motorPolesStatus === 'unexpected-for-profile') {
    diagnostics.push(
      diag(
        'MOTOR_POLES_REVIEW',
        'warning',
        'motor_poles',
        `motor_poles=${audit.motorPoles === null ? 'null' : audit.motorPoles.value} does not match the profile hint ${audit.expectedMotorPoles}; review before RPM-filter changes`,
      ),
    );
  } else if (audit.motorPolesStatus === 'missing') {
    diagnostics.push(
      diag(
        'MISSING_CLI_VALUE',
        'warning',
        'motor_poles',
        'motor_poles is absent from the backup; request a full dump before RPM-filter advice',
      ),
    );
  }
  return diagnostics;
}

function lookupSetting(backup: RawCliBackup, key: string): ParsedCliSetting | null {
  return findCliSetting(parseCliSettings(backup), key);
}

/**
 * RPM-filter configuration diagnostics for both modes. Warning-only, never
 * deltas. Public Betaflight CLI facts: RPM filters need bidirectional DShot
 * (`dshot_bidir = ON`) and a non-zero `rpm_filter_harmonics` (0-3); with
 * either side off, the RPM filter does nothing. Missing keys are never
 * guessed: the audit already reports them as MISSING_CLI_KEY.
 */
export function rpmFilterDiagnostics(backup: RawCliBackup): PlanDiagnostic[] {
  const diagnostics: PlanDiagnostic[] = [];
  const bidir = lookupSetting(backup, 'dshot_bidir');
  const harmonics = toNumericSetting(lookupSetting(backup, 'rpm_filter_harmonics'));
  const bidirOn = bidir !== null && !isCliOff(bidir);
  if (bidir !== null && bidirOn && harmonics !== null && harmonics.value === 0) {
    diagnostics.push(
      diag(
        'PROFILE_WEIGHT_DECISION',
        'warning',
        'rpm_filter_harmonics',
        'dshot_bidir is ON but rpm_filter_harmonics = 0: the RPM filter is disabled; review harmonics (0-3) before RPM-filter advice',
      ),
    );
  } else if (bidir !== null && !bidirOn && harmonics !== null && harmonics.value > 0) {
    diagnostics.push(
      diag(
        'PROFILE_WEIGHT_DECISION',
        'warning',
        'dshot_bidir',
        `rpm_filter_harmonics = ${harmonics.value} but dshot_bidir is OFF: RPM filters cannot run without bidirectional DShot; review dshot_bidir`,
      ),
    );
  }
  return diagnostics;
}

/**
 * Stick-First questionnaire rules (docs/01 section 6.2 step 4). Only safe,
 * explainable changes; when evidence is weak the rule emits a diagnostic.
 */
export function questionnaireRules(
  backup: RawCliBackup,
  questionnaire: FlightSymptomQuestionnaire,
): RuleEvaluation {
  const proposals: RuleProposal[] = [];
  const diagnostics: PlanDiagnostic[] = [];
  for (const answer of questionnaire.answers) {
    switch (answer.id) {
      case 'propwash': {
        // Propwash often relates to dyn idle / RPM filtering, but no
        // docs/04 section 9.2 clamp category exists for dyn_idle keys, so
        // no bounded delta is possible in v0.1: diagnostic only.
        const dynIdle = toNumericSetting(lookupSetting(backup, 'dyn_idle_min_rpm'));
        if (dynIdle === null) {
          diagnostics.push(
            diag(
              'MISSING_CLI_VALUE',
              'warning',
              'dyn_idle_min_rpm',
              'propwash reported but dyn_idle_min_rpm is absent; request a full dump',
            ),
          );
        } else {
          diagnostics.push(
            diag(
              'PROFILE_WEIGHT_DECISION',
              'info',
              'dyn_idle_min_rpm',
              `propwash reported; dyn_idle_min_rpm=${dynIdle.value} present; v0.1 defines no clamped safe delta for dyn idle, review dyn idle and RPM filters manually`,
            ),
          );
        }
        break;
      }
      case 'hot-motors': {
        // Never guess a dyn_idle increase: a wrong idle RPM can desync
        // motors. Diagnostic only.
        const dynIdle = toNumericSetting(lookupSetting(backup, 'dyn_idle_min_rpm'));
        if (dynIdle === null) {
          diagnostics.push(
            diag(
              'MISSING_CLI_VALUE',
              'warning',
              'dyn_idle_min_rpm',
              'hot motors reported but dyn_idle_min_rpm is absent; request a full dump',
            ),
          );
        } else {
          diagnostics.push(
            diag(
              'PROFILE_WEIGHT_DECISION',
              'info',
              'dyn_idle_min_rpm',
              `hot motors reported; dyn_idle_min_rpm=${dynIdle.value} present; v0.1 defines no safe clamped dyn idle delta, review motor health and idle manually`,
            ),
          );
        }
        break;
      }
      case 'throttle-nonlinearity':
        // Handled by thrustLinearRule (the only questionnaire-driven delta).
        break;
      case 'weak-punch': {
        // vbat_sag_compensation has no clamp category in docs/04 section
        // 9.2, so a bounded numeric enable is impossible in v0.1.
        const vbat = lookupSetting(backup, 'vbat_sag_compensation');
        if (vbat === null) {
          diagnostics.push(
            diag(
              'MISSING_CLI_VALUE',
              'warning',
              'vbat_sag_compensation',
              'weak punch-outs reported but vbat_sag_compensation is absent; request a full dump',
            ),
          );
        } else {
          diagnostics.push(
            diag(
              'PROFILE_WEIGHT_DECISION',
              'info',
              'vbat_sag_compensation',
              `weak punch-outs reported; vbat_sag_compensation="${vbat.rawValue}" present; v0.1 defines no clamp category for it, review manually`,
            ),
          );
        }
        break;
      }
      default:
        // No v0.1 rule for this symptom; nothing is claimed.
        break;
    }
  }
  return { proposals, diagnostics };
}

/**
 * Throttle-linearity rule. Betaflight `thrust_linear` is numeric (`0` = off),
 * not an ON/OFF toggle. v0.1 has no verified upper-limit clamp for it, so it
 * emits a diagnostic-only review note and never proposes a token.
 */
export function thrustLinearRule(
  backup: RawCliBackup,
  questionnaire: FlightSymptomQuestionnaire,
): RuleEvaluation {
  const proposals: RuleProposal[] = [];
  const diagnostics: PlanDiagnostic[] = [];
  const answer = questionnaire.answers.find(
    (answer) => answer.id === 'throttle-nonlinearity',
  );
  if (answer === undefined) return { proposals, diagnostics };
  const setting = lookupSetting(backup, 'thrust_linear');
  if (setting === null) {
    diagnostics.push(
      diag(
        'MISSING_CLI_VALUE',
        'warning',
        'thrust_linear',
        'throttle nonlinearity reported but thrust_linear is absent; request a full dump',
      ),
    );
    return { proposals, diagnostics };
  }
  const numeric = toNumericSetting(setting);
  if (numeric === null) {
    diagnostics.push(
      diag(
        'PROFILE_WEIGHT_DECISION',
        'warning',
        'thrust_linear',
        `thrust_linear raw token "${setting.rawValue}" is not numeric; Betaflight expects a number (0 = off); review manually, no delta proposed`,
      ),
    );
    return { proposals, diagnostics };
  }
  if (answer.severity === 'mild') {
    diagnostics.push(
      diag(
        'PROFILE_WEIGHT_DECISION',
        'info',
        'thrust_linear',
        'mild throttle nonlinearity; review only, no delta proposed',
      ),
    );
    return { proposals, diagnostics };
  }
  diagnostics.push(
    diag(
      'PROFILE_WEIGHT_DECISION',
      'warning',
      'thrust_linear',
      numeric.value === 0
        ? 'thrust_linear = 0 (numeric off); v0.1 has no verified upper-limit clamp for a numeric change, review manually, no delta proposed'
        : `thrust_linear = ${numeric.rawValue} is already numeric and non-zero; review manually, no delta proposed`,
    ),
  );
  return { proposals, diagnostics };
}

const GROUP_ORDER: readonly DspGroup[] = [
  'hover',
  'punch-outs',
  'split-s',
  'all',
  'slow-throttle-sweeps',
  'snap-rolls',
  'snap-flips',
  'yaw-spins',
  'land',
];

/** Deterministic report order for rule evaluation. */
export function orderedReports(reports: readonly DspReport[]): DspReport[] {
  return [...reports].sort(
    (a, b) =>
      GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) ||
      reports.indexOf(a) - reports.indexOf(b),
  );
}

function segmentKindForGroup(group: DspGroup): ManeuverKind | null {
  switch (group) {
    case 'hover':
      return 'hover';
    case 'punch-outs':
      return 'punch-outs';
    case 'split-s':
      return 'split-s';
    case 'all':
      return null;
    default:
      return null;
  }
}

function segmentEvidence(
  group: DspGroup,
  confirmedSegments: readonly FlightSegment[],
): EvidenceRef[] {
  const kind = segmentKindForGroup(group);
  const matching =
    kind === null
      ? confirmedSegments
      : confirmedSegments.filter((segment) => segment.kind === kind);
  return matching.map((segment) => ({ kind: 'segment' as const, ref: segment.id }));
}

export interface AggressiveRuleInput {
  readonly backup: RawCliBackup;
  readonly adapter: FirmwareAdapter;
  readonly profile: CraftProfile;
  readonly weights: ProfileWeights;
  readonly metrics: PilotMetrics | null;
  readonly dspReports: readonly DspReport[];
  readonly confirmedSegments: readonly FlightSegment[];
  readonly hardwareAudit: HardwareAudit;
}

/**
 * Aggressive rules (Full Loop only, mechanical health pass only). Each rule
 * is profile-weighted, cites its evidence, and is skipped with a diagnostic
 * when its input is missing. RPM-filter rules additionally require
 * motorPolesStatus === 'ok' (docs/04 section 8 policy).
 */
export function evaluateAggressiveRules(input: AggressiveRuleInput): RuleEvaluation {
  const proposals: RuleProposal[] = [];
  const diagnostics: PlanDiagnostic[] = [];
  const settings = parseCliSettings(input.backup);
  const reports = orderedReports(input.dspReports);
  const axesWithVibration: EvidenceRef[] = [];
  let vibrationSeen = false;

  // Rule A1: step-response overshoot -> reduce the axis's peak D by the
  // profile fraction (always within the D clamp: fraction <= 0.10 of old).
  for (const report of reports) {
    const stepResponse = report.stepResponse;
    if (stepResponse === null) continue;
    for (const axis of AXES) {
      const axisReport = stepResponse.axes[axis];
      if (axisReport === null || axisReport.overshootPct === null) continue;
      if (!Number.isFinite(axisReport.overshootPct)) continue;
      if (axisReport.overshootPct <= D_OVERSHOOT_PCT_THRESHOLD) continue;
      const keys = dTermKeyNames(input.adapter.family, axis);
      const peak = toNumericSetting(findCliSetting(settings, keys.peak));
      if (peak === null) {
        diagnostics.push(
          diag(
            'MISSING_CLI_VALUE',
            'warning',
            keys.peak,
            `overshoot ${axisReport.overshootPct}% on ${axis} but ${keys.peak} is absent; no D delta (defaults never assumed)`,
          ),
        );
        continue;
      }
      const fraction = input.weights.dOvershootReduction;
      if (fraction <= 0) {
        diagnostics.push(
          diag(
            'PROFILE_WEIGHT_DECISION',
            'info',
            keys.peak,
            `profile ${input.profile} disables D-reduction proposals in v0.1`,
          ),
        );
        continue;
      }
      proposals.push({
        ruleId: 'ag-d-overshoot-reduction',
        safety: false,
        key: keys.peak,
        kind: 'numeric',
        category: 'd',
        oldToken: peak.rawValue,
        oldNumeric: peak.value,
        requestedNumeric: peak.value * (1 - fraction),
        requestedToken: '',
        exemptFromCap: false,
        axis,
        otherBoundOld: null,
        reasonCode: 'PROFILE_WEIGHT_DECISION',
        confidence: Math.min(0.9, 0.5 + axisReport.overshootPct / 200),
        riskLevel: 'medium',
        evidence: [
          { kind: 'step-response', ref: `${report.group}:${axis}:overshootPct` },
          cliRef(keys.peak),
          ...segmentEvidence(report.group, input.confirmedSegments),
        ],
      });
    }
  }

  // Vibration evidence collection (unfiltered gyro preferred, else filtered).
  for (const report of reports) {
    const fft = report.fftUnfiltered ?? report.fftFiltered;
    if (fft === null) continue;
    for (const axis of AXES) {
      const spectrum = fft.axes[axis];
      if (spectrum === null || spectrum.bandRmsDps === null) continue;
      if (!Number.isFinite(spectrum.bandRmsDps)) continue;
      if (spectrum.bandRmsDps > VIBRATION_BAND_RMS_DPS_THRESHOLD) {
        vibrationSeen = true;
        axesWithVibration.push({ kind: 'fft', ref: `${report.group}:${axis}:bandRmsDps` });
      }
    }
  }

  // Rule A2: vibration band energy -> small RPM-filter LPF cutoff reduction.
  if (vibrationSeen) {
    if (!input.weights.rpmFilterAdjust) {
      diagnostics.push(
        diag(
          'PROFILE_WEIGHT_DECISION',
          'info',
          'rpm_filter_lpf_hz',
          `profile ${input.profile} disables RPM-filter adjustments in v0.1`,
        ),
      );
    } else if (input.hardwareAudit.motorPolesStatus !== 'ok') {
      diagnostics.push(
        diag(
          'RPM_FILTER_MOTOR_POLES',
          'warning',
          'rpm_filter_lpf_hz',
          `motor_poles status "${input.hardwareAudit.motorPolesStatus}" blocks RPM-filter rules`,
        ),
      );
    } else {
      const lpf = toNumericSetting(findCliSetting(settings, 'rpm_filter_lpf_hz'));
      if (lpf === null) {
        diagnostics.push(
          diag(
            'MISSING_CLI_VALUE',
            'warning',
            'rpm_filter_lpf_hz',
            'vibration evidence present but rpm_filter_lpf_hz is absent; no RPM delta',
          ),
        );
      } else if (lpf.value === 0) {
        diagnostics.push(
          diag(
            'PROFILE_WEIGHT_DECISION',
            'info',
            'rpm_filter_lpf_hz',
            'rpm_filter_lpf_hz is 0 (RPM LPF disabled); a vibration rule never enables filters in v0.1',
          ),
        );
      } else {
        proposals.push({
          ruleId: 'ag-rpm-lpf-reduction',
          safety: false,
          key: 'rpm_filter_lpf_hz',
          kind: 'numeric',
          category: 'cutoff-hz',
          oldToken: lpf.rawValue,
          oldNumeric: lpf.value,
          requestedNumeric: lpf.value * 0.9,
          requestedToken: '',
          exemptFromCap: false,
          axis: null,
          otherBoundOld: null,
          reasonCode: 'PROFILE_WEIGHT_DECISION',
          confidence: 0.55,
          riskLevel: 'medium',
          evidence: [...axesWithVibration, cliRef('rpm_filter_lpf_hz')],
        });
      }
    }
  }

  // Rule A3: pilot tremor -> modest feedforward jitter factor increase.
  const tremor = input.metrics === null ? null : input.metrics.tremor;
  if (
    tremor !== null &&
    tremor.valuePct !== null &&
    Number.isFinite(tremor.valuePct) &&
    tremor.valuePct > TREMOR_PCT_THRESHOLD &&
    tremor.quality.status === 'ok'
  ) {
    if (!input.weights.ffJitterAdvice) {
      diagnostics.push(
        diag(
          'PROFILE_WEIGHT_DECISION',
          'info',
          FF_KEYS.jitterFactor,
          `profile ${input.profile} disables feedforward jitter advice in v0.1`,
        ),
      );
    } else {
      const ff: FeedforwardSettings = input.adapter.readFeedforward(input.backup);
      const jitter = ff.jitterFactor;
      if (jitter === null) {
        diagnostics.push(
          diag(
            'MISSING_CLI_VALUE',
            'warning',
            FF_KEYS.jitterFactor,
            'tremor evidence present but feedforward_jitter_factor is absent; no jitter delta',
          ),
        );
      } else {
        const cap = Math.min(3, Math.max(1, 0.1 * Math.abs(jitter.value)));
        let requested = jitter.value + Math.min(2, cap);
        if (requested > FF_JITTER_FACTOR_MAX) requested = FF_JITTER_FACTOR_MAX;
        if (requested === jitter.value) {
          diagnostics.push(
            diag(
              'PROFILE_WEIGHT_DECISION',
              'info',
              FF_KEYS.jitterFactor,
              'feedforward_jitter_factor is already at the documented maximum 20; no jitter delta',
            ),
          );
        } else {
          proposals.push({
            ruleId: 'ag-ff-jitter-advice',
            safety: false,
            key: FF_KEYS.jitterFactor,
            kind: 'numeric',
            category: 'ff',
            oldToken: jitter.rawValue,
            oldNumeric: jitter.value,
            requestedNumeric: requested,
            requestedToken: '',
            exemptFromCap: false,
            axis: null,
            otherBoundOld: null,
            reasonCode: 'PROFILE_WEIGHT_DECISION',
            confidence: 0.5,
            riskLevel: 'low',
            evidence: [
              { kind: 'metric', ref: 'tremor.valuePct' },
              cliRef(FF_KEYS.jitterFactor),
            ],
          });
        }
      }
    }
  }

  return { proposals, diagnostics };
}

/**
 * Conflict resolution (docs/04 section 9.1 step 6): explicit safety rules
 * dominate; among competing proposals for one key the highest confidence
 * wins; an exact tie keeps the old value and records CONFLICT_NO_CHANGE.
 * One final proposal per CLI key.
 */
export function resolveProposals(
  proposals: readonly RuleProposal[],
): { readonly resolved: readonly RuleProposal[]; readonly diagnostics: readonly PlanDiagnostic[] } {
  const byKey = new Map<string, RuleProposal[]>();
  for (const proposal of proposals) {
    const existing = byKey.get(proposal.key);
    if (existing === undefined) byKey.set(proposal.key, [proposal]);
    else existing.push(proposal);
  }
  const resolved: RuleProposal[] = [];
  const diagnostics: PlanDiagnostic[] = [];
  for (const [key, candidates] of byKey) {
    const safety = candidates.find((candidate) => candidate.safety);
    if (safety !== undefined) {
      resolved.push(safety);
      continue;
    }
    let best: RuleProposal | null = null;
    let tie = false;
    for (const candidate of candidates) {
      if (best === null || candidate.confidence > best.confidence) {
        best = candidate;
        tie = false;
      } else if (candidate.confidence === best.confidence) {
        tie = true;
      }
    }
    if (best === null) continue;
    if (tie) {
      diagnostics.push(
        diag(
          'CONFLICT_NO_CHANGE',
          'warning',
          key,
          `competing equal-weight proposals for ${key} keep the old value`,
        ),
      );
      continue;
    }
    resolved.push(best);
  }
  return { resolved, diagnostics };
}
