> Test tasks are folded from `test-plan.md`, one per automated row. Each names its exemplar, its Triple (input · trigger · observable) and its row.

## 1. Pin fixtures first (design D1, D7)

- [x] 1.1 `scripts/__tests__/verify-release-deps-pi-coherence.test.mjs` (exemplar: its current `1.8.0` cases; beside the script, outside the L1 glob, run by `npm test`). Triple: all pins `1.11.0`, then `pi-agent-core` override `1.12.0`, override absent, `pi-agent-core` peer `>=1.8.0`, minimum `1.8.0` · coherence and range-shape checks · first passes, the others fail naming the drifted pin (test-plan #E1). See it fail first.
- [x] 1.2 `packages/server/src/__tests__/pi-version-skew.test.ts` (exemplar: its floor cases; move `PINNED_PI` too). Triple: `1.8.0`, `1.9.1`, `1.11.0`, `1.12.0`, unknown against minimum `1.11.0` · `computePiBelowFloor` · first two flagged, the rest `null` (test-plan #E2)
- [x] 1.3 `packages/server/src/__tests__/pi-version-update-handling.test.ts` (exemplar: its X3 case). Triple: sessions `0.73.1`, `1.9.1`, `1.11.0` · registration · first two carry `{ minimum: "1.11.0" }`, the last none (test-plan #E3)
- [x] 1.4 `packages/shared/src/__tests__/bundled-node-meets-pi-floor.test.ts` (exemplar: its `1.8.0` row). Triple: pi `1.11.0` engines `>=22.19.0` · floor test · row present and satisfied (test-plan #E4)
- [ ] 1.5 Rename `tests/e2e/pi-1-8-floor-smoke.spec.ts` to `tests/e2e/pi-1-11-floor-smoke.spec.ts` with its sidecar and references (exemplar: the spec itself). Triple: docker harness with pi `1.11.0` · a session connects · no below-floor warning, no `/api/health` compatibility error (test-plan #F3)

## 2. Pin surfaces (design D1, D7)

- [x] 2.1 `packages/server/package.json`: dependency `^1.11.0`, `piCompatibility.minimum` and `recommended` `1.11.0`
- [x] 2.2 Root and `packages/*/package.json`: pi peers `>=1.11.0`, devDependencies `^1.11.0`, including `pi-agent-core` in `packages/context-manager` and `packages/extension`
- [x] 2.3 `docker/Dockerfile` and both installs in `.github/workflows/ci-e2e-browser.yml`; test `packages/shared/src/__tests__/e2e-browser-workflow-contract.test.ts` (exemplar: itself). Triple: three pins `1.11.0` · contract test · equal, and one at `1.8.0` fails (test-plan #E5)
- [x] 2.4 `scripts/verify-release-deps.mjs`: `minVersion` `1.11.0`, `pi-agent-core` in `GOVERNED_PI_PACKAGES`; update its sidecar
- [ ] 2.5 `qa/tests/01-install.sh`: `PI_FLOOR` `1.11.0` and `pi-agent-core` in the package list (exemplar: the script's floor check); update `qa/tests/AGENTS.md`. Triple: clean VM install · the script · exit 0 with all four packages at or above `1.11.0` (test-plan #X5)
- [x] 2.6 `pnpm-workspace.yaml`: four overrides (`pi-agent-core` is new), its comment, and the eight release-age exclusions
- [x] 2.7 Raise `minimatch` to `^11.0.13` in `packages/shared` and `packages/extension`. Refresh `pnpm-lock.yaml` with every pi package at exactly `1.11.0`; `pnpm install --frozen-lockfile` passes
- [x] 2.8 Update the floor statements in `packages/context-manager/src/blackhole/` (`FORK.md`, `FORK.md.AGENTS.md`, `hooks/compact-failed.ts`, `om/agents/agent-context.ts`) and `packages/context-manager/AGENTS.md`; leave the provenance statements
- [x] 2.9 Confirm no other pi pin at `1.8.0` remains (`@agentclientprotocol/sdk` `~1.8.0`, `spike/` and provenance headers stay)

## 3. Google AI Ultra sign-in and sign-in-only providers (design D2 to D6)

- [x] 3.1 `packages/server/src/__tests__/provider-auth-registry.test.ts` (exemplar: its E10 and E18 cases; update the id list in `provider-auth-storage.test.ts` and the handler counts in `radius-provider-login.test.ts`, 9 and 8 become 10 and 9). Triple: pi 1.11.0 runtime · registry build · exactly ten ids, `google-ai-ultra` is `auth_code` with `subscription: true`, `apiKeyLogin` false only for it and `openai-codex` (test-plan #E6)
- [x] 3.2 Add the `auth_code` hint and `apiKeyLogin` in `packages/server/src/auth/provider-auth-registry.ts` and `packages/server/src/auth/pi-oauth-types.ts`
- [x] 3.3 `packages/server/src/__tests__/build-auth-status.test.ts` (exemplar: its twin-row cases). Triple: catalogue with the two sign-in-only ids and `anthropic`; nothing stored, stored key, `models_json_key`, empty registry · status build · unusable rows absent, configured rows kept, bare-id rows without a registry (test-plan #E7)
- [x] 3.4 In `_buildAuthStatus` (`packages/server/src/auth/provider-auth-storage.ts`), skip an unconfigured API-key row of a sign-in-only provider
- [x] 3.5 `packages/server/src/__tests__/provider-auth-adapter.test.ts` (exemplar: its X5 and X5b cases). Triple: `auth_url`, `info` with link, `manual_code` · status read while pending · URL, notice, link and prompt all present (test-plan #E8)
- [x] 3.6 Same file (exemplar: X5b). Triple: that flow, then answer, abort, progress then abort, or answer then a second `manual_code` · status read · no message, no message, "Finishing" kept, second prompt without a message (test-plan #E9)
- [x] 3.7 Same file (exemplar: X5). Triple: `info` then `text`, `secret` or `select`, and a flow ending with `manual_code` pending · status read · no message in any case (test-plan #E10)
- [x] 3.8 In `packages/server/src/auth/provider-auth-adapter.ts`, keep an `info` message beside a pending `manual_code` prompt and clear it when the prompt settles or the flow ends
- [x] 3.9 `packages/server/src/__tests__/provider-auth-flow-lifecycle.test.ts` (exemplar: its fake-registry login cases). Triple: credential with `dpopKey.d` `SENTINEL-DPOP`, refresh adding `dpopNonce` `n1`, one failing refresh · sign in, read flow and status, refresh · both fields stored unchanged, the sentinel in no response, broadcast or log line (test-plan #X1)
- [x] 3.10 `packages/server/src/model-proxy/__tests__/internal-auth-storage-refresh.test.ts` (exemplar: its real-runtime `streamSimple` case). Triple: OAuth provider returning only an `Authorization` header · one proxied completion · upstream request carries `Bearer tok-1`, no missing-key error (test-plan #X2)
- [x] 3.11 `packages/server/src/__tests__/radius-provider-login.test.ts` (exemplar: its sign-in cases, with Radius's `/v1/oauth` discovery stubbed; it replaces the "EADDRINUSE 1456" case). Triple: Radius's usual callback port taken · start `radius`, answer `browser` · authorization URL on another loopback port, pending `manual_code`, no error (test-plan #X8)
- [ ] 3.12 New `tests/e2e/google-ai-ultra-signin.spec.ts` (exemplar: the route stubs in `tests/e2e/pi-runtime-picker.spec.ts`). Triple: stubbed unconfigured `google-ai-ultra` row · Add provider, search "Ultra" · one entry, OAuth badge, under Subscriptions, no device-code text (test-plan #F1)
- [ ] 3.13 Same spec (exemplar: the same stubs). Triple: flow status with URL, notice, terms link and `manual_code`, then URL only · start sign-in, next poll · all four shown without a spinner, then one waiting line with a spinner (test-plan #F2)

## 4. Settings schema and pi contracts

- [x] 4.1 `packages/server/src/__tests__/pi-batch-satellites.test.ts` (exemplar: its settings-schema parity cases). Triple: pi 1.11.0 `docs/settings.md` · parity test · fails with `3000` or without `markdown.showLinkUrls`, passes with `0` and the new key (test-plan #E11)
- [x] 4.2 Set the `codemode.inlineBudget` default to `0`, update its description, and add boolean `markdown.showLinkUrls` (default `false`) in `packages/shared/src/pi-settings-schema.ts`
- [x] 4.3 `packages/extension/src/__tests__/claude-compat-pi-docs-canary.test.ts` (exemplar: itself). Triple: installed pi 1.11.0 · canary test · passes (test-plan #X3)
- [x] 4.4 `packages/context-manager/src/__tests__/skills-section.contract.test.ts` (exemplar: itself). Triple: installed pi 1.11.0 · contract test · passes (test-plan #X4)

## 5. Tool path guards (design D8)

Same commit as group 2, after its install step: the parity test needs pi 1.11.0's `readCandidates`, and the pin must not ship without these guards.

- [x] 5.1 `packages/shared/src/__tests__/tool-path-resolve.test.ts` (exemplar: the pi parity cases in `packages/extension/src/path-gate/__tests__/decide.test.ts`). Triple: the listed `@`, `~`, Unicode-space, AM/PM, apostrophe, accent and `file://` inputs, files present or absent · port versus the installed pi's `readCandidates` and `resolveToCwd` · same candidates, order and chosen path (test-plan #E12)
- [x] 5.2 `packages/extension/src/path-gate/__tests__/decide.test.ts` (exemplar: its E4 `@` case; its old parity cases move to a pinned older-pi table). Triple: `@link`, `@types/global.d.ts`, `@/etc/hosts`, `a<U+3000>b` · `decidePathAccess` · asks, in-root, asks, asks, naming the outside file (test-plan #E13)
- [x] 5.3 `packages/extension/src/path-gate/__tests__/handler.test.ts` (exemplar: its prompt, suppression and YOLO cases). Triple: two outside targets with allow, deny, grant and YOLO combinations · handler · one flow and log record per target, runs only when both are allowed (test-plan #E14)
- [x] 5.4 `packages/path-containment-guard/src/__tests__/decide.test.ts` (exemplar: its `@` and symlink cases). Triple: `@link` for five tools, `@/etc/hosts`, `@types/a.d.ts` · `decideGuard` · rejected, rejected, allowed (test-plan #E15)
- [x] 5.5 `packages/extension/src/__tests__/credential-guard.test.ts` (exemplar: its symlink case). Triple: `@link` to a protected fixture, and its `@~/` spelling · read, edit, grep · blocked (test-plan #E16)
- [x] 5.6 `packages/agent-teams-plugin/src/bridge/__tests__/guard.test.ts` and `packages/team-plugin/src/extension/__tests__/guard.test.ts` (exemplar: the #971 symlink cases). Triple: `@t`, `@openspec/changes/x/tasks.md`, `@<root>/SKILL.md`, linked `@s/SKILL.md`, `file:///<root>/SKILL.m%64`, `@out/x.txt`, `@.git/config`, `notes.md` linked to an ungranted `SKILL.md` through both registered handlers under another cwd, `~/notes.md` linked to one, granted `SKILL.md` · edit, read, write · all blocked except the last (test-plan #E17)
- [x] 5.7 `packages/extension/src/path-gate/__tests__/decide.test.ts` and `packages/path-containment-guard/src/__tests__/decide.test.ts` (exemplar: their fault cases). Triple: first spelling's lookup fails with `EACCES`, a later one exists in-root · decision on an `edit` · first spelling judged; asks or rejects (test-plan #X6)
- [x] 5.8 The two decide tests of 5.2 and 5.4 (exemplar: their relative-path cases). Triple: cwd and root `/w/my<U+3000>repo` · read `a.ts` · in-root, allowed (test-plan #E18)
- [x] 5.9 `packages/extension/src/path-gate/__tests__/handler.budget.test.ts` (exemplar: its P1 case). Triple: 10,000 in-root reads and edits, names with `@`, an apostrophe and an accent included · handler · p95 under 1 ms, no server round trip (test-plan #P1)
- [x] 5.10 `packages/extension/src/path-gate/__tests__/handler.test.ts` (exemplar: its timeout case). Triple: 120 s timeout, first of two prompts allowed at 100 s, second unanswered, a parallel call waiting · fake timers · blocked with `timeout` at 120 s, then the parallel prompt opens (test-plan #X7)
- [x] 5.11 Add `resolveToolTargets` to `packages/shared/src/tool-path-resolve.ts` and stop changing Unicode spaces in the working directory
- [x] 5.12 Use it in `packages/extension/src/path-gate/decide.ts` and `handler.ts` (YOLO and recent-denial per target first, then all prompts in one mutex slot with one timer), `packages/path-containment-guard/src/decide.ts` and `packages/extension/src/credential-guard.ts`
- [x] 5.13 Use it in `packages/agent-teams-plugin/src/bridge/openspec-guard.ts` and in both teammate guards, keeping their refusals; judge skill files by their real path and the session's cwd, and pass `ctx` in `index.ts` and `inproc-child.ts`

## 6. Composer (design D9)

- [x] 6.1 New `packages/client/src/components/__tests__/CommandInput-file-select.test.tsx` (exemplar: `packages/client/src/components/__tests__/CommandInput-view.test.tsx`). Triple: `@src/ser` choosing a file, the same after `/view `, a directory then a file, the same inside `@types/`, text around the cursor, `!notes.md` · Enter · plain path, `/view @` path kept, `@src/server/` then plain path, text and cursor kept, `./!notes.md ` (test-plan #E21)
- [x] 6.2 Change `selectFile` and `extractAtQuery` in `packages/client/src/components/chat/CommandInput.tsx`

## 7. Records and internal docs

- [x] 7.1 CHANGELOG `## [Unreleased]`: pi floor 1.11.0 (BREAKING for publishable peers), path guards for pi 1.11.0's path rules, plain paths from the composer's file list, Google AI Ultra sign-in, no unusable API-key entry for sign-in-only providers
- [x] 7.2 Correct the Purpose line of `openspec/specs/file-autocomplete/spec.md` ("as `@path` references"), which a delta cannot change; update the per-file `AGENTS.md` records of the changed files
- [x] 7.3 Delegate to DocScribe: the 1.8.0 floor in `docs/architecture.md`, `docs/faq.md`, `docs/context-manager.md` and `docs/security/deployment-process-supply-chain.md`

## 8. User documentation

- [x] 8.1 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/providers-health.mdx`: Google AI Ultra sign-in, pasting the final URL when the browser is on another device, Google ending the sign-in after 7 days, and Google's logging notice
- [x] 8.2 Update `packages/docs-site/src/content/docs/chat/sending-prompts.mdx`: choosing a file from the `@` list puts its plain path in the message
- [ ] 8.3 Re-capture the pi settings screens with `capture` (one new row)
- [ ] 8.4 Run the docs-site checks: `pnpm --filter ./packages/docs-site build`, `check-frames`, `check-inventory`

## 9. Verify

- [ ] 9.1 `openspec validate update-pi-core-1-11-adopt-apis --strict` and `node scripts/check-conventions.mjs` pass
- [ ] 9.2 `npm test` passes, apart from the known host-only failures
- [ ] 9.3 Real Google AI Ultra sign-in from the same machine and from a phone, then one prompt (test-plan: manual-only, #F4)
