# Proposal: Decouple KB-Plugin UI, Git & Trust Hooks from Core

## Why

**7 plugin-boundary `fix` rows across 7 core files** hardcode `kb`, `kb_search `, and `kb-source-trust.json`:
- Card sections (3 rows): `packages/shared/src/card-sections.ts` (`"kb"`), `packages/client/src/lib/session/card-section-meta.ts` (`"kb"`), `packages/client/src/components/session/SessionCard.tsx` (`"kb"`)
- Tool summary (1 row): `packages/client/src/lib/chat/tool-summary.ts` (`"kb_search "`)
- Git worktree config files (2 rows): `packages/server/src/routes/git-routes.ts` (`"kb"`), `packages/client/src/lib/git/git-api.ts` (`"kb"`)
- Source-trust inspection (1 row): `packages/server/src/routes/access-routes.ts` (`"kb-source-trust.json"`)

Each represents a small, concrete plugin extension point that core currently special-cases for `kb-plugin`.

## What Changes

- Register `kb`'s session-card section dynamically through the existing `card-sections` plugin section registry instead of hardcoding `"kb"` in `card-sections.ts`, `card-section-meta.ts`, and `SessionCard.tsx`.
- Move `kb_search` tool-call summary formatting out of core `packages/client/src/lib/chat/tool-summary.ts` into `kb-plugin` (via a plugin tool-summary contributor or `tool-renderer` claim).
- Replace the hardcoded `{ id: "kb", rel: [".pi", "dashboard", "knowledge_base.json"] }` entry in `git-routes.ts` / `git-api.ts` with a generic plugin-contributed project-config-files hook.
- Replace the hardcoded `kb-source-trust.json` read in `packages/server/src/routes/access-routes.ts` with a generic plugin trust-store contributor (registered by `kb-plugin` at load time).
- Remove all 7 KB `fix` rows from `scripts/plugin-boundary-allowlist.json`.

## Capabilities

### Modified Capabilities
- `plugin-core-boundary`: Zero `kb-plugin` literals remain in core `client`, `shared`, or `server` routes.

## Impact

- `packages/shared/src/card-sections.ts`
- `packages/client/src/{components/session/SessionCard.tsx,lib/session/card-section-meta.ts,lib/chat/tool-summary.ts,lib/git/git-api.ts}`
- `packages/server/src/routes/{git-routes.ts,access-routes.ts}`
- `packages/kb-plugin/src/`
- `scripts/plugin-boundary-allowlist.json` (-7 `fix` rows)
- Compatibility: existing `cardSections` user preferences and `kb-source-trust.json` on-disk files remain untouched. Rollback restores the 7 core entries.

## Discipline Skills

- `security-hardening`: `access-routes.ts` exposes trust-store state; plugin-registered trust contributors must stay confined to declared read-only paths and respect existing auth/network guards.
- `review-code`: Touches session card layout, git routes, access routes, and `kb-plugin`.
