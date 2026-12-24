# Architecture Decision Records

| ADR | Title | Status | Date |
| --- | --- | --- | --- |
| [001](001-blackbox-parser.md) | Streaming Blackbox parser behind `IBlackboxParser` | Accepted | 2026-12-22 |
| [002](002-dual-mode-and-same-session-gate.md) | Dual-mode operation and same-session backup gate | Accepted | 2026-12-22 |
| [003](003-streams-and-metrics.md) | Separate streams, continuous-time metrics, camera transform | Accepted; camera signs `[VERIFY] V-7` | 2026-12-22 |
| [004](004-tuner-rules-and-safety.md) | Versioned tuner rules, safety gates, hard step clamps | Accepted | 2026-12-22 |
| [005](005-frontend-stack.md) | Frontend stack: Vite, Vue 3, Pinia, strict TypeScript | Accepted | 2026-12-22 |
| [006](006-synthetic-text-log-format.md) | Text-based Blackbox-like log format for v0.1 fixtures | Accepted; layout provisional `[VERIFY] V-3` | 2026-12-22 |
| [007](007-binary-blackbox-parser.md) | Real binary Blackbox decoder (`.bbl` / `.bfl`) | Accepted | 2026-12-22 |

Status values: `Proposed`, `Accepted`, `Superseded`, `Rejected`. Open research items remain in the `[VERIFY]` register in `docs/01-PRD.md`.
