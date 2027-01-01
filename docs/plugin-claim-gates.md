# Plugin Claim Gates: predicate vs. shouldRender

Two manifest fields on `PluginClaim` filter contributions. Differ in intent.

## predicate

- Type: string naming sync exported function `(props) => boolean`.
- Runs at registry filter level (e.g. `forSession`).
- Failing claim removed from slot's claim list entirely.
- Use for structural targeting: claim does not apply to this session/folder/cwd.
- Example: claim targeting only sessions where a predicate over `session` returns `true`.

## shouldRender

- Type: string naming sync exported function `(props) => boolean`.
- Runs at wrapper-gate level (e.g. `forSessionRendered`).
- Failing claim NOT mounted. Counts as absent for `useSlotHasClaimsForSession`.
- Use when claim's Component conditionally returns `null` based on dynamic state.
- MUST be sync. Plugins requiring async state maintain sync-readable cache, default `false` (closed) until populated.
- Example: `shouldRender` returns `false` when a required pi-extension uninstalled. Cache primed from `/api/health.plugins[].requirements`.

## When to pick which

| Symptom | Gate |
|---|---|
| Claim irrelevant for this target by structure | `predicate` |
| Component would render `null` for this target | `shouldRender` |
| Both | declare both |

## Why both exist

`useSlotHasClaimsForSession` answers "would the wrapper subcard show anything?". Without `shouldRender`, claim-exists != claim-renders. Wrapper subcard renders empty translucent panel.

`shouldRender` lets host hide subcard cleanly without speculatively rendering claim's Component.

## Slot-claims invalidation store

Re-render nudge for gate wrappers whose signal resolves after first render. See change: add-blackhole-session-pipeline.

- Store: `packages/dashboard-plugin-runtime/src/slot-claims-invalidation.ts`.
- Exports `bumpSlotClaimsVersion()`, `getSlotClaimsVersion()`, `subscribeSlotClaimsVersion()`, `useSlotClaimsVersion()`, `__resetSlotClaimsVersionForTests()`.
- Version counter starts `0`. Snapshots primitives — `useSyncExternalStore` contract.
- No bump → store inert. Version unchanged, no subscriber fires.

### Problem it solves

- Plugin's late-arriving global gate signal resolves after session cards rendered.
- Idle/ended sessions never broadcast `session_updated` again — the `fix-empty-flows-subcard` scar.
- Mounted gate wrappers on those sessions never re-render. Resolved signal stays invisible without a nudge.

### Mechanism

- Plugin calls `bumpSlotClaimsVersion()` after signal resolves.
- Every mounted gate wrapper re-renders. `shouldRender` re-invoked synchronously.
- Global signal channel only. No per-session payload rides a bump.
- Meaningful only while host and plugin client entries resolve ONE `dashboard-plugin-runtime` module instance. Holds under hoisted workspace + Vite resolution today.

### Who subscribes

- `useSlotHasClaimsForSession` subscribes via `useSyncExternalStore` in `slot-consumers.tsx`.
- Hook invoked BEFORE registry-null early return — rules of hooks. Late bump re-renders wrapper with or without registry.
- Session-scoped consumers subscribe too. Wrapper calls `useSlotClaimsVersion()`, then renders via `forSessionRendered`: `SessionCardBadgeSlot`, `SessionCardActionBarSlot`, `SessionCardMemorySlot`, `SessionCardFlowsSlot`, `WorkspaceActionBarSlot`, `ContentHeaderStickySlot`, `ContentInlineFooterSlot`.
- `ContentViewSlot` subscribes for one-active predicate re-evaluation. Plugin navigation flips predicate in module state; bump re-evaluates without session broadcast.

## Boot-gate pattern (blackhole reference)

`shouldRender` gate over a plugin's boot check. Async resolve, fail closed, bump on success. See change: add-blackhole-session-pipeline.

### Client — `packages/blackhole-plugin/src/client/installed-gate.ts`

- `shouldRenderMemorySubcard()` reads module-level boolean synchronously. Returns `installed === true`.
- Default `null` → fails closed until resolved.
- `resolveInstalled({fetchImpl})` fetches `GET /api/plugins/blackhole/status`.
- Transient failure retries: capped backoff (`backoffMs`, default 1s/2s/4s), then `slowIntervalMs` ~60s until first success.
- Never gives up. No re-poll after success.
- Success finalizes value, calls `bumpSlotClaimsVersion()` once, stops polling.
- One polling chain at a time. Second kick (e.g. HMR) replaces first.
- Module-scope kick in `packages/blackhole-plugin/src/client/index.tsx`. Guarded by `isTestEnvironment()` — `import.meta.vitest` / typeof-guarded `process.env.VITEST`. No network request under vitest.
- `fetchImpl` injectable. Tests inject; production uses global fetch.

### Server — `packages/blackhole-plugin/src/server/index.ts`

- `GET /api/plugins/blackhole/status` answers `{ installed }`.
- Default source: `ServerPluginContext.isPiExtensionInstalled` capability.
- Capability optional, new: `packages/dashboard-plugin-runtime/src/server/server-context.ts`.
- Wired in `packages/server/src/server.ts` via `createIsPiExtensionInstalled` (`packages/dashboard-plugin-runtime/src/server/installed-probe.ts`).
- Probe unions global + local `listInstalled`. Matches by `installedMatchesName`. Success-only cache, ~30s TTL. Scan failure rejects — never resolves `false`.
- Capability absent → config-file existence fallback only.
- Capability rejection → 503. Never `{installed: false}` — client would finalize rejection into resolved `false`, holding gate open forever.

## Badge gate rule (`session-card-badge`)

Every first-party `session-card-badge` registry claim MUST declare `predicate` or `shouldRender`. Contract test: `packages/client/src/__tests__/badge-claims-gated.test.ts`. See change: fix-empty-status-subcard.

- STATUS subcard hides when no badge claim passes its gate.
- Intent-store contributions NOT counted by STATUS gate. Intents never keep subcard alive.
- Browser relay badge moved to `app-bar-status`: ungated claim, returns `null` at zero tabs. `hasRelayTabsForBadge` removed. See change: add-app-bar-status-slot.
- `setRelayStatus` calls `bumpSlotClaimsVersion()` only when tab-count presence flips. Count changes within presence do not bump.
- Machine-wide state barred from `session-card-badge`. Every in-repo claim reviewed in `SESSION_CARD_BADGE_REVIEW` (`packages/client/src/test-support/session-card-badge-review.ts`); test `session-card-badge-review.test.ts` fails on an unreviewed claim or stale row. See change: add-app-bar-status-slot.

## app-bar-status slot (no gate)

- Machine-wide plugin status chips in sidebar app bar. Claim renders `AppBarChip` or `null`.
- Slot id `app-bar-status`. Multiplicity `many`, tier `react-only`. Props `{ pluginContext }`. No session prop. Predicate input `never`.
- `predicate` / `shouldRender` REJECTED on `app-bar-status` claim by `manifest-validator.ts` (error names plugin + slot). Gating = component-level only.
- Consumer `AppBarStatusSlot()` (`slot-consumers.tsx`). Plain fragment; no DOM at zero chips. Mounted once in `App.tsx`.
- First claimants: browser `BrowserRelayBadge`, OBS `ObsAppBarChip`.

## shell-headless slot (no gate)

- Always-mounted zero-UI host for plugin-wide hooks (e.g. message subscriptions). Claim renders `null`.
- Slot id `shell-headless`. Multiplicity `many`, tier `react-only`. Props empty. Predicate input `never`.
- `predicate` / `shouldRender` REJECTED on `shell-headless` claim by `manifest-validator.ts` (error names plugin + slot). Gating = component-level only.
- Mounted once in `packages/client/src/App.tsx`, every layout branch. Independent of selection / session count.
- Consumer `ShellHeadlessSlot()` in `packages/dashboard-plugin-runtime/src/slot-consumers.tsx`. No wrapper element.
- First claimant: browser plugin `BrowserRelayFeed` (sole caller of `useRelayStatusFeed()`).

## See

- `packages/shared/src/dashboard-plugin/manifest-types.ts` (`PluginClaim` interface)
- `packages/dashboard-plugin-runtime/src/slot-registry.ts` (`ClaimEntry`, `forSessionRendered`)
- `packages/dashboard-plugin-runtime/src/slot-consumers.tsx` (`useSlotHasClaimsForSession`)
- `packages/dashboard-plugin-runtime/src/slot-claims-invalidation.ts` (slot-claims invalidation store)
- `packages/blackhole-plugin/src/client/installed-gate.ts` (reference boot gate)
- `packages/dashboard-plugin-runtime/src/server/installed-probe.ts` (`createIsPiExtensionInstalled`)
- `openspec/changes/auto-hide-empty-session-subcards` (architecture rationale)
- `openspec/changes/archive/2026-09-07-add-blackhole-session-pipeline` (architecture rationale)
