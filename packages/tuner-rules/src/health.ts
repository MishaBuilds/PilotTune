/**
 * Mechanical health helpers (docs/03-DATA-CONTRACTS.md section 9,
 * docs/04-ALGORITHMS-AND-TESTPACK.md section 8).
 *
 * Stick-First reports contain only backup-derived checks, always have
 * status 'insufficient-data', and never allow aggressive tuning. Full Loop
 * reports arrive as inputs from the DSP layer; the plan builder only
 * recomputes the `aggressiveTuningAllowed` invariant defensively.
 */
import type {
  HardwareAudit,
  HealthCheckCode,
  HealthStatus,
  MechanicalCheck,
  MechanicalHealthReport,
} from './types.js';

/** Backup-derived MOTOR_POLES check status for a stick-first health report. */
function polesCheckStatus(audit: HardwareAudit): HealthStatus {
  switch (audit.motorPolesStatus) {
    case 'ok':
      return 'pass';
    case 'unexpected-for-profile':
    case 'unknown-profile':
      return 'caution';
    case 'missing':
      return 'insufficient-data';
  }
}

/**
 * Stick-First MechanicalHealthReport: scope 'stick-first', overall status
 * always 'insufficient-data' (no flight-dynamics evidence exists),
 * `aggressiveTuningAllowed` always false.
 */
export function stickFirstHealthReport(audit: HardwareAudit): MechanicalHealthReport {
  const code: HealthCheckCode = 'MOTOR_POLES';
  const status = polesCheckStatus(audit);
  const measured = audit.motorPoles === null ? null : audit.motorPoles.value;
  const threshold =
    audit.expectedMotorPoles === null ? null : `expected ${audit.expectedMotorPoles}`;
  const message =
    audit.motorPolesStatus === 'ok'
      ? 'motor_poles matches the profile hint'
      : `motor_poles status: ${audit.motorPolesStatus}`;
  const checks: MechanicalCheck[] = [{ code, status, measured, threshold, message }];
  return {
    scope: 'stick-first',
    status: 'insufficient-data',
    checks,
    aggressiveTuningAllowed: false,
  };
}

/**
 * Enforce the contract invariant `aggressiveTuningAllowed === (scope ===
 * 'full-loop' && status === 'pass')` no matter what the input claimed. A
 * null full-loop input means no health evidence, which is insufficient-data
 * and therefore blocks aggressive rules.
 */
export function normalizeMechanicalHealth(
  report: MechanicalHealthReport | null,
  mode: 'full-loop' | 'stick-first',
  hardwareAudit: HardwareAudit,
): MechanicalHealthReport {
  // Stick-First sessions always carry a backup-derived stick-first report:
  // no flight-dynamics evidence exists, so aggressive tuning is impossible
  // and a full-loop input report is never trusted for this mode.
  if (mode === 'stick-first') return stickFirstHealthReport(hardwareAudit);
  if (report === null) {
    return { scope: 'full-loop', status: 'insufficient-data', checks: [], aggressiveTuningAllowed: false };
  }
  const aggressive = report.scope === 'full-loop' && report.status === 'pass';
  if (report.aggressiveTuningAllowed === aggressive) return report;
  return { ...report, aggressiveTuningAllowed: aggressive };
}
