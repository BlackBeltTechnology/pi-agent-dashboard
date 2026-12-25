## 1. In-range refresh

- [ ] 1.1 Run `pnpm update -r --no-save --lockfile-only` (design D1), then `pnpm install`; verify `git diff --name-only` lists only `pnpm-lock.yaml`, and `node scripts/verify-release-deps.mjs` and `node scripts/verify-lockfile-versions.mjs` both pass
- [ ] 1.2 Capture `pnpm audit --json` after the refresh and list every remaining critical/high GHSA with its paths, classified as: transitive with an in-range fix (→ task 2.1 override), exact pin with a minor/patch fix (→ section 3), or needs a major (→ named owner change); verify every critical/high GHSA in the audit appears in exactly one class

## 2. Transitive overrides and the Playwright pin

- [ ] 2.1 Add one selector-bounded override per 1.2 "in-range transitive" entry to `pnpm-workspace.yaml` (design D2; seed: `proxy-addr`, `body-parser`, `@modelcontextprotocol/sdk`, `brace-expansion` 1.x/2.x, `cross-spawn` 6.x/7.x, `hast-util-raw`, `hast-util-from-html` for `parse5` 8), each with GHSA ids and a removal condition, then `pnpm install`; verify each overridden copy is at or above its fixed version in `pnpm why -r <pkg>` and `pnpm why -r @earendil-works/pi-coding-agent` shows one copy
- [ ] 2.2 Add `playwright` and `playwright-core` overrides equal to the root `@playwright/test` pin (design D8) and an L1 test in `packages/shared/src/__tests__/` (exemplar `packages/shared/src/__tests__/pnpm-migration-contract.test.ts`): root pin + overrides · test compares them · equal passes, `1.62.1` vs `1.66.1` fails naming both, a missing override fails (test-plan #E2); verify the test fails on a mismatched fixture and passes on the repo
- [ ] 2.3 Tighten the `vite` peer range in `packages/mockup-loop/package.json` to exclude versions affected by GHSA-p4f5-76q4-ffq7 (only `>=6.4.6 <7` and `>=7.3.8`, keeping the existing excluded holes), with an L1 test in `packages/mockup-loop/src/__tests__/` (exemplar `packages/app-kit/src/__tests__/package-shape.test.ts`): the manifest peer range · `semver.satisfies` over boundary versions · 5.4.21, 6.4.5, 7.3.7 rejected and 6.4.6, 7.3.8 accepted (test-plan #E3); verify `pnpm install` succeeds and the test passes
- [ ] 2.4 L1 test in `packages/shared/src/__tests__/` (exemplar `packages/shared/src/__tests__/pnpm-migration-contract.test.ts`): `pnpm-workspace.yaml` security overrides · test parses each key · every key has a lower and upper bound inside one major and a GHSA comment, and a fixture key `proxy-addr@<2.0.8` fails (test-plan #E1); verify it passes on the repo and fails on the fixture

## 3. Explicit pins

- [ ] 3.1 Bump `electron` to exact `44.9.1` in `packages/electron/package.json` and run `pnpm install`; update `packages/electron/src/__tests__/electron-version-pin.test.ts` (L1): manifest pin · test reads it · literal `44.9.1` passes and `44.9.0` fails (test-plan #E4); verify the test passes and the audit no longer lists GHSA-jr5w-w6x2-84p9
- [ ] 3.2 Bump `mailparser` to exact `3.15.9` in `packages/server/package.json` and run `pnpm install`; verify the audit lists no `nodemailer` or `deepmerge-ts` advisory and tasks 3.8/3.9 pass
- [ ] 3.3 Bump `@playwright/test` to exact `1.66.1` in root `package.json` and `packages/docs-site/package.json` (together with the 2.2 overrides) and run `pnpm install`; verify `pnpm why -r playwright-core` shows one 1.66.1 copy and `npx playwright --version` prints 1.66.1
- [ ] 3.4 Update the `1.62.1` Playwright references outside JSON: `packages/extension/.pi/skills/browser/SKILL.md:72` (direct edit) and `docs/playwright.config.ts.AGENTS.md` (via DocScribe); verify `git grep -n '1\.62\.1' -- ':!pnpm-lock.yaml' ':!CHANGELOG.md' ':!openspec/changes' ':!Prompt stories' ':!docs/research' ':!packages/deck3d/package.json' ':!packages/welcome/package.json'` shows no Playwright reference (the caret consumers keep `^1.62.1` by design D8)
- [ ] 3.5 Re-audit `packages/browser-plugin/src/server/dedicated/dedicated-deny.ts` against playwright-core 1.66.1's protocol (design D5): classify every new command and update the version named at `:30`; extend `packages/browser-plugin/src/server/dedicated/__tests__/dedicated-deny.test.ts` (L1): installed `playwright-core@1.66.1` `protocol.d.ts` · test enumerates the classified domains' commands · each is in exactly one class and an unclassified command fails naming it (test-plan #E5); verify the test passes against 1.66.1
- [ ] 3.6 Bump `@biomejs/biome` to exact `2.6.12` (root) and `@tanstack/react-virtual` to exact `3.15.4` (client), then `pnpm install`; verify whole-repo `pnpm exec biome lint .` reports no error-tier finding (fix or ratchet in this change, or keep 2.5.11 and record why in design.md)
- [ ] 3.7 If `minimumReleaseAge` refuses any target above, use the newest version past the floor and note the substitution under this task; verify `pnpm install --frozen-lockfile` succeeds on the committed lockfile
- [ ] 3.8 L1 test `packages/server/src/lib/__tests__/eml.test.ts` (exemplar `packages/server/src/lib/__tests__/digest-gate.test.ts`): `.eml` with a 64 KB `To:` header of nested quoted groups and unbalanced `<` · `loadParsedEml` + `toParseResult` · resolves within 500 ms with a result or typed error (test-plan #X1); verify it passes on mailparser 3.15.9
- [ ] 3.9 L1 test in the same file: a valid multipart `.eml` (text + html + attachment) · `loadParsedEml` + `toParseResult` · subject, from, to, text, sanitized html and one attachment match the fixture's expected values (test-plan #X2); verify it passes before and after the mailparser bump

## 4. Remove unused ansi-to-react

- [ ] 4.1 Remove `ansi-to-react` from `packages/client/package.json` and from `manualChunks.util` in `packages/client/vite.config.ts` (design D4), then `pnpm install`; verify `pnpm why -r linkify-it` shows no 3.x copy and the CI build-warning gate (the `ci.yml:253-266` grep set over the `pnpm run build` log) passes

## 5. Triage

- [ ] 5.1 Write `advisory-audit-snapshot.json` (final full `pnpm audit --json`) and `advisory-triage.md` in this change dir: one row per GHSA, every severity; a shared GHSA gets one row classed by its most exposed copy with every path named (design D6); `reachable` rows name a successor change (`domutils` → `upgrade-server-libs`, `zod` 3 via jimp → `upgrade-media-libs`); npm-channel residue (`cross-spawn` 7.0.6 → `upgrade-openspec-cli-2`) goes in an undiffed "npm channel" section with link and owner (design D6); confirm biome ignores the snapshot (add a `biome.json` ignore for `openspec/changes/**/advisory-audit-snapshot.json` if not); verify `node scripts/check-advisory-triage.mjs --snapshot openspec/changes/bump-runtime-security-advisories/advisory-audit-snapshot.json --triage openspec/changes/bump-runtime-security-advisories/advisory-triage.md --xlsx` exits 0 and `npm run check:advisory-triage` still passes on the B26r files
- [ ] 5.2 Add the reachable residue owners to the stubs that do not name them yet (`upgrade-media-libs`: `zod` 3 via jimp; `upgrade-build-toolchain`: `vite` 5 via vitest 2 in 8 packages); verify each owner's `proposal.md` names its advisory package

## 6. Verify

- [ ] 6.0 Run the typecheck legs CI runs: `node scripts/tsc7.mjs --noEmit` (`ci.yml:233-235`), `node scripts/tsc7-context-manager.mjs`, the team-app leg, and `npm run lint:e2e`; verify all pass after the refresh
- [ ] 6.1 Run `openspec --version` (stale nested-orphan check) and the full vitest suite (`set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`); verify both are green
- [ ] 6.2 Run the focused server suites for the auth guard, CORS, rate-limit, bridge/model-proxy and `.eml` preview (security-hardening checkpoint); verify green and list the suite files in the PR body
- [ ] 6.3 L3: rebuild the docker test harness from local code (`docker/test-up.sh`, per the `run-dashboard-e2e-local-changes` skill; exemplar harness flow in `tests/e2e/background-subagents.spec.ts`) · run its smoke · harness ready and smoke exits 0 (test-plan #X3); verify the smoke passes
- [ ] 6.4 Run the `review-code` discipline over the diff before commit; verify every finding is fixed or recorded
- [ ] 6.5 Post-release manual check (test-plan #X4, test-plan: manual-only): after the next release, run `npm audit --package-lock-only` against the published `runtime-lock.json` and add any new critical/high hit to the triage of the next refresh change (design D7)

## 7. Docs and closeout

- [ ] 7.1 Update the `AGENTS.md` rows of touched files: `packages/client/AGENTS.md` (`vite.config.ts`), `packages/browser-plugin/src/server/dedicated/AGENTS.md` (`dedicated-deny.ts`), `packages/electron/AGENTS.md`, the extension skill row and the new shared test row, all with `See change: bump-runtime-security-advisories`; verify `node scripts/dox-byte-gate.mjs` passes
- [ ] 7.2 Delegate to DocScribe: `docs/pnpm-workspace.yaml.AGENTS.md` (the new overrides) and a dependency-refresh section in an existing developer doc covering D1, the D2 override rule, D7 and D8 (durable); verify the section names `pnpm update -r --no-save --lockfile-only` and the override comment rule
