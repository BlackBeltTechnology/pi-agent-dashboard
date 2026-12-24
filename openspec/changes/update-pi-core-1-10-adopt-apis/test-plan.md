# Test Plan — update-pi-core-1-10-adopt-apis

Stage: design   Generated: 2026-12-22

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | pi-core-version-check: pin coherence | decision-table | L1 | automated | fixture pins all `1.10.0`; then `pi-agent-core` override `1.11.0`; then `pi-agent-core` override absent; then a `pi-agent-core` peer `>=1.8.0`; then minimum `1.8.0` with recommended `1.10.0` | coherence and range-shape checks | first passes; the others fail naming `pi-agent-core` override (twice), the peer's manifest, and `piCompatibility.minimum` |
| E2 | pi-core-version-check: session below the floor | BVA (two-digit minor) | L1 | automated | versions `1.8.0`, `1.9.1`, `1.10.0`, `1.11.0`, unknown; minimum `1.10.0` | `computePiBelowFloor` | `{ minimum: "1.10.0" }` for the first two; `null` for the last three |
| E3 | pi-core-version-check: session below the floor | EP | L1 | automated | sessions reporting `0.73.1`, `1.9.1`, `1.10.0` | session registration on the server | `piBelowFloor` is `{ minimum: "1.10.0" }` for the first two, absent for `1.10.0` |
| E4 | pi-core-version-check: Node floor | BVA | L1 | automated | pi `1.10.0` with engines `>=22.19.0` | bundled-Node floor test | the `1.10.0` row exists and bundled Node satisfies 22.19 |
| E5 | pi-core-version-check: pins agree | EP | L1 | automated | Dockerfile pin and both workflow installs at `1.10.0` | workflow contract test | all equal; one changed to `1.8.0` fails |
| E6 | provider-auth-server: OAuth provider registry | EP | L1 | automated | installed pi 1.10.0 runtime, no `radius` override | registry build | exactly the ten ids; `google-ai-ultra` is `Google AI Ultra plan`, `auth_code`, `subscription: true`; `apiKeyLogin` is false for exactly `openai-codex` and `google-ai-ultra` |
| E7 | provider-auth-server: API key provider registry | decision-table | L1 | automated | bridge catalogue listing `google-ai-ultra`, `openai-codex`, `anthropic`, with: nothing stored; `openai-codex` stored key; `openai-codex` configured by `models_json_key`; empty registry | status build | no `google-ai-ultra-api` / `openai-codex-api` but `anthropic-api` present; `openai-codex-api` configured; `openai-codex-api` configured; with the empty registry, bare-id API-key rows |
| E8 | provider-auth-server: Optional prompts are reported | state-transition | L1 | automated | login emits `auth_url`, `info` "Google may log" with one link, then `manual_code` | flow status read while the prompt is pending | status has the URL, message "Google may log" with kind `info`, the link, and the pending `manual_code` |
| E9 | provider-auth-server: Optional prompts are reported | state-transition | L1 | automated | E8's flow, then: answer the prompt; abort it; `notify` progress "Finishing" then abort; answer, then a second `manual_code` | flow status read after each | no message; no message; message "Finishing" with kind `progress`; second prompt pending with no message |
| E10 | provider-auth-server: Optional prompts are reported | state-transition | L1 | automated | `info` followed by a `text`, `secret` or `select` prompt; and a flow that ends while its `manual_code` prompt is pending | flow status read | no message in any of the four |
| E11 | pi-api-feature-detection: adopted items | EP | L1 | automated | installed pi 1.10.0 `docs/settings.md` | settings schema parity test | passes with `codemode.inlineBudget` default `0`; fails with `3000` |

### Performance

None. No requirement states a latency, throughput or memory threshold.

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | provider-auth-server: Google AI Ultra is listed; sign-in-only rows | EP | L3 | automated | stubbed status with the unconfigured `google-ai-ultra` row as the server now sends it | open Settings, Providers, Add provider and search "Ultra" | exactly one entry, "Google AI Ultra plan", badge "OAuth", under Subscriptions, no "Sign in with a device code" text |
| F2 | provider-auth-server: Google AI Ultra sign-in keeps the link, notice and paste prompt | state-convergence | L3 | automated | stubbed flow status with URL, `info` notice, terms link and pending `manual_code`; the next poll has the URL only | start the sign-in, then let the next poll arrive | first: sign-in link, notice, terms link and paste field shown, no spinner; then: notice and field gone, one waiting line with a spinner |
| F3 | pi-core-version-check: session below the floor | state-convergence | L3 | automated | docker harness with pi `1.10.0` | a session starts and connects | no below-floor warning on the card; no compatibility error in `/api/health` |
| F4 | provider-auth-server: Google AI Ultra sign-in | exploratory | — | manual-only | a Google account with an AI Ultra plan | sign in from the dashboard on the same machine and from a phone, then send one prompt | [needs a paid account and Google's consent page] sign-in completes, a Gemini 4 model answers |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | provider-auth-server: credential fields stay private | fault-injection (leak sentinel) | L1 | automated | login returns `dpopKey.d = "SENTINEL-DPOP"`; refresh adds `dpopNonce: "n1"`; one refresh rejects | sign in, read flow and status, refresh, failing refresh | `auth.json` holds both fields unchanged; no response, broadcast message or captured log line contains `SENTINEL-DPOP` |
| X2 | pi-api-feature-detection: header-only OAuth through the proxy | EP | L1 | automated | runtime provider whose OAuth `toAuth` returns only `Authorization: Bearer tok-1` | one completion through the model proxy's stream function | the upstream request carries `Authorization: Bearer tok-1` and the call does not fail for a missing key |
| X3 | pi-api-feature-detection: system prompt no-ops | EP | L1 | automated | installed pi 1.10.0 | claude-compat docs canary test | passes |
| X4 | pi-api-feature-detection: system prompt no-ops | EP | L1 | automated | installed pi 1.10.0 | context-manager skills-section contract test | passes |
| X5 | pi-core-version-check: floor on a clean install | EP | L2 | automated | clean VM install | `qa/tests/01-install.sh` | exit 0; every resolved `pi-coding-agent`, `pi-ai`, `pi-tui` and `pi-agent-core` copy is at or above `1.10.0` |

---

## Coverage summary

- Scenarios by class: edge 11 · perf 0 · frontend 4 · error 5
- Scenarios by level: L1 15 · L2 1 · L3 3 · none 1
- Scenarios by disposition: automated 19 · manual-only 1
- Not covered by a scenario: the reworded `pi-runtime-selection` example, whose behaviour is unchanged and already tested.

## New infra needed

- none
