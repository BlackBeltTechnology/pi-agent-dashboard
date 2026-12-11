# Test Plan — package-provider-setup

Stage: design   Generated: 2026-12-11

Routing: server logic and routes are L1 vitest (`packages/server/src/**/__tests__/*.test.ts`); rendered-component
scenarios are L1 vitest `.test.tsx` under `packages/client/src/__tests__/` (remap of the L1 glob
`packages/*/**/__tests__/*.test.ts`, same as `settings-fixes-r2`); "shows up as it should" end to end is L3
Playwright (`tests/e2e/*.spec.ts`) against the Docker harness with the real loader and a real installed fixture
package. No requirement carries a latency threshold other than the bounded credential refresh (design D2: 5 s).

## Fake registration kinds

One registration per kind, defined once for L1 (`packages/server/src/test-support/fake-provider-registrations.ts`)
and once in the e2e fixture package (`tests/e2e/fixtures/pi-provider-kinds/`, dead base URLs). Ids below are the
fixture ids; the e2e package uses the same ids with a `kind-` prefix.

| kind | id | registration |
|------|----|--------------|
| K1 | `lit-key` | legacy; `apiKey: "sk-lit-000"`; one chat model |
| K2 | `env-key` | legacy; `apiKey: "$KIND_ENV_KEY"` (unset) |
| K3 | `env-key-set` | legacy; `apiKey: "${KIND_SET_KEY}"` with `KIND_SET_KEY` set in the server env (L1 only; the harness cannot export env) |
| K4 | `cmd-key` | legacy; `apiKey: "!echo k"` |
| K5 | `esc-key` | legacy; `apiKey: "$$literal"`, header `X-Bang: "$!x"` |
| K6 | `vars` | legacy; `apiKey: "$VARS_KEY"`, headers `X-Team: "$VARS_TEAM"`, `X-Client: "pi"`; model `m1` header `X-Tier: "${VARS_TIER}"` |
| K7 | `tmpl` | legacy; `apiKey: "$TMPL_KEY"`, header `Authorization: "Bearer sk-x-$TMPL_T"` |
| K8 | `oauth-only` | legacy; no `apiKey`; `oauth` login (select region → text "Organisation" `allowEmpty` → progress → returns tokens); header `X-Org: "$OAUTH_ORG"` |
| K9 | `oauth-key` | legacy; `apiKey: "$OK_KEY"` + `oauth` login (one text prompt) |
| K10 | `native-prompts` | native; `auth.apiKey.login` prompts text "Server URL" + secret "API key", returns `{ key, env: { NP_URL } }`; `check` true when key stored |
| K11 | `native-ambient` | native; `auth.apiKey` with `check` / `resolve` only (no login), check fails |
| K12 | `native-env-only` | native; `auth.apiKey.login` returns `{ type: "api_key", env: { NE_REGION } }`; resolve accepts env-only |
| K13 | `media` | legacy; `apiKey: "$MEDIA_KEY"`; one chat, one `image`, one `classifier` model with `images` / `classifiers` impls |
| K14 | `refreshing` | legacy; `apiKey: "$RF_KEY"`, `refreshModels` returning 2 models |
| K15 | `openai` | legacy registration of a built-in name (→ `name_taken`) |
| K16 | `leaky` | legacy; `baseUrl: "https://u:pw@api.leaky.example/v1?key=abc"`, `apiKey: "sk-leak-1"`, unknown field `secretThing: "s3cr3t"` |
| K17 | `bare` | legacy; no `apiKey`, no `oauth`; one model |
| K18 | `foo-api` | legacy; id ending in `-api`; `apiKey: "$FOO_API_KEY"` + `oauth` |
| K19 | `late` | legacy; registered by the factory 100 ms after load; unregistered on a later run |

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | package-provider-loading: provenance / inputs (parser) | EP | L1 | automated | values `$A`, `${A}`, `x-$A-y`, `$A$B`, `$$A`, `$!A`, `!cmd $A`, `plain`, `$`, `${}`, `$1A` | `envNames(value)` | `[A]`, `[A]`, `[A]`, `[A,B]`, `[]`, `[]`, `[]`, `[]`, `[]`, `[]`, `[]` (pi's rules, ported fixture table) |
| E2 | provenance: kind K1 literal key | EP | L1 | automated | K1 loaded | `GET /api/package-providers` | entry `keySource` "set by the package", `inputs: []`, `setUp: true`, methods `[api_key form key]`, body contains no `sk-lit-000` |
| E3 | provenance: kind K2 unset `$NAME` | EP | L1 | automated | K2 loaded, no credential | list | `inputs: [KIND_ENV_KEY from key set:false]`, `setUp: false`, methods `[api_key form key]` |
| E4 | provenance: kind K3 host variable | EP | L1 | automated | K3 loaded, `KIND_SET_KEY=v` in env | list | `KIND_SET_KEY` set:true, `setUp: true` |
| E5 | provenance: kind K4 command key | EP | L1 | automated | K4 loaded | list | entry warning `command_value`, no `authMethods`, no `inputs`, no `setUp` |
| E6 | provenance: kind K5 escapes | EP | L1 | automated | K5 loaded | list | `inputs: []` |
| E7 | provenance: kind K6 key + header + model header | EP | L1 | automated | K6 loaded; `VARS_KEY` set in env; nothing stored | list | inputs `VARS_KEY` (key, set), `VARS_TEAM` (header, unset), `VARS_TIER` (modelHeader, unset); no input for `X-Client`; `setUp: false` |
| E8 | provenance: K6 all variables set | decision-table | L1 | automated | K6; credential `{ key: k, env: { VARS_TEAM: t, VARS_TIER: r } }` | list | all inputs set; `setUp: true` |
| E9 | provenance: kind K7 template | EP | L1 | automated | K7 loaded | list | inputs `TMPL_KEY` (key), `TMPL_T` (header) |
| E10 | provenance: kind K8 OAuth-only | EP | L1 | automated | K8 loaded, nothing stored | list | methods `[oauth]` only; input `OAUTH_ORG` (header); `setUp: false` |
| E11 | provenance: kind K9 OAuth + key | EP | L1 | automated | K9 loaded | list | methods `[oauth "…", api_key form key]` |
| E12 | provenance: kind K10 native prompts | EP | L1 | automated | K10 loaded | list | methods `[api_key form prompts]` |
| E13 | provenance: kind K11 native ambient | EP | L1 | automated | K11 loaded | list | no `api_key` method; `setUp: false` |
| E14 | provenance: kind K13 media | EP | L1 | automated | K13 loaded, `MEDIA_KEY` set | list | entry lists chat, image and classifier model ids; `setUp: true` |
| E15 | provenance: kind K15 name taken | EP | L1 | automated | K15 loaded | list | `warning.kind: name_taken`, no `authMethods`, no `inputs`, no `setUp` (not the built-in's state) |
| E16 | provenance: kind K17 bare | EP | L1 | automated | K17 loaded | list | methods `[api_key form key]` (pi-built login), `inputs: []`, `setUp: false` |
| E17 | provenance: kind K18 `-api` id | EP | L1 | automated | K18 loaded | list | entry id `foo-api` with methods `[oauth, api_key form key]` |
| E18 | provenance: refreshed models keep inputs | state | L1 | automated | K14 + K6-style model header; run `refreshModels` | list | inputs unchanged after refresh (registration-as-loaded) |
| E19 | dashboard-owned: custom report | decision-table | L1 | automated | catalogue reports `vllm` `custom: true` (unknown id), `pkg-x` `custom: false` (unknown id), `anthropic` (built-in) | `sessionProviders()` | only `pkg-x` |
| E20 | dashboard-owned: dashboard-like name | EP | L1 | automated | package registers `dashboard-llm` | list | `dashboard-llm` listed |
| E21 | registration JSON: K6 | EP | L1 | automated | K6 | `GET …/vars/registration` | `apiKey` "$VARS_KEY", `X-Team` "$VARS_TEAM", `X-Client` mask, model `m1` header `X-Tier` "${VARS_TIER}" |
| E22 | registration JSON: K7 template masked | EP | L1 | automated | K7 | registration | `Authorization` is the mask; body has no `sk-x-` |
| E23 | registration JSON: K16 leaks | EP | L1 | automated | K16 | registration | body lacks `pw`, `abc`, `sk-leak-1`, `secretThing`, `s3cr3t`; `baseUrl` "https://api.leaky.example/v1"; `apiKey` mask |
| E24 | registration JSON: K4 command | EP | L1 | automated | K4 (`command_value`, not applied on the server) | registration | HTTP 404 |
| E25 | registration JSON: functions | EP | L1 | automated | K8, K13, K14 | registration | `oauth.login`, `refreshToken`, `getApiKey`, `images.*`, `classifiers.*`, `refreshModels`, `streamSimple` (where set) are `"ƒ"` |
| E26 | registration JSON: native K10 | EP | L1 | automated | K10 | registration | id, name, base URL, auth methods (api_key with login); no function body text |
| E27 | registration JSON: not applied | EP | L1 | automated | ids `anthropic`, a session-reported id, K15 | registration | HTTP 404 each |
| E28 | credential write: key + env | decision-table | L1 | automated | K6, nothing stored | `PUT …/vars/credential {key:"k1", env:{set:{VARS_TEAM:"a"}}}` | `auth.json` `vars` = `{type:api_key,key:k1,env:{VARS_TEAM:a}}`; next list `setUp` per E8 rule |
| E29 | credential write: env without key (form key) | decision-table | L1 | automated | K6, nothing stored | `PUT {env:{set:{VARS_TEAM:"a"}}}` | 4xx `provider_auth.package_key_required`; `auth.json` byte-identical |
| E30 | credential write: key null with env | state-transition | L1 | automated | K6 stored `{key:k1, env:{VARS_TEAM:a}}` | `PUT {key:null}` | `package_key_required`; unchanged |
| E31 | credential write: env added to stored key | state | L1 | automated | K6 stored `{key:k1}` | `PUT {env:{set:{VARS_TIER:"r"}}}` | stored `{key:k1, env:{VARS_TIER:r}}` |
| E32 | credential write: mask keep | EP | L1 | automated | K6 stored `{key:k1, env:{VARS_TEAM:a}}` | `PUT {key:<mask>, env:{set:{VARS_TEAM:<mask>, VARS_TIER:"r"}}}` | stored key k1, VARS_TEAM a, VARS_TIER r |
| E33 | credential write: env.remove | state | L1 | automated | K6 stored `{key:k1, env:{VARS_TEAM:a,VARS_TIER:r}}` | `PUT {env:{remove:["VARS_TIER"]}}` | env holds only VARS_TEAM |
| E34 | credential write: key variable in env | EP | L1 | automated | K6 | `PUT {key:"k1", env:{set:{VARS_KEY:"x"}}}` | refused naming `VARS_KEY`; unchanged |
| E35 | credential write: reserved name | EP | L1 | automated | K6 | `PUT {key:"k1", env:{set:{PI_CODING_AGENT_DIR:"/x"}}}` | refused `env_name_reserved`; unchanged |
| E36 | credential write: OAuth env merge | state | L1 | automated | K8 stored OAuth `{access, refresh, expires}` | `PUT {env:{set:{OAUTH_ORG:"o"}}}` | tokens unchanged; `env.OAUTH_ORG = o` |
| E37 | credential write: OAuth with no credential | decision-table | L1 | automated | K8, nothing stored | `PUT {env:{set:{OAUTH_ORG:"o"}}}` | `provider_auth.package_no_credential`; unchanged |
| E38 | credential write: precedence | decision-table | L1 | automated | K9, nothing stored | `PUT {env:{set:{X:"y"}}}` | `package_key_required` (not `package_no_credential`) |
| E39 | credential write: key over OAuth | state-transition | L1 | automated | K9 stored OAuth | `PUT {key:"k1"}` and `PUT {key:null}` | HTTP 409 credential-type-conflict naming `oauth`; unchanged |
| E40 | credential write: native env-only | EP | L1 | automated | K12 | `PUT {env:{set:{NE_REGION:"eu"}}}` | stored `{type:api_key, env:{NE_REGION:eu}}`; no key rule |
| E41 | credential write: not applied | EP | L1 | automated | ids `anthropic`, a session id, K15, K4 | `PUT` / `DELETE …/credential` | HTTP 400; `auth.json` unchanged |
| E42 | credential write: `-api` id | EP | L1 | automated | K18 | `PUT …/foo-api/credential {key:"k"}` | stored under `foo-api` (not `foo`) |
| E43 | credential read: masked | EP | L1 | automated | K6 stored `{key:k1, env:{VARS_TEAM:a}}`; K8 stored OAuth | `GET …/credential` | K6 body has no `k1` / `a`, names `VARS_TEAM`; K8 body `type: oauth`, no `access` / `refresh` |
| E44 | credential delete | state-transition | L1 | automated | K6 stored key | `DELETE …/vars/credential` | no `vars` entry; next list `setUp: false` |
| E45 | sign-in: native env-only result | EP | L1 | automated | K12 | `POST …/sign-in {method:"api_key"}`, complete | `auth.json` holds `{type:api_key, env:{NE_REGION}}` |
| E46 | sign-in: pi-built empty key | EP | L1 | automated | K2 | sign-in api_key, answer `""` | flow error; `auth.json` unchanged |
| E47 | sign-in: readiness after completion | state | L1 | automated | K9, nothing stored | OAuth sign-in completes | next list (no global run) reports `setUp: true` |
| E48 | flow status: optional prompt | EP | L1 | automated | K8 login asks `{message:"Organisation", allowEmpty:true}` then `{message:"Server address"}` | read status at each prompt | first `pending.optional: true`; second no `optional` |
| E49 | flow status: message kind + clear | state-transition | L1 | automated | K8 login: progress "Checking…" then a prompt; a login emitting info with links | read status after each event | progress status `messageKind: progress`; next prompt status has no `message`; info status `messageKind: info` |
| E50 | flow input: empty answer reaches the login | EP | L1 | automated | K8 optional prompt pending | `POST …/flow/:id/input {value:""}` | login receives `""` |
| E51 | onboarding readiness | decision-table | L1 | automated | package list rows `{storedCredential:true,setUp:true}` / `{storedCredential:true,setUp:false}` / `{storedCredential:false,setUp:true}` | `useProvidersReady()` | ready true / false / true; count per `setUp` |
| E52 | late registration and unregister | state-transition | L1 | automated | K19 | load, wait for late register; then a run where it unregisters | entry appears with inputs / `setUp`; then disappears |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| F1 | provider-auth-ui: section rows by state | decision-table | L1 | automated | list entries: set up (K1), not set up with methods (K2), not set up no method (K11), warning (K15), session entry not set up | render `PackageProvidersSection` | K1: model-count pill, Edit, Refresh models; K2: "Not set up", needs line names `KIND_ENV_KEY`, Needs setup, no count, no Refresh; K11: host guidance, no button; K15: warning text, no Needs setup / Edit; session: Needs setup |
| F2 | provider-add-flow: twin rows | EP | L1 | automated | K9 entry, nothing stored | click Needs setup | picker rows exactly "OAuth Key" and "OAuth Key (API key)"; no Custom endpoint; no other provider |
| F3 | provider-add-flow: single method | EP | L1 | automated | K2 entry | Needs setup | API-key pane opens directly, password field |
| F4 | provider-add-flow: native prompts row | EP | L1 | automated | K10 entry; sign-in POST mocked to pending text "Server URL" | choose its API-key row | row labelled / grouped as API key; sign-in pane shows "Server URL" field, no key field |
| F5 | provider-add-flow: suppression | decision-table | L1 | automated | K9 with stored `api_key` (not set up); K9 with stored OAuth | Needs setup | first: OAuth row unavailable with remove-first note, API-key row selectable; second: API-key row unavailable |
| F6 | provider-add-flow: save routes | EP | L1 | automated | K18 entry | save key "k" on "(API key)" row | one `PUT /api/package-providers/foo-api/credential`; no call to `/api/provider-auth/api-key` |
| F7 | provider-auth-ui: API-key pane variables | EP | L1 | automated | K6 entry (VARS_KEY host-set) | open API-key pane | variables area pre-lists `VARS_TEAM`, `VARS_TIER`; host note names `VARS_KEY`; note that variables are saved with the key |
| F8 | provider-auth-ui: variables need a key | state | L1 | automated | K6, nothing stored | type `VARS_TEAM=a`, no key | Save disabled; message says the key is required |
| F9 | provider-auth-ui: reserved variable | EP | L1 | automated | entry inputs include `NODE_EXTRA_CA_CERTS` reserved | open pane | shown as reserved, no input |
| F10 | provider-auth-ui: sign-in-only variables in Edit | EP | L1 | automated | K8 set up (OAuth stored), input `OAUTH_ORG` | Edit → set `OAUTH_ORG=o` → Save | `PUT …/oauth-only/credential {env:{set:{OAUTH_ORG:"o"}}}` |
| F11 | provider-auth-ui: JSON panes | EP | L1 | automated | K6 registration body (E21) + masked credential | open JSON | registration pane read-only with set-by-extension note, distinct test ids from credential pane, credential hint not "Every other setting pi supports." |
| F12 | provider-auth-ui: JSON save diff | decision-table | L1 | automated | credential `{key:<mask>, env:{VARS_TEAM:<mask>, VARS_TIER:<mask>}}` | change VARS_TEAM to b, delete VARS_TIER line, save | `PUT {env:{set:{VARS_TEAM:"b"}, remove:["VARS_TIER"]}}` (key absent = kept) |
| F13 | provider-auth-ui: JSON key removal refused | state | L1 | automated | same as F12, PUT mocked → `package_key_required` | delete key line, save | error shown; no success dispatch |
| F14 | provider-auth-ui: JSON invalid | EP | L1 | automated | credential pane | save `{` | parse error shown; no request |
| F15 | provider-auth-ui: OAuth JSON shows no token | EP | L1 | automated | GET credential mocked `{type:"oauth", env:{OAUTH_ORG:<mask>}}` | open JSON | pane shows type and variable; editing limited to variables |
| F16 | plugin-oauth-flow / provider-auth-ui: question shows no spinner | decision-table | L1 | automated | statuses: pending `text`, `secret`, `manual_code`, `select`; `authUrl` only; `device_code`; progress message only; info message + links | render `OAuthFlowView` | prompts: field / options + Continue + Cancel, no spinner, no "Waiting for authorization…"; authUrl, device_code, progress: one status line `dialog-flow-status` with spinner; info: message + links, no spinner; root `dialog-flow-waiting` present in all |
| F17 | provider-auth-ui: optional prompt | EP | L1 | automated | pending `text` with `optional: true` | Continue with empty field | hint "Optional. Leave empty to skip."; `onSendInput(flowId, "")` once |
| F18 | provider-auth-ui: required prompt | EP | L1 | automated | pending `text` without `optional` | empty field | Continue disabled; no send |
| F19 | plugin-oauth-flow: no messageKind | EP | L1 | automated | status `{message:"Working"}` no `messageKind`, no prompt | render via `ui:oauth-flow` | status line with spinner (treated as progress) |
| F20 | landing-page-onboarding: dispatch | EP | L1 | automated | Providers page; `PUT …/credential` mocked 200 then 400 | save twice | exactly one `provider-auth-event` (success only) |
| F21 | provider-auth-ui: list re-read after write | state | L1 | automated | K2 row not set up; PUT 200; list refetch returns `setUp:true` | save key in dialog | row shows model count and Edit without a page reload |
| F22 | provider-auth-ui: built-in sign-in unchanged | EP | L1 | automated | Anthropic `manual_code` pending in `ProviderAddDialog` | render | paste field, Continue, Cancel, auth link kept; no spinner |
| F23 | every kind shows up as it should | decision-table | L3 | automated | `pi-provider-kinds` installed globally on the harness (real loader); harness env has no `KIND_*` vars | open Settings ▸ Providers | rows: `kind-lit-key` set up with count + Edit; `kind-env-key`, `kind-vars`, `kind-tmpl`, `kind-oauth-only`, `kind-oauth-key`, `kind-native-prompts`, `kind-media`, `kind-refreshing`, `kind-bare`, `kind-foo-api` "Not set up" + Needs setup; `kind-native-ambient` host guidance without button; `kind-cmd-key` sessions-only warning; `kind-openai` name-taken warning; `kind-esc-key` and `kind-leaky` set up (literal keys) |
| F24 | per kind: Needs setup opens the right pane | decision-table | L3 | automated | same install | Needs setup on each not-set-up kind | `kind-env-key` / `kind-bare` → API-key pane; `kind-oauth-key` / `kind-foo-api` → picker with two rows; `kind-oauth-only` → sign-in pane; `kind-native-prompts` → picker row "(API key)" opening its "Server URL" prompt |
| F25 | per kind: variables listed | EP | L3 | automated | same install | open `kind-vars` API-key pane | `VARS_TEAM`, `VARS_TIER` pre-listed; Save disabled with only variables |
| F26 | key + variables end to end | state-transition | L3 | automated | same install | `kind-vars`: key "k1" + `VARS_TEAM=a` + `VARS_TIER=r`, Save | row turns set up with model count; `GET …/credential` shows names, masked values; cleanup `DELETE` |
| F27 | OAuth sign-in end to end with every step | state-transition | L3 | automated | same install (`kind-oauth-only` login: select → optional text → progress → done, no network) | Needs setup → sign in, choose region, Continue empty, wait | select options, then text with optional hint and no spinner, then status line "Checking…", then row set up; `auth.json` holds `kind-oauth-only` |
| F28 | native prompts end to end | state-transition | L3 | automated | same install | `kind-native-prompts` API-key row: answer URL + key | row set up; credential `GET` lists `NP_URL` masked |
| F29 | JSON view end to end | EP | L3 | automated | same install | open JSON on `kind-tmpl` and on `kind-leaky` | `kind-tmpl`: `$TMPL_KEY` shown, `Authorization` masked, no `sk-x-` in the DOM; `kind-leaky`: none of `pw`, `abc`, `sk-leak-1`, `s3cr3t` in the DOM, base URL without credentials |
| F30 | built-in sign-in keeps working | state | L3 | automated | harness seeded Anthropic OAuth row (existing e2e provider flow) | start Anthropic add flow | `dialog-flow-waiting` root present; auth link shown; no spinner on a prompt step (existing `redesign-provider-add-flow` assertions updated) |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | credential write: bounded refresh | fault-injection (delay) | L1 | automated | runtime `refresh` stubbed to never settle | `PUT …/credential {key:"k1"}` | answers within 5.5 s with success; credential stored; refresh called with `allowNetwork: false` |
| X2 | credential write: owner changed mid-write | fault-injection (abort) | L1 | automated | `appliedOwner` flips to another package after the gate, before the write | `PUT` | error answer; `auth.json` unchanged |
| X3 | credential write: storage failure | fault-injection (abort) | L1 | automated | `auth.json` writer throws corrupt/lock error | `PUT` and `DELETE` | refusal body `{ code, message }` (not "Internal Server Error"); audit outcome `write_failed` |
| X4 | credential write: audit | EP | L1 | automated | PUT success and refusal | `PUT` | one audit line per call with event, provider, outcome and request actor fields; no key / variable value in the line |
| X5 | registration route: MCP | EP | L1 | automated | MCP manifest / denylist | build MCP tool list | `…/registration` and `…/credential` absent from MCP tools |
| X6 | sign-in write: bounded refresh | fault-injection (delay) | L1 | automated | runtime `refresh` never settles | package sign-in completes | flow reaches `complete` within 5.5 s; credential stored |
| X7 | dashboard-owned registrations (model-proxy report) | — | — | manual-only | Docker harness with model proxy configured | spike task 1.1 | finding recorded in design D8 (reproduced source, or not reproduced) [judgment: diagnosis, not a pass/fail signal] |

---

## Coverage summary

- Requirements covered: 17/17 changed or added requirements (package-provider-loading 2, provider-auth-ui 7,
  provider-add-flow 2, provider-auth-server 4, plugin-oauth-flow 1, landing-page-onboarding 1)
- Scenarios by class: edge 52 · perf 0 · frontend 30 · error 7
- Scenarios by level: L1 80 · L2 0 · L3 8 · manual 1
- Scenarios by disposition: automated 88 · manual-only 1
- Every fake registration kind K1–K19 has at least one L1 row; every kind installable on the harness appears in F23
  (K3 needs a server env var and K19 needs timing control, so both are L1 only).

## New infra needed

- `packages/server/src/test-support/fake-provider-registrations.ts` (fixture table, D9).
- `tests/e2e/fixtures/pi-provider-kinds/` (fixture package, D9). No new harness or level.
