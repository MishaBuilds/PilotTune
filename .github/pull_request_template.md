## Summary

<!-- What changes, and why. Link the issue or PR slice if one exists. -->

## Checklist

- [ ] Apache-2.0 clean-room: no GPL-3.0, GNU Affero, or GNU Lesser code from `betaflight/betaflight` or `betaflight/betaflight-app`, and no proprietary code or formulas from `WTRateFinder`.
- [ ] `pnpm lint` passes
- [ ] `pnpm check:gpl` passes
- [ ] `pnpm typecheck` passes
- [ ] `pnpm test` passes
- [ ] `pnpm build` passes
- [ ] New fixtures are synthetic, seeded, and documented (no real pilot logs, GPS, craft IDs, keys, or personal data committed).
- [ ] New or resolved `[VERIFY]` items are recorded in `docs/01-PRD.md` and the relevant doc.
- [ ] Tests cover every new branch, parser mapping, gate, clamp, or metric.
