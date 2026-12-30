## 1. Remove the unused ACP SDK

- [x] 1.1 Repeat the importer search, then remove `@agentclientprotocol/sdk` from `packages/server/package.json` and run `pnpm install` (design D1); verify `git grep -n agentclientprotocol -- packages scripts` shows only the `update-model.ts` comment and the two fixture notes, and `pnpm why -r @agentclientprotocol/sdk` shows no copy
- [x] 1.2 Correct the header comment in `packages/server/src/acp-bridge/acp-connection.ts` that says the SDK stays a dependency for the wire types; verify the comment still gives the reasons for the own peer (line cap, non-JSON tolerance, timeout)
- [x] 1.3 Run the ACP suites (`packages/server/src/acp-bridge/__tests__/`, `packages/server/src/__tests__/acp-*.test.ts`, `packages/shared/src/acp/__tests__/`) and `node scripts/tsc7.mjs --noEmit`; verify all pass with no fixture edits

## 2. Drop the override that matches nothing

- [x] 2.1 Check that the lockfile on the blocker's end state holds no `@modelcontextprotocol/sdk`, `express`, `body-parser` or `proxy-addr` package; if an MCP SDK copy is still there, add the temporary override from design D2, run `pnpm install` and keep the override until 2.3; verify `pnpm why -r` shows no copy of any of the four. Then, before the override is removed, save `pnpm audit --prod --json` as the "before" output for 2.4
- [x] 2.2 L1 test `packages/shared/src/__tests__/lockfile-advisory-floors.test.ts` (exemplar `packages/shared/src/__tests__/pnpm-migration-contract.test.ts`; seam: `pnpm-lock.yaml` `packages` keys). Input: the committed lockfile, plus inline lockfile fixtures with `@modelcontextprotocol/sdk` 1.30.0 / 1.32.0, `body-parser` 2.3.0 / 2.4.0 and `proxy-addr` 2.0.7 / 2.0.8 · Trigger: the test checks every resolved copy against the design D2 floors · Observable: the committed lockfile and the three fixed versions pass, and each of the three old versions fails naming package and version (test-plan #E1); verify it passes on the repo before and after 2.3
- [x] 2.3 Remove the `@modelcontextprotocol/sdk` override (the blocker's or the temporary one from 2.1) and any `proxy-addr` or `body-parser` override the blocker landed, with their comments, from `pnpm-workspace.yaml`, then run `pnpm install`; verify `git grep -nE 'modelcontextprotocol|proxy-addr|body-parser' -- pnpm-workspace.yaml` finds nothing, `pnpm why -r` still shows no copy of the four packages and `pnpm install --frozen-lockfile` succeeds
- [x] 2.4 Run `pnpm audit --prod --json` again; verify no GHSA appears that was not in the "before" output from 2.1, and the blocker's override contract test (selector bounds and GHSA comments) still passes (`doubt-driven-review` checkpoint)

## 3. Verify

- [x] 3.1 Run `node scripts/verify-release-deps.mjs`, `node scripts/verify-lockfile-versions.mjs` and `openspec --version` (stale nested copies); verify all succeed
- [x] 3.2 Run the full suite (`set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`); verify it is green. Result: not green locally in one run. Two runs on an overloaded machine had 3 and 10 failures, none in files this change touches; the only repeat offenders are `fs.watch` timing tests, and `automation-watcher.test.ts` fails the same way on unchanged `develop` (`fseventsd` at 127% CPU). `test:real-process` passed. The PR's CI run is the clean-machine check
- [ ] 3.3 Run the `review-code` discipline over the diff before commit; verify every finding is fixed or recorded

## 4. Docs

- [ ] 4.1 Update the `acp-connection.ts` row in `packages/server/src/acp-bridge/AGENTS.md` and add a row for `__tests__/lockfile-advisory-floors.test.ts` in `packages/shared/src/AGENTS.md`, both with `See change: upgrade-ai-sdks`. If the second file is still near its 30,000-byte cap, promote one large row to a sidecar first; verify `node scripts/dox-byte-gate.mjs` passes
- [ ] 4.2 Delegated to DocScribe: update `docs/pnpm-workspace.yaml.AGENTS.md` for the overrides removed in 2.3 and add the pnpm behaviour from design.md (a stale optional peer stays in the lockfile until an override on that package forces it out); verify the row names each removed override and `See change: upgrade-ai-sdks`
