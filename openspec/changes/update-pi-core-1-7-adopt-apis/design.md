## Context

The repo pins pi `1.6.0` (`pnpm-workspace.yaml:63-65`, `packages/server/package.json:19-20,81`, `docker/Dockerfile:116`). pi 1.6.1 (2026-11-25) and 1.7.0 (2026-11-27) are verified against the packed tarballs (`npm pack @earendil-works/{pi-coding-agent,pi-ai,pi-agent-core,pi-tui}@1.7.0` vs `@1.6.0`), not the globally installed pi.

Two pi settings changes reach a dashboard surface:

- `showCacheMissNotices` → `notices.{cacheMisses,cacheWarming,compactionCosts,reasoningDrops}` (1.6.1). pi's `SettingsManager.migrateSettings` (`dist/core/settings-manager.js:281-304`) copies a boolean legacy value into the four keys, letting keys already set in `notices` win, then deletes `showCacheMissNotices` unconditionally (a non-boolean legacy value is dropped without effect). Migration runs on every load. The file is rewritten on pi's next save of any key (`persistScopedSettings`, `settings-manager.js:462-485`, migrates the current file before merging). A stored legacy key therefore survives until pi saves.
- `enableInstallTelemetry` removed (1.7.0), with `getEnableInstallTelemetry`/`setEnableInstallTelemetry` (`dist/core/settings-manager.d.ts`). In 1.6.0 it also gated provider attribution headers (`dist/core/client-identity.js`); in 1.7.0 they are always sent. The dashboard records and announces this. It does not add an opt-out.

The dashboard's schema (`packages/shared/src/pi-settings-schema.ts:112,227`) still offers both old keys. Its form reads a leaf with `getSettingValue` (`packages/client/src/components/settings/pi-settings-form.ts:37-42`), builds a leaf diff with `buildFormPatch` (`pi-settings-form.ts:110-126`), and the server merges it with `applyLeafPatch` (`packages/server/src/pi-agent-settings.ts:152-166`) inside `applyPiSettingsPatch` (`pi-agent-settings.ts:192-211`). Raw mode checks only the frozen `RAW_LEGACY_TYPED` keys and `RAW_LEGACY_BLOCKS = ["compaction","branchSummary"]` (`pi-agent-settings.ts:279-299`).

## Goals / Non-Goals

**Goals:** pins and floor at 1.7.0 on every governed surface; the settings editor offers exactly pi 1.7.0's notice keys and no telemetry key; a file still holding `showCacheMissNotices` displays and edits the values pi actually uses.

**Non-Goals:** the Windows `git.exe`-on-PATH shell step (own change); `blockedKind` (owned by `add-supervised-tool-approval`); provider 4xx surfacing, `fullOutputError` rendering, `models.json` diagnostics (candidate follow-ups); migrating legacy keys on raw writes or on typed writes that do not touch `notices` (pi does that on its own next save).

## Decisions

### D1 — Pins move atomically, fixtures first
Same mechanics as `update-pi-core-1-6-adopt-apis` D1: the pin-encoding fixtures (`verify-release-deps-pi-coherence.test.mjs`, `pi-version-skew.test.ts`, `pi-version-update-handling.test.ts` X3, `bundled-node-meets-pi-floor.test.ts`) move to `1.7.0` first and go red (`e2e-browser-workflow-contract.test.ts` E3 has no literal: it compares the workflow pins to the Dockerfile pin and stays green when both move); then every surface moves in one commit; `pnpm install` regenerates the lockfile, and the importers are pinned to exactly `1.7.0` (verified with `pnpm install --frozen-lockfile`). The added third-party versions (`@google/genai@3.6.1`, `@aws-sdk/credential-provider-node@3.972.82` and their transitive additions) are listed with publish dates in the PR description. pnpm 11.15.1's default release-age guard applies (the repo sets no explicit `minimumReleaseAge`, only `minimumReleaseAgeExclude`, `pnpm-workspace.yaml:122-131`): a third-party version blocked by it is waited out or excluded by name with a one-line reason, never by a blanket pattern.

### D2 — Mirror pi's notices migration: on read, and on a write that touches `notices`
Add to `packages/shared/src/pi-settings-schema.ts` (next to `splitPiSettingKey`):

```ts
/** Mirror of pi ≥1.6.1 migrateSettings for showCacheMissNotices (pi dist/core/settings-manager.js:292-304). New object; input untouched. */
export function migrateLegacyNotices(settings: Record<string, unknown>): Record<string, unknown>
```

It behaves exactly like pi. A boolean legacy value fills only unset `notices` leaves. The legacy key is always deleted, so a non-boolean value is dropped without effect.

- **Read path:** `toForm` (`pi-settings-form.ts:61`) reads through the helper. The `notices.*` rows show the value pi derives from the global file. A legacy-derived leaf counts as set for the Changed marker and the changed-only filter, so the delta MODIFIES "Form rows for every typed key" and "Filtering the settings page".
- **Write path:** `applyPiSettingsPatch` (`pi-agent-settings.ts:192-211`) applies the helper to the locked current file **only when the patch has a `notices` key**, then `applyLeafPatch` (`pi-agent-settings.ts:152-166`). This is the same "migrate the current file, then merge" order pi uses when it saves (`persistScopedSettings`, `settings-manager.js:462-485`). It makes reset well defined: a `null` leaf on a legacy-derived row now deletes a leaf that really exists, so the row returns to pi's default. Without materialising, the reset would write nothing and the row would reappear as `true` on reload. A patch that does not touch `notices` leaves the legacy key alone; pi migrates it on its own next save.
- **Blocks:** `notices` joins `PI_SETTINGS_BLOCKS`, so a `null` whole block is rejected like the other blocks (`checkPatchBlock`, `pi-agent-settings.ts:113-114`). It does NOT join `RAW_LEGACY_BLOCKS`: raw mode stays frozen and never migrates.
- **Removed keys:** `showCacheMissNotices` and `enableInstallTelemetry` leave `PI_SETTINGS_SCHEMA`. `validatePiSettingsPatch` rejects them as non-form keys with `400` (`checkLeaf`, `pi-agent-settings.ts:106-112`).
- **Scope:** "effective" means the global file only. A project `.pi/settings.json` that pi deep-merges on top is outside this editor, as it already is for every key.

Alternatives rejected:
- (a) Plain read with no mirror. The form shows `off` while pi shows the notices.
- (b) Mirror on read only. Resetting a legacy-derived row writes nothing, and the Changed state cannot be cleared (cycle-2 review).
- (c) Keep `showCacheMissNotices` as a "write all four" alias. That is a fifth control duplicating four, and pi 1.7 documents no such key.

Cost of the chosen option: the first `notices` write deletes `showCacheMissNotices`. A below-floor pi 1.6.0 reads only that key, so it falls back to its default. Recorded as a residual risk.

### D3 — Parity test follows the installed pi
`packages/server/src/__tests__/pi-settings-schema-parity.test.ts` lists documented scalar keys; its two literal lists swap `showCacheMissNotices` for the four `notices.*` keys and drop `enableInstallTelemetry`. It reads the installed pi's `docs/settings.md`, so it runs after the pin moves (D1 order).

### D4 — No version gate
The floor is 1.7.0 and the runtime floor is advisory; no code branches on the pi version. A user-launched pi 1.6.0 session simply ignores `notices.*` (recorded residual risk).

## Risks / Trade-offs

- [pi saves between the form read and the dashboard write] → both writers take pi's `proper-lockfile` lock (`withPiSettingsLock`). pi's save changes the file token, so the dashboard write fails with `409` under the existing optimistic concurrency. After reload the form shows pi's migrated values.
- [Mirror drifts from pi] → the helper's JSDoc names pi's source (`dist/core/settings-manager.js` `migrateSettings`). The `pi-settings-schema.ts` row in `packages/shared/src/AGENTS.md` lists it as a pi replica to re-diff on every bump.
- [`@google/genai` major inside pi-ai] → no repository import goes through pi-ai's copy; `video-production` keeps its own `^1.52.0`. Covered by the existing pi-ai-backed server tests running on the new tree.
- [Below-floor sessions] → advisory signal only (D4). A pi 1.6.0 session ignores `notices.*`, and after the first dashboard `notices` write it also loses the legacy value (D2 cost).
- [`windows-git-bash-runtime` "Active git/bash source is observable via API and UI" fixes pi's lookup order without the 1.6.1 `git.exe`-on-PATH step] → already stale for users on pi ≥ 1.6.1; the raised floor makes it stale for all. Closed by the follow-up change `sync-pi-shell-git-on-path`, which amends that requirement together with the `resolvePiShell` replica. Recorded, not fixed here.

## Migration Plan

Land in one PR. Rollback: revert; pins return to 1.6.0 and the schema regains the two keys. `notices.*` leaves written meanwhile stay in `settings.json`; pi ≥1.6.1 honours them, pi 1.6.0 ignores them. A `showCacheMissNotices` deleted by a `notices` write is not restored. pi ≥ 1.6.1 keeps honouring the written leaves, and the restored legacy toggle has no effect on them there. A release already published to npm with `>=1.7.0` peers cannot be reverted; rolling back means publishing a new release.
