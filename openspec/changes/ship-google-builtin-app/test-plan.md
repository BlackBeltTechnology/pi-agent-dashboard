# Test Plan — ship-google-builtin-app

Stage: design   Generated: 2026-12-15

No clarification gaps: every Triple below fills from proposal.md, design.md D1-D8 and the spec deltas.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | google-connect "Built-in pi-dashboard.dev app" / Placeholder client rejected | EP (valid/invalid partitions) | L1 | automated | guard fed `{ clientId: "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com", clientSecret: "GOCSPX-Abcdefghijklmnopqrstuvwx" }`, then ids `"TODO_LOCAL_CLIENT_ID"`, `"123456789012-placeholder.apps.googleusercontent.com"`, `"abc-x.apps.googleusercontent.com"`, secret `"TODO_SECRET_xxxxxxxxxxxxx"`, secret of 19 chars | run the `BUILT_IN` shape check | first accepted; each of the five others rejected with a message naming the failing field |
| E2 | google-connect "Built-in pi-dashboard.dev app" / shipped constants | EP | L1 | automated | the real `BUILT_IN` export of `default-clients.ts` | `npm test` | passes while both are `null`; fails if either holds a non-real-shaped value |
| E3 | google-connect / Remote client without local client rejected | decision-table (local × remote ∈ {null, set}) | L1 | automated | 4 combos: null/null, set/null, set/set, null/set | guard | null/null, set/null, set/set accepted; null/set rejected with "remote requires local" |
| E4 | google-connect / Local and remote from the same project rejected | BVA (same vs different prefix) | L1 | automated | local `111111111111-a….apps.googleusercontent.com`, remote `111111111111-b…` then remote `222222222222-b…` | guard | same prefix rejected naming "distinct projects"; different prefix accepted |
| E5 | google-connect "Built-in app client per browser" / No switch to an unshipped return page | decision-table (switchTo inputs) | L1 | automated | `availability()` for a local browser over combos: remote null / remote set; `PI_GOOGLE_REMOTE_RETURN` on/off; dashboard base `http://localhost:8000` / `https://dash.example.com` | read state | `switchTo === "builtin-remote"` only for remote set + switch on + `https://dash.example.com`; absent in the other 7 combos; remote browser never gets `switchTo` |
| E6 | google-connect / No switch without a public dashboard address | BVA (loopback forms) | L1 | automated | both clients set, switch on; base `http://localhost:8000`, `http://127.0.0.1:8000`, `http://[::1]:8000`, `https://abc.trycloudflare.com` | `availability()` | `switchTo` absent for the three loopback bases, present for the tunnel base |
| E7 | google-connect / Gmail-only sign-in offers no switch | decision-table (picks) | L1 | automated | ConnectDialog waiting on `builtin` with `switchTo` set; picks `[gmail]`, `[gmail, calendar]` | render the waiting stage | `google-switch-path` absent for `[gmail]`; present for `[gmail, calendar]` |
| E8 | google-connect / Switch to the return page drops Gmail | state-transition (waiting → choose) | L1 | automated | ConnectDialog waiting on `builtin` with picks Gmail, Calendar, Drive and `switchTo` set; `POST /accounts` mocked | click `google-switch-path`, then `google-continue` | dialog back in choose stage; Gmail checkbox unchecked + disabled; return-path disclosure line and "can't add Gmail later" line visible; the POST body has `client: "builtin-remote"` and products `{calendar, drive}` only |
| E9 | google-connect / switch back | state-transition (return path → local) | L1 | automated | ConnectDialog waiting on `builtin-remote` in a local browser | render | "Use this computer's sign-in instead" offered; "Use the pi-dashboard.dev return page instead" not offered |
| E10 | google-connect / Workspace block shows the id of the path used | EP | L1 | automated | state with local id `111…-a` and remote id `222…-b`; sign-in on `builtin-remote` ends `admin_policy_enforced` | render the error stage | `google-block-client-id` shows `222…-b` |
| E11 | google-connect "Server enforces disclosure acceptance" / remote acceptance | decision-table (browser × remote available) | L1 | automated | `PUT /api/plugins/google/disclosure` from local / remote browser × remote client null / set × `PI_GOOGLE_REMOTE_RETURN` on / off | request | local: 200 always; remote: 200 only with remote set + switch on, else 403 `origin_denied`; stored acceptance carries `browser: "local"` / `"remote"`; log `[google] disclosure accepted version=1 browser=remote` |
| E12 | google-connect disclosure / legacy acceptance | EP (missing field) | L1 | automated | stored acceptance `{ version: 1, at: … }` without `browser` | read state | treated as accepted, `browser` reads `"local"` |
| E13 | google-connect disclosure / store full | fault (store error) | L1 | automated | store at `too_many_keys` | `PUT /disclosure` | 409 `{ error: "too_many_keys" }`, not 500 |
| E14 | google-connect / disclosure text | EP | L1 | automated | `disclosure_required` refusal | render `errorText` for it | text is "Accept the data-use notice to continue" (no "dashboard's own computer") in en; zh-CN and hu keys exist (`npm run i18n:parity` passes) |
| E15 | google-drive-tools "Drive file picking" / No picker shipped | EP | L1 | automated | `PICKER_SHIPPED = false`, built-in account with Drive "files", fake lease lane counting calls | call `gdrive_pick` | rejects with `picker_unavailable` whose text says only files the agent created are visible; `ctx.ui.input` never called; lease lane call count 0 |
| E16 | google-drive-tools / picker token refused | EP | L1 | automated | `PICKER_SHIPPED = false`, local browser, built-in account with Drive | `POST /api/plugins/google/picker-token` | 403 `{ error: "picker_unavailable" }`; `leaseToken` not called |
| E17 | google-drive-tools / texts do not promise picking | EP | L1 | automated | `PICKER_SHIPPED = false` | read the `gdrive_pick` and `gdrive_search` descriptions, `LEVEL_NOTE`, the `drive.files` label and the AccountCard Drive note | none contains "pick" as a promise of picking now; label is "Files the agent creates"; descriptions say picking comes later |
| E18 | google-drive-tools / User picks a spreadsheet (picker shipped) | EP | L1 | automated | existing `gdrive.test.ts` picking cases with `PICKER_SHIPPED = true` | run them | they pass unchanged |
| E19 | marketing-site "Published policy pages carry no placeholders" / placeholder left | EP | L1 | automated | temp copy of `site/` with `[[YYYY-MM-DD]]` in `privacy.html` | `node site/build.mjs --strict` | exit ≠ 0, stderr names `privacy.html`; nothing written to `dist/` |
| E20 | marketing-site / local build with a draft policy | EP | L1 | automated | same temp copy | `node site/build.mjs` (no flag) | exit 0 with a warning naming `privacy.html` |
| E21 | marketing-site / scope of the strict check | EP | L1 | automated | temp copy with clean policy pages and a JS literal `[[1,2]]` inside `index.html` | `node site/build.mjs --strict` | exit 0 |
| E22 | marketing-site / deploy uses strict | EP | L1 | automated | `.github/workflows/deploy-site.yml` | parse the build step | the build command includes `--strict` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | google-connect "Google rejects the built-in client" / disabled at Google | fault-injection (abort: token endpoint 401 JSON `{"error":"invalid_client"}`) | L1 | automated | fake token endpoint for a built-in account | lease request with an expired access token | lease fails `client_rejected: …organisation sign-in…`; log line `[google] refresh client=builtin result=client_rejected`; log contains no token/secret; account status stays `ok` |
| X2 | same | fault-injection (abort variants) | L1 | automated | 400 `{"error":"deleted_client"}`; 401 `{"error":"disabled_client"}`; 401 with `WWW-Authenticate: Basic realm="x"` + body `{"error":"invalid_client"}`; 401 with `WWW-Authenticate: Bearer error="invalid_client"` | lease request | all four → `client_rejected` |
| X3 | google-connect / Operator switch keeps its code | fault (switch off) | L1 | automated | `PI_GOOGLE_DEFAULT_CLIENTS=off`, built-in account | lease request | `default_client_unavailable`, no call to the token endpoint |
| X4 | google-connect / Own client keeps its texts | fault-injection (abort) | L1 | automated | own-client account, token endpoint 401 `{"error":"invalid_client"}` | lease request | `refresh_failed` with today's message and log `result=refresh_failed` |
| X5 | google-connect "Rejected built-in code exchange ends the sign-in" | fault-injection (abort at exchange) | L1 | automated | built-in sign-in; fake token endpoint answers the code exchange 401 `{"error":"invalid_client"}` | deliver the callback | flow ends with code `client_rejected`; dialog error text "pi-dashboard.dev sign-in is not available" + `google-setup-org` button; no "Download its JSON again" text; sign-in log `result=client_rejected` |
| X6 | google-connect "Rejected built-in sign-in can be reported" | state-transition (waiting → reported) | L1 | automated | ConnectDialog waiting on `builtin` | pick the report option "Google says this app is disabled or unknown" | error stage shows the built-in-unavailable text + `google-setup-org`; flow cancel called once |
| X7 | google-connect / Own-client sign-in has no such option | EP | L1 | automated | ConnectDialog waiting on `own:bb` | render the report list | no `google-report-client_rejected` button; the four existing report buttons present |
| X8 | gmail-plugin "Google Connect refusals reach Gmail tools as Gmail errors" / client rejected | EP (code mapping) | L1 | automated | google lease lane answers `client_rejected: Google disabled the pi-dashboard.dev sign-in; set up organisation sign-in in Settings → Google accounts` | `gmail_search` for a built-in account | tool error code `no_client`, message contains "organisation sign-in" |
| X9 | gmail-plugin / unavailable keeps old text | EP | L1 | automated | lane answers `default_client_unavailable: …` | `gmail_search` | `no_client: the Gmail OAuth client is not configured` (unchanged) |
| X10 | google-connect "Server enforces disclosure acceptance" / Tunnel-only dashboard accepts the disclosure | fault (no local browser) + state convergence | L3 | automated | docker harness with the fake-Google override and `PI_E2E_GOOGLE_BUILTIN=1` (both built-in clients), disclosure not accepted, page opened from the host (remote browser), tunnel-style public base configured | Settings → Google accounts → Connect → Continue with Google | `PUT /disclosure` 200; state shows `disclosure.accepted: true`; the sign-in starts on the return path (waiting stage names pi-dashboard.dev); no shell into the container needed |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | google-connect "Built-in app shipped" | state-transition | L1 | automated | state `builtin.available: true, ref: "builtin"`, no own clients, no accounts, disclosure not accepted | open the connect dialog | `google-continue` enabled with label "Continue with Google"; `google-disclosure` shown; no `google-no-client` notice |
| F2 | google-connect "Built-in app not shipped" | state-transition | L1 | automated | state `builtin.available: false`, no own clients | open the connect dialog | `google-no-client` notice + `google-setup-org` button; no `google-continue` |
| F3 | proposal "Legal pages" (live site) | visual/subjective | — | manual-only | `https://pi-dashboard.dev/privacy.html`, `/terms.html` after republish | a human reads them | [judgment: text matches the legal review, §2/§5/§6 corrected, no `[[` visible] |
| F4 | proposal "Ship constants" (release checklist 7.1) | external verification | — | manual-only | Google Cloud console for `pi-dashboard` and `pi-dashboard-remote` | a human checks before setting the constants | [judgment: both In production; Desktop id → `local`, Web id → `remote`; redirect URI and scopes match the verified consent screens] |
| F5 | google-connect "Built-in app shipped" (real Google) | end-to-end with real Google | — | manual-only | release build with the real constants, a fresh Google account | Connect a Google account on localhost with no own client; then through a tunnel | [judgment: sign-in completes on both paths; consent screen shows the verified pi-dashboard branding without the unverified-app warning] |

## Coverage summary

- Requirements covered: 9/9 delta requirements (google-connect ×6, google-drive-tools ×1, marketing-site ×1, gmail-plugin ×1)
- Scenarios by class: edge 22 · perf 0 · frontend 5 · error 10
- Scenarios by level: L1 33 · L2 0 · L3 1 · — 3
- Scenarios by disposition: automated 34 · manual-only 3

## New infra needed

- none (`site/` build is driven from an L1 test in an existing package, as `packages/shared/src/__tests__/site-seo-contract.test.ts` already does; L3 uses the existing fake-Google override `PI_E2E_GOOGLE_BUILTIN=1`)
