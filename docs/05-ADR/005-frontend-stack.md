# ADR-005: Frontend stack — Vite, Vue 3, Pinia, strict TypeScript

- **Status:** Accepted
- **Date:** 2026-12-22
- **Deciders:** PilotTune maintainers
- **Related:** `docs/02-ARCHITECTURE.md` §1, §9–10; `docs/06-FIXTURES-AND-TESTING.md`

## Context

PilotTune v0.1 is a 100% client-side PWA:

- It must work offline and on static hosting without a mandatory backend.
- It must process 50–100 MB logs via a Web Worker without blocking the UI.
- It must run on static hosts without COOP/COEP because v0.1 does not use `SharedArrayBuffer`.
- It needs a reactive timeline, manual segment editing, charts, tables, copy-to-clipboard, and JSON import/export.
- Core packages must be testable in Node without a browser.
- Optional LLM is v0.3 and must never be required by the core.

## Decision

### 1. Application stack

- **Vue 3** single-file components with `<script setup lang="ts">`.
- **Pinia** for in-memory application state.
- **Vite** for dev server and production bundling, targeting modern ES2022 browsers.
- **TypeScript 6.0.x**, `strict: true`, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, and `isolatedModules`.
- TypeScript 7 is not adopted in PR-0 because the current `typescript-eslint` peer range stops below 6.1; revisit once the lint/type-check toolchain supports it.
- No application framework beyond Vue/Pinia. No state persist plugin in v0.1; persistence is explicit JSON export/import.

### 2. Monorepo layout

- pnpm workspaces with `apps/web` and `packages/*`.
- Packages are private workspace packages at version `0.0.0`.
- `apps/web` is the only composition root and the only package that touches browser APIs beyond Worker/Gamepad/WebHID adapters in their owning packages.
- Packages emit ESM + `.d.ts` from TypeScript; tests run with Vitest from the workspace root tooling.

### 3. Local-first, static-hosting-friendly PWA

- No backend, no accounts, no remote database.
- No runtime network requests, remote fonts, CDNs, analytics, or third-party scripts.
- Offline shell and manifest are delivered in PR-5 for static hosting.
- No `SharedArrayBuffer` in v0.1; no COOP/COEP requirement.
- The parser Worker is bundled by Vite from `@pilottune/bb-parser`; chunks use `Transferable` `ArrayBuffer`s.

### 4. Browser API boundaries

- Gamepad API / WebHID capture belongs to `packages/stick-capture` adapters; metric math remains pure and testable.
- Clipboard writes only on explicit user gesture.
- WebSerial is absent from v0.1; `packages/fc-client` is a stub for v0.2.
- Any optional LLM adapter in v0.3 is a separately loaded plugin boundary; no core module may import it.

### 5. Testing and quality tooling

- **Vitest** for unit and synthetic/golden tests in packages and app store logic.
- **vue-tsc** for Vue SFC type checking; `tsc` for Node-side config files.
- **ESLint 10 flat config** with `@eslint/js`, `typescript-eslint`, `eslint-plugin-vue` essential rules, and explicit `no-explicit-any: error`.
- CI runs lint, copyleft header check, typecheck, test, and build on Node 24 with pnpm 12.30.1 and a frozen lockfile.
- Browser verification for UI flows is part of PR-5 and future UI changes; core math should already be covered by package tests.

## Consequences

### Positive

- Small, familiar SPA toolchain with fast dev/build and no backend infrastructure.
- Pinia keeps state transitions inspectable; strict TS catches contract drift.
- Package-first architecture makes parsing, DSP, stick metrics, and rules independently testable.
- Offline and privacy requirements are achievable on static hosting without server headers.

### Negative / costs

- SPA has no SSR/SEO benefit; not needed for a local-first tuning tool.
- No server-side computation: heavy DSP must stay in Workers/typed arrays.
- No IndexedDB in v0.1 means users must export JSON manually to keep sessions.
- Version pins must be revisited when TypeScript, ESLint, Vite, or Vue tooling advances.

## Alternatives considered

| Alternative | Why rejected |
| --- | --- |
| Next.js / Nuxt with server routes | Conflicts with zero mandatory backend and complicates static offline use |
| React or Svelte | Viable, but Vue 3 + Pinia is the accepted stack for this project |
| Electron / Tauri desktop wrapper | Unnecessary for v0.1; browser PWA is the target |
| `SharedArrayBuffer` worker pipeline | Requires COOP/COEP; explicitly deferred |
| IndexedDB fleet database in v0.1 | Deferred to v0.2; JSON export/import is the v0.1 boundary |
| Remote fonts/CDN charts | Violates offline/no-network requirement |

## Verification

- PR-0: `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm lint`, and `pnpm check:gpl` pass; Vite production build completes.
- PR-5: browser journey tests (import, labels, report, copy, export/import), offline shell check, no external runtime requests, responsive and keyboard checks.
- Package tests run in Node without a browser; browser-only APIs stay behind adapters.

## Revisit triggers

- A genuine need for background sync or multi-session storage -> v0.2 IndexedDB ADR.
- Vite/Vue/TS/ESLint major upgrades -> verify compatibility and update the stack ADR/tooling in a dedicated slice.
- v0.3 optional LLM plugin -> separate ADR covering data egress consent, BYOK storage, and opt-in boundaries.
