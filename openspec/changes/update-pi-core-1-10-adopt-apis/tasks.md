> Test tasks are folded from `test-plan.md`, one per automated row. Each names its exemplar, its Triple (input · trigger · observable) and its row.

## 1. Pin fixtures first (design D1, D7)

- [ ] 1.1 `scripts/__tests__/verify-release-deps-pi-coherence.test.mjs` (exemplar: its current `1.8.0` cases; beside the script, outside the L1 glob, run by `npm test`). Triple: all pins `1.10.0`, then `pi-agent-core` override `1.11.0`, override absent, `pi-agent-core` peer `>=1.8.0`, minimum `1.8.0` · coherence and range-shape checks · first passes, the others fail naming the drifted pin (test-plan #E1). See it fail first.
- [ ] 1.2 `packages/server/src/__tests__/pi-version-skew.test.ts` (exemplar: its floor cases; move `PINNED_PI` too). Triple: `1.8.0`, `1.9.1`, `1.10.0`, `1.11.0`, unknown against minimum `1.10.0` · `computePiBelowFloor` · first two flagged, the rest `null` (test-plan #E2)
- [ ] 1.3 `packages/server/src/__tests__/pi-version-update-handling.test.ts` (exemplar: its X3 case). Triple: sessions `0.73.1`, `1.9.1`, `1.10.0` · registration · first two carry `{ minimum: "1.10.0" }`, the last none (test-plan #E3)
- [ ] 1.4 `packages/shared/src/__tests__/bundled-node-meets-pi-floor.test.ts` (exemplar: its `1.8.0` row). Triple: pi `1.10.0` engines `>=22.19.0` · floor test · row present and satisfied (test-plan #E4)
- [ ] 1.5 Rename `tests/e2e/pi-1-8-floor-smoke.spec.ts` to `tests/e2e/pi-1-10-floor-smoke.spec.ts` with its sidecar and references (exemplar: the spec itself). Triple: docker harness with pi `1.10.0` · a session connects · no below-floor warning, no `/api/health` compatibility error (test-plan #F3)

## 2. Pin surfaces (design D1, D7)

- [ ] 2.1 `packages/server/package.json`: dependency `^1.10.0`, `piCompatibility.minimum` and `recommended` `1.10.0`
- [ ] 2.2 Root and `packages/*/package.json`: pi peers `>=1.10.0`, devDependencies `^1.10.0`, including `pi-agent-core` in `packages/context-manager` and `packages/extension`
- [ ] 2.3 `docker/Dockerfile` and both installs in `.github/workflows/ci-e2e-browser.yml`; test `packages/shared/src/__tests__/e2e-browser-workflow-contract.test.ts` (exemplar: itself). Triple: three pins `1.10.0` · contract test · equal, and one at `1.8.0` fails (test-plan #E5)
- [ ] 2.4 `scripts/verify-release-deps.mjs`: `minVersion` `1.10.0`, `pi-agent-core` in `GOVERNED_PI_PACKAGES`; update its sidecar
- [ ] 2.5 `qa/tests/01-install.sh`: `PI_FLOOR` `1.10.0` and `pi-agent-core` in the package list (exemplar: the script's floor check); update `qa/tests/AGENTS.md`. Triple: clean VM install · the script · exit 0 with all four packages at or above `1.10.0` (test-plan #X5)
- [ ] 2.6 `pnpm-workspace.yaml`: four overrides (`pi-agent-core` is new), its comment, and the eight release-age exclusions
- [ ] 2.7 Refresh `pnpm-lock.yaml` with every pi package at exactly `1.10.0`; `pnpm install --frozen-lockfile` passes
- [ ] 2.8 Update the floor statements in `packages/context-manager/src/blackhole/` (`FORK.md`, `FORK.md.AGENTS.md`, `hooks/compact-failed.ts`, `om/agents/agent-context.ts`) and `packages/context-manager/AGENTS.md`; leave the provenance statements
- [ ] 2.9 Confirm no other pi pin at `1.8.0` remains (`@agentclientprotocol/sdk` `~1.8.0`, `spike/` and provenance headers stay)

## 3. Google AI Ultra sign-in and sign-in-only providers (design D2 to D6)

- [ ] 3.1 `packages/server/src/__tests__/provider-auth-registry.test.ts` (exemplar: its E10 and E18 cases; update the id list in `provider-auth-storage.test.ts` too). Triple: pi 1.10.0 runtime · registry build · exactly ten ids, `google-ai-ultra` is `auth_code` with `subscription: true`, `apiKeyLogin` false only for it and `openai-codex` (test-plan #E6)
- [ ] 3.2 Add the `auth_code` hint and `apiKeyLogin` in `packages/server/src/auth/provider-auth-registry.ts` and `packages/server/src/auth/pi-oauth-types.ts`
- [ ] 3.3 `packages/server/src/__tests__/build-auth-status.test.ts` (exemplar: its twin-row cases). Triple: catalogue with the two sign-in-only ids and `anthropic`; nothing stored, stored key, `models_json_key`, empty registry · status build · unusable rows absent, configured rows kept, bare-id rows without a registry (test-plan #E7)
- [ ] 3.4 In `_buildAuthStatus` (`packages/server/src/auth/provider-auth-storage.ts`), skip an unconfigured API-key row of a sign-in-only provider
- [ ] 3.5 `packages/server/src/__tests__/provider-auth-adapter.test.ts` (exemplar: its X5 and X5b cases). Triple: `auth_url`, `info` with link, `manual_code` · status read while pending · URL, notice, link and prompt all present (test-plan #E8)
- [ ] 3.6 Same file (exemplar: X5b). Triple: that flow, then answer, abort, progress then abort, or answer then a second `manual_code` · status read · no message, no message, "Finishing" kept, second prompt without a message (test-plan #E9)
- [ ] 3.7 Same file (exemplar: X5). Triple: `info` then `text`, `secret` or `select`, and a flow ending with `manual_code` pending · status read · no message in any case (test-plan #E10)
- [ ] 3.8 In `packages/server/src/auth/provider-auth-adapter.ts`, keep an `info` message beside a pending `manual_code` prompt and clear it when the prompt settles or the flow ends
- [ ] 3.9 `packages/server/src/__tests__/provider-auth-flow-lifecycle.test.ts` (exemplar: its fake-registry login cases). Triple: credential with `dpopKey.d` `SENTINEL-DPOP`, refresh adding `dpopNonce` `n1`, one failing refresh · sign in, read flow and status, refresh · both fields stored unchanged, the sentinel in no response, broadcast or log line (test-plan #X1)
- [ ] 3.10 `packages/server/src/model-proxy/__tests__/internal-auth-storage-refresh.test.ts` (exemplar: its real-runtime `streamSimple` case). Triple: OAuth provider returning only an `Authorization` header · one proxied completion · upstream request carries `Bearer tok-1`, no missing-key error (test-plan #X2)
- [ ] 3.11 New `tests/e2e/google-ai-ultra-signin.spec.ts` (exemplar: the route stubs in `tests/e2e/pi-runtime-picker.spec.ts`). Triple: stubbed unconfigured `google-ai-ultra` row · Add provider, search "Ultra" · one entry, OAuth badge, under Subscriptions, no device-code text (test-plan #F1)
- [ ] 3.12 Same spec (exemplar: the same stubs). Triple: flow status with URL, notice, terms link and `manual_code`, then URL only · start sign-in, next poll · all four shown without a spinner, then one waiting line with a spinner (test-plan #F2)

## 4. Settings schema and pi contracts

- [ ] 4.1 `packages/server/src/__tests__/pi-batch-satellites.test.ts` (exemplar: its settings-schema parity cases). Triple: pi 1.10.0 `docs/settings.md` · parity test · fails with `3000`, passes with `0` (test-plan #E11)
- [ ] 4.2 Set the `codemode.inlineBudget` default to `0` and update its description in `packages/shared/src/pi-settings-schema.ts`
- [ ] 4.3 `packages/extension/src/__tests__/claude-compat-pi-docs-canary.test.ts` (exemplar: itself). Triple: installed pi 1.10.0 · canary test · passes (test-plan #X3)
- [ ] 4.4 `packages/context-manager/src/__tests__/skills-section.contract.test.ts` (exemplar: itself). Triple: installed pi 1.10.0 · contract test · passes (test-plan #X4)

## 5. Records and internal docs

- [ ] 5.1 CHANGELOG `## [Unreleased]`: pi floor 1.10.0 (BREAKING for publishable peers), Google AI Ultra sign-in, no unusable API-key entry for sign-in-only providers
- [ ] 5.2 Update the per-file `AGENTS.md` records of the changed files
- [ ] 5.3 Delegate to DocScribe: the 1.8.0 floor in `docs/architecture.md`, `docs/faq.md`, `docs/context-manager.md` and `docs/security/deployment-process-supply-chain.md`

## 6. User documentation

- [ ] 6.1 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/providers-health.mdx`: Google AI Ultra sign-in, pasting the final URL when the browser is on another device, Google ending the sign-in after 7 days, and Google's logging notice
- [ ] 6.2 Run the docs-site checks: `pnpm --filter ./packages/docs-site build`, `check-frames`, `check-inventory`

## 7. Verify

- [ ] 7.1 `openspec validate update-pi-core-1-10-adopt-apis --strict` and `node scripts/check-conventions.mjs` pass
- [ ] 7.2 `npm test` passes, apart from the known host-only failures
- [ ] 7.3 Real Google AI Ultra sign-in from the same machine and from a phone, then one prompt (test-plan: manual-only, #F4)
