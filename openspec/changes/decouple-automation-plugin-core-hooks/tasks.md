# Tasks: Decouple Automation-Plugin Core Hooks

## 1. Event Seam Generalization
- [x] 1.1 Replace the hardcoded `"automation"` / `"automation.action."` branch in `packages/server/src/plugin-event-seam.ts` and `packages/server/src/server.ts` with a generic manifest/service-prefix capability.
- [x] 1.2 Declare the service prefix in `packages/automation-plugin/package.json`.

## 2. Session Visibility & Slot Generalization
- [x] 2.1 Generalize background-run visibility in `packages/shared/src/session-meta.ts`, `packages/shared/src/types.ts`, and `packages/client/src/lib/session/session-grouping.ts` (preserving compatibility with existing persisted `.meta.json` sessions).
- [x] 2.2 Replace `"automation-action-editor"` in `packages/shared/src/dashboard-plugin/slot-{types,props}.ts` with plugin-scoped custom slots and update `automation-plugin` + action-provider slot claims.

## 3. Gate & Verification
- [x] 3.1 Remove all 8 automation `fix` rows from `scripts/plugin-boundary-allowlist.json`.
- [x] 3.2 Run `automation-plugin`, `plugin-event-seam`, and `session-grouping` tests, `pnpm run lint`, and `node scripts/check-plugin-boundary.mjs`.
