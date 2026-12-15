# Tasks: Decouple KB-Plugin UI, Git & Trust Hooks from Core

## 1. Client Hooks (Card Section & Tool Summary)
- [ ] 1.1 Migrate `"kb"` out of core `packages/shared/src/card-sections.ts`, `packages/client/src/lib/session/card-section-meta.ts`, and `packages/client/src/components/session/SessionCard.tsx` to `kb-plugin`'s card-section claim (preserving existing saved `cardSections` prefs).
- [ ] 1.2 Add a generic plugin tool-summary hook in `packages/client/src/lib/chat/tool-summary.ts` and register `kb_search` from `packages/kb-plugin`.

## 2. Server Hooks (Git Config Files & Access Trust)
- [ ] 2.1 Generalize project-config-file discovery in `packages/server/src/routes/git-routes.ts` and `packages/client/src/lib/git/git-api.ts`, registering `.pi/dashboard/knowledge_base.json` from `packages/kb-plugin`.
- [ ] 2.2 Add a generic read-only trust-entries provider hook in `packages/server/src/routes/access-routes.ts` and register `kb-source-trust.json` from `packages/kb-plugin`.

## 3. Gate & Verification
- [ ] 3.1 Remove all 7 KB `fix` rows from `scripts/plugin-boundary-allowlist.json`.
- [ ] 3.2 Run `kb-plugin`, `SessionCard`, `git-routes`, and `access-routes` tests, `pnpm run lint`, and `node scripts/check-plugin-boundary.mjs`.
