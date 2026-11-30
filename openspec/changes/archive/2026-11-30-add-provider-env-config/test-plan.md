# Test Plan — add-provider-env-config

Stage: design   Generated: 2026-11-30

Gate questions answered in mock review (frames 6–7 + chat): gcloud login without a project → one Project input;
no AWS profiles → AWS-profile method hidden, Host login else API key preselected; key check pending at 12 s →
dialog closes as saved; **no performance test** (the 2 s per-check timeout bounds the status call).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | API key CRUD (env patch) | decision-table | L1 | automated | stored `google-vertex` `{ key:"k1", env:{ GOOGLE_CLOUD_PROJECT:"p" } }` | PUT `{ key:"k2" }` | auth.json holds `key:"k2"` and `env.GOOGLE_CLOUD_PROJECT:"p"` |
| E2 | API key CRUD (env patch) | decision-table | L1 | automated | stored `{ key:"k1", env:{ A:"1" } }` | PUT `{ key:null }` | entry has no `key`, `env.A:"1"` kept |
| E3 | API key CRUD (env patch) | decision-table | L1 | automated | no `google-vertex` entry | PUT `{ key:null }` | 400 `provider_auth.nothing_to_save`, auth.json byte-identical |
| E4 | API key CRUD (env patch) | decision-table | L1 | automated | stored `env:{ A:"1" }` | PUT `{ env:{ set:{ B:"2" } } }` then PUT `{ env:{ set:{ C:"3" } } }` | env holds A, B, C |
| E5 | API key CRUD (env patch) | decision-table | L1 | automated | stored `env:{ A:"1" }` | PUT `{ env:{ remove:["Z"] , set:{ B:"2" } } }` | 200, env `{ A, B }` (unstored remove is a no-op) |
| E6 | API key CRUD (env patch) | decision-table | L1 | automated | any | PUT `{ env:{ set:{ A:"1" }, remove:["A"] } }` | 400 `provider_auth.env_patch_conflict` |
| E7 | API key CRUD (reference) | decision-table | L1 | automated | stored `{ key:"$TOKEN", env:{ TOKEN:"x" } }` | PUT `{ env:{ remove:["TOKEN"] } }` | 400 `provider_auth.env_key_reference` |
| E8 | API key CRUD (reference) | decision-table | L1 | automated | stored `{ key:"$TOKEN", env:{ TOKEN:"x" } }` | PUT `{ key:"plain", env:{ remove:["TOKEN"] } }` | 200, `TOKEN` removed (checked against post-request key) |
| E9 | Variable names are validated | EP | L1 | automated | names `node_options`, `__proto__`, `1BAD`, value `1` (number) | PUT set each | 400 with `env_name_reserved` / `env_name_invalid` / `env_name_invalid` / `env_value_invalid`; auth.json unchanged |
| E10 | Variable names are validated | EP | L1 | automated | `PI_CACHE_RETENTION`, `https_proxy` for `openai` | PUT set | 200 |
| E11 | Variable count and size | BVA | L1 | automated | 63 / 64 stored vars; name 128 / 129 chars; value 8192 / 8193 chars | PUT set one more / set long | 64th accepted, 65th → `env_too_many`; 129-char name and 8193-char value → `env_value_too_long` |
| E12 | Secret values never leave the server | EP | L1 | automated | stored `AWS_SECRET_ACCESS_KEY`, `MY_TOKEN` (uncatalogued), `HTTPS_PROXY:"http://ops:pw@p:3128"`, `GOOGLE_CLOUD_LOCATION:"eu"` | GET status | first three `secret:true` without value; location value `eu`; audit log has names only |
| E13 | Secret classification is checked | decision-table | L1 | automated | catalogue with `AWS_BEARER_TOKEN_BEDROCK` as `text`; `ANTHROPIC_IDENTITY_TOKEN_FILE` as `file` | run drift test item 4 | fails naming `AWS_BEARER_TOKEN_BEDROCK`; `file` field not flagged |
| E14 | Catalogue matches installed pi | EP | L1 | automated | catalogue minus `CLOUDFLARE_GATEWAY_ID`; plus a bogus `FOO_GONE` | run drift test | fails naming `providers/cloudflare-auth.js` and `FOO_GONE` |
| E15 | Catalogue matches installed pi | decision-table | L1 | automated | Vertex api-key method `envPassthrough:true` (wrong) | drift test item 3, fake `env()` empty | fails naming `google-vertex` / `api-key` |
| E16 | Catalogue methods match pi's logins | EP | L1 | automated | Bedrock catalogue missing `credential-chain` mapping | drift test item 2 | fails naming `amazon-bedrock` and the option id |
| E17 | Provider settings catalogue | EP | L1 | automated | catalogue | read `anthropic` federation | 3 required + `ANTHROPIC_WORKSPACE_ID` / `ANTHROPIC_SERVICE_ACCOUNT_ID` optional; Vertex location `select` default `global` |
| E18 | Missing fields are explained | decision-table | L1 | automated | Vertex env `{ PROJECT, CREDENTIALS }`, no key, readiness `false` | build status | `method:"service-account"`, `missing:["GOOGLE_CLOUD_LOCATION"]` |
| E19 | Stored settings in status | EP | L1 | automated | `{ "amazon-bedrock": { type:"api_key" } }`; `{ "acme-llm": { type:"api_key", key:"sk-1" } }` | GET status, DELETE bedrock | both rows `source:"stored"`; DELETE removes bedrock |
| E20 | Readiness is pi's verdict | EP | L1 | automated | stored `anthropic` api-key credential, row id `anthropic-api` | compute readiness | `checkAuth` called with `anthropic` |
| E21 | Host detection | EP | L1 | automated | fixture HOME: authorized_user ADC with `quota_project_id:"rackinspect-prod"`, active config `core/account` | detect `google-vertex` | `{ adc:{ project:"rackinspect-prod" } }`, no account, `suggested:"adc"` |
| E22 | Host detection | EP | L1 | automated | ADC with no `quota_project_id`, active config (`CLOUDSDK_ACTIVE_CONFIG_NAME=work`) `core/project:"p2"` | detect | project `p2` |
| E23 | Host detection | EP | L1 | automated | `~/.aws/config` `[profile rackinspect] region=eu-central-1`, `[default]`; credentials `[ci] aws_secret_access_key=PLANTED` | detect `amazon-bedrock` | profiles `rackinspect`(eu-central-1), `default`, `ci`(no region); response string contains no `PLANTED` |
| E24 | Host detection | EP | L1 | automated | no AWS files, no AWS env | detect `amazon-bedrock` | `profiles:[]`, `suggested:"bearer"` |
| E25 | Host detection | BVA | L1 | automated | AWS config 64 KiB / 64 KiB + 1; malformed INI | detect | ≤64 KiB parsed; larger and malformed → no profiles, no error |
| E26 | Key-file inspection | EP | L1 | automated | service-account JSON; JSON with `type:"authorized_user"`; non-JSON; 64 KiB + 1; missing path; a directory | GET key-file each | `{ok:true,project,account}` without `private_key`; `not_service_account` ×2; `too_large`; `not_found`; `unreadable` |
| E27 | Settings form | decision-table | L1 | automated | `ProviderEnvFields` Vertex key-file method, key-file answer `rackinspect-prod` | select file, Add | patch sets `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT:"rackinspect-prod"`, `GOOGLE_CLOUD_LOCATION:"global"`; no `key` |
| E28 | Settings form | decision-table | L1 | automated | Vertex row with stored key | choose key-file method, select file, Save | patch has `key:null` and key-file variables |
| E29 | Settings form | EP | L1 | automated | Bedrock row with stored `AWS_SECRET_ACCESS_KEY` | change region only, Save | patch sets only `AWS_REGION` |
| E30 | Settings form | EP | L1 | automated | each method with its required input empty | render | Add disabled, no fetch issued |
| E31 | Values come from the host | decision-table | L1 | automated | detect: ADC with project / ADC without project / none | open Add Vertex | gcloud preselected + `SettingsFacts` project / one Project input, Add disabled until filled / key file preselected |
| E32 | Values come from the host | decision-table | L1 | automated | detect: profiles / no profiles + chain / nothing | open Add Bedrock | profile dropdown with regions / method list lacks AWS profile, Host login preselected / API key preselected |
| E33 | Advanced variables | EP | L1 | automated | row with secret `MY_TOKEN`, Vertex API-key method | open Advanced; save untouched; edit line; delete line | masked line shown; patch omits / sets / removes `MY_TOKEN`; no Advanced on Vertex API-key method |
| E34 | Settings form (no names) | EP | L1 | automated | every catalogued method | render pane collapsed | no element text matches a catalogued variable name |
| E35 | Directory browse API | EP | L1 | automated | dir with `vertex-sa.json`, `.config`, symlink `key.json → ../real.json` | GET `files=1`, `hidden=1`, default | files with `isFile:true` (symlink included); hidden only with flag; default listing has no file |
| E36 | Directory browse API | BVA | L1 | automated | 300 `.log` + 1 `.JSON`; 250 subdirs + 1 `.json` | `files=1&ext=json` | `.JSON` listed (case-insensitive, no dot); file listed despite 250 dirs (own cap) |
| E37 | Directory browse API | decision-table | L1 | automated | non-local request, `$HOME` with `.ssh`, `.pi`, `.config/gh`, symlink `innocent → ~/.ssh` | list `hidden=1`; list default | `.ssh`, `.pi`, `innocent`, `gh` absent with flag; default listing unchanged vs today |
| E38 | PathPicker component | state-transition | L1 | automated | `PathPickerDialog mode="file" accept=[".json"]` | pick file; type a directory path; directory mode | commits verified file; directory refused in file mode; directory mode sends no `files=1` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Vertex key check after a save | state-convergence | L1 | automated | status fixture `keyCheck` pending → failed(401) | save key in Add pane | pane polls ≤1 s, converges to `SettingsNotice` with bind-or-Gemini guidance; row shows one-line warning text, no pill |
| F2 | Vertex key check after a save | state-convergence | L1 | automated | status `keyCheck` stays pending | save key, advance fake timers 12 s | dialog closed; no more status polls; row later shows result when fixture flips |
| F3 | Row summary | state-transition | L1 | automated | rows `piReady:false` + missing / `keyCheck.failed` / `piReady:true` | render section | warning text present / present / absent; `credential rows carry no health pill` assertion still passes |
| F4 | gcloud login missing → Check again | state-transition | L1 | automated | detect none, then ADC present | click Check again | second detect call; pane switches to `SettingsFacts`; Add enabled |
| F5 | API key entry (end to end) | state-transition | L3 | automated | docker harness, fixture key file at `/run/secrets/vertex-sa.json` | Settings → Providers → Add → Google Vertex AI → Key file → type path → Add provider | row "Google Vertex AI" listed; auth.json env has three Vertex variables |
| F6 | API key entry (end to end) | state-transition | L3 | automated | harness with no AWS files | Add → Amazon Bedrock | method dropdown lacks "AWS profile"; "API key" selected |
| F7 | UI composition | visual/subjective | — | manual-only | built Add pane vs approved mock frames 1–7 | human compares in Base dark, Base light, one non-base palette | [judgment: matches the mock, no clutter] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Vertex key check after a save | fault-injection (abort) | L1 | automated | stub fetch → 401 "API keys are not supported…" | PUT Vertex key | PUT resolves before fetch; key stored; row `keyCheck:{state:"failed",status:401}`; logs contain no key |
| X2 | Vertex key check after a save | fault-injection (delay) | L1 | automated | stub fetch never resolves | PUT, advance 10 s | `keyCheck.failed` with timeout message; key stored |
| X3 | Vertex key check after a save | EP | L1 | automated | stub fetch → 200; → 404 | PUT | `keyCheck.ok` both |
| X4 | Vertex key check after a save | fault-injection | L1 | automated | stub fetch → 302 to another host | PUT | redirect not followed (`redirect:"manual"`); counted ok/failed by status only; no second request |
| X5 | Vertex key check after a save | state-transition | L1 | automated | save A (slow check) then save B (fast check); DELETE | sequence | B's result kept when A resolves late; DELETE clears keyCheck |
| X6 | Readiness is pi's verdict | fault-injection (delay) | L1 | automated | `checkAuth` hangs for one row | GET status | response within ~2 s; that row has no `piReady`; others have it |
| X7 | Readiness is pi's verdict | fault-injection (abort) | L1 | automated | `checkAuth` throws | GET status | 200; row without `piReady` |
| X8 | API key CRUD | fault-injection | L1 | automated | corrupt un-backed-up auth.json; stored OAuth under same key | env-only PUT | corrupt refusal unchanged; 409 `credential_type_conflict` |
| X9 | Key-file inspection | EP | L1 | automated | non-local request, path outside roots; symlink inside a root → file outside | GET key-file | `key_file_outside_roots`; `fs.readFile` never called |
| X10 | Host detection / key-file tiers | EP | L1 | automated | caller below credential-write tier | GET detect, GET key-file | refused like the PUT (route-tiers entries present) |
| X11 | Refused env write is surfaced | fault-injection | L1 | automated | server 400 `env_name_reserved` for `NODE_OPTIONS` | Save from Advanced | translated message next to the variable; not reported as saved |
| X12 | Vertex key check (real Google) | live | — | manual-only | real unbound key and real bound key | save each in the built UI | [judgment: Google's real 401 text shown with the guidance; bound key shows nothing] |

---

## Coverage summary

- Requirements covered: 22/22 (every requirement in the four deltas has ≥1 row)
- Scenarios by class: edge 38 · perf 0 (decided: no perf test) · frontend 7 · error 12
- Scenarios by level: L1 53 · L2 0 · L3 2
- Scenarios by disposition: automated 55 · manual-only 2

## New infra needed

- none (fixture HOME directories for detection reuse the temp-dir pattern of `browse-roots.test.ts`; L3 reuses the
  docker harness and `tests/e2e/redesign-provider-add-flow.spec.ts`).
