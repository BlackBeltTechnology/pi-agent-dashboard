# Tasks

## 0. External prerequisites (operator, blocking) — kit: `openspec/changes/archive/2026-11-24-add-google-connect/google-verification/README.md` (archived history; maintain submitted texts outside it)

- [ ] 0.1 Phase 0 — Cloud Identity on `pi-dashboard.dev`, GCP org with ≥2 Owners, `support@pi-dashboard.dev`, Search Console domain property
- [x] 0.2 Phase 1 — GCP projects `pi-dashboard` (Desktop client; Gmail + Calendar + `drive.file` + Docs/Sheets/Slides/Tasks/Contacts scopes, never `drive.readonly`/`drive`) and `pi-dashboard-remote` (Web client, redirect `https://pi-dashboard.dev/oauth/return.html`, no JS origins, no restricted scopes); enable on `pi-dashboard` Gmail, Calendar, Drive, Docs, Sheets, Slides, Tasks, People APIs and on `pi-dashboard-remote` the same minus Gmail (the kit's API bullet is stale); no Picker API key yet (`add-google-drive-picker`); branding; Audience=Testing
- [x] 0.3 Legal review of the privacy policy and terms (entity, dates, analytics, GDPR/CCPA, licence, liability, governing law); keep the submitted texts in the operator's verification folder, not in the archived kit — approved as is by the operator 2026-12-16 (no external counsel)
- [x] 0.3b Phase 2 — homepage Limited Use block + policy links on `pi-dashboard.dev`, reachable without login
- [ ] 0.4 Phase 3 — brand verification approved
- [ ] 0.5 Phase 4 — demo video (unlisted) + scope justifications submitted (no file-picker claims, no `drive.readonly`/`drive` justifications); restricted-scope review approved (`pi-dashboard`); sensitive review approved (`pi-dashboard-remote`)
- [ ] 0.6 Phase 5 — CASA LOA, only if Google requires it
- [ ] 0.7 Phase 6 — Audience → In production for each approved project

## 1. Legal pages (D8) — one commit, after 0.3

- [x] 1.1 Put the reviewed text into `site/privacy.html` and `site/terms.html`; qualify §2 Drive scopes, correct §5 (Settings → Google accounts → Disconnect, optional removal at Google) and §6 (assessment only if Google requires it)
- [x] 1.2 In the same commit: `site/build.mjs --strict` fails on a `[[…]]` placeholder in `privacy.html` / `terms.html` only; plain build keeps warning; `.github/workflows/deploy-site.yml` runs the strict build; republish and confirm the live pages
- [x] 1.3 L1 test `packages/shared/src/__tests__/site-legal-placeholders.test.ts` (exemplar `packages/shared/src/__tests__/site-seo-contract.test.ts`): temp `site/` copy with `[[YYYY-MM-DD]]` in `privacy.html` · `node site/build.mjs --strict` · exit ≠ 0, stderr names `privacy.html`, nothing in `dist/` (test-plan #E19)
- [x] 1.4 L1 test (same file): same temp copy · `node site/build.mjs` without flag · exit 0 with a warning naming `privacy.html` (test-plan #E20)
- [x] 1.5 L1 test (same file): clean policy pages + JS literal `[[1,2]]` in `index.html` · `node site/build.mjs --strict` · exit 0 (test-plan #E21)
- [x] 1.6 L1 test (same file): `.github/workflows/deploy-site.yml` · parse the build step · command includes `--strict` (test-plan #E22)
- [x] 1.7 Manual: read the republished `https://pi-dashboard.dev/privacy.html` and `/terms.html` — text matches the legal review, §2/§5/§6 corrected, no `[[` (test-plan: manual-only, #F3)

## 2. Release guard and built-in offer (D2, D3)

- [x] 2.1 `BUILT_IN` guard test: `null` or real-shaped client (id regex, no placeholder marker in id or secret, secret ≥ 20 chars); `remote` ⇒ `local`; distinct project prefixes
- [x] 2.2 L1 test `packages/google-plugin/src/shared/__tests__/default-clients.test.ts` (exemplar `packages/google-plugin/src/shared/__tests__/shared.test.ts`): guard fed one real-shaped client and five bad ones (`TODO_LOCAL_CLIENT_ID`, `123456789012-placeholder…`, `abc-x…`, secret `TODO_SECRET_xxxxxxxxxxxxx`, 19-char secret) · run the check · first accepted, others rejected naming the field (test-plan #E1)
- [x] 2.3 L1 test (same file): the real `BUILT_IN` export · `npm test` · passes while `null`, fails on a non-real-shaped value (test-plan #E2)
- [x] 2.4 L1 test (same file): local × remote ∈ {null, set} · guard · only null/set rejected with "remote requires local" (test-plan #E3)
- [x] 2.5 L1 test (same file): same vs different numeric project prefix · guard · same rejected naming "distinct projects", different accepted (test-plan #E4)
- [x] 2.6 L1 test in `packages/google-plugin/src/client/__tests__/connect-dialog.test.tsx` (exemplar: that file): state `builtin.available: true`, no own clients, disclosure not accepted · open the connect dialog · `google-continue` "Continue with Google" enabled, `google-disclosure` shown, no `google-no-client` (test-plan #F1)
- [x] 2.7 L1 test (same file): state `builtin.available: false`, no own clients · open the dialog · `google-no-client` + `google-setup-org`, no `google-continue` (test-plan #F2)

## 3. Remote disclosure acceptance (D4)

- [x] 3.1 `PUT /disclosure` accepts a remote browser when the built-in app is available to it (else `403 origin_denied`); store `browser` with the acceptance (missing = `"local"`); store errors via `sendStoreError`; log `disclosure accepted version=<n> browser=<local|remote>`
- [x] 3.2 `reqDisclosureRequired` text no longer says "on the dashboard's own computer" (`connect-errors.ts`, `i18n.ts` en/zh-CN/hu)
- [x] 3.3 L1 test in `packages/google-plugin/src/server/__tests__/routes.test.ts` (exemplar: that file): `PUT /disclosure` local/remote × remote client null/set × `PI_GOOGLE_REMOTE_RETURN` on/off · request · local 200; remote 200 only with remote set + on, else 403 `origin_denied`; stored `browser`; log `disclosure accepted version=1 browser=remote` (test-plan #E11)
- [x] 3.4 L1 test in `packages/google-plugin/src/server/__tests__/store.test.ts` (exemplar: that file): stored acceptance without `browser` · read state · accepted, `browser` = `"local"` (test-plan #E12)
- [x] 3.5 L1 test in `packages/google-plugin/src/server/__tests__/routes.test.ts`: store at `too_many_keys` · `PUT /disclosure` · 409 `too_many_keys`, not 500 (test-plan #E13)
- [x] 3.6 L1 test in `packages/google-plugin/src/client/__tests__/connect-dialog.test.tsx`: `disclosure_required` refusal · render its text · "Accept the data-use notice to continue", no "dashboard's own computer"; `npm run i18n:parity` passes (test-plan #E14)
- [x] 3.7 L3 test `tests/e2e/google-builtin-remote.spec.ts` (exemplar `tests/e2e/plugin-oauth-flow.spec.ts`): harness with fake-Google override + `PI_E2E_GOOGLE_BUILTIN=1`, disclosure not accepted, page from the host (remote), tunnel-style public base · Settings → Google accounts → Connect → Continue with Google · `PUT /disclosure` 200, state `disclosure.accepted: true`, waiting stage on the pi-dashboard.dev return path, no shell into the container (test-plan #X10)

## 4. Path switch (D5)

- [x] 4.1 `availability()` (`server/clients.ts`) reports `switchTo` (remote client shipped, switch on, non-loopback dashboard base) and the client id per available built-in path; `client/types.ts` mirrors it
- [x] 4.2 `ConnectDialog.tsx`: on a local built-in wait, offer the return page only with `switchTo` and a non-restricted pick; switching returns to the choose stage (return-page client, Gmail off and disabled, return-path disclosure line, "can't add Gmail later" line, i18n); Continue starts with fresh picks; keep "Use this computer's sign-in instead" on the return path; Workspace block uses the id of the path used
- [x] 4.3 L1 test in `packages/google-plugin/src/server/__tests__/clients.test.ts` (exemplar: that file): `availability()` local browser over remote null/set × switch on/off × base `http://localhost:8000`/`https://dash.example.com` · read state · `switchTo` only for set + on + public base; never for a remote browser (test-plan #E5)
- [x] 4.4 L1 test (same file): both set, switch on, bases `http://localhost:8000`, `http://127.0.0.1:8000`, `http://[::1]:8000`, `https://abc.trycloudflare.com` · `availability()` · `switchTo` only for the tunnel base (test-plan #E6)
- [x] 4.5 L1 test in `packages/google-plugin/src/client/__tests__/connect-dialog.test.tsx`: waiting on `builtin` with `switchTo`, picks `[gmail]` vs `[gmail, calendar]` · render · `google-switch-path` absent vs present (test-plan #E7)
- [x] 4.6 L1 test (same file): waiting on `builtin`, picks Gmail+Calendar+Drive, `POST /accounts` mocked · click `google-switch-path`, then `google-continue` · choose stage, Gmail unchecked+disabled, return-path disclosure + "can't add Gmail later" lines, POST body `client: "builtin-remote"` with `{calendar, drive}` only (test-plan #E8)
- [x] 4.7 L1 test (same file): waiting on `builtin-remote` in a local browser · render · "Use this computer's sign-in instead" offered, return-page switch not offered (test-plan #E9)
- [x] 4.8 L1 test (same file): local id `111…-a`, remote id `222…-b`, `builtin-remote` sign-in ends `admin_policy_enforced` · render error · `google-block-client-id` shows `222…-b` (test-plan #E10)

## 5. Google rejects the built-in client (D6)

- [x] 5.1 `lease.ts` + `shared/protocol.ts`: new refusal `client_rejected` for `invalid_client` / `deleted_client` / `disabled_client` on a built-in account, read from `ResponseBodyError`, the 401 challenge or the `err.response` JSON body; log `result=client_rejected`; own clients and `default_client_unavailable` cases unchanged
- [x] 5.2 `google-oauth.ts` code exchange: the same errors on a built-in sign-in end the flow with flow code `client_rejected` (`shared/flow-codes.ts`, `client/wizard.ts` `CODE_KEY`/`ERROR_EN`, `connect-errors.ts`, i18n) → built-in-unavailable text + "Set up organisation sign-in"
- [x] 5.3 `ConnectDialog.tsx`: report option "Google says this app is disabled or unknown" for built-in sign-ins only, showing the same text
- [x] 5.4 `packages/gmail-plugin/src/bridge/lease-client.ts`: `client_rejected` → `no_client` code with Google Connect's message; `default_client_unavailable` unchanged
- [x] 5.5 L1 test in `packages/google-plugin/src/server/__tests__/lease.test.ts` (exemplar: that file): built-in account, fake token endpoint 401 `{"error":"invalid_client"}` · lease with expired token · `client_rejected: …organisation sign-in…`, log `[google] refresh client=builtin result=client_rejected` without token/secret, status stays `ok` (test-plan #X1)
- [x] 5.6 L1 test (same file): 400 `deleted_client`; 401 `disabled_client`; 401 + `WWW-Authenticate: Basic realm="x"` + body `invalid_client`; 401 + `WWW-Authenticate: Bearer error="invalid_client"` · lease · all `client_rejected` (test-plan #X2)
- [x] 5.7 L1 test (same file): `PI_GOOGLE_DEFAULT_CLIENTS=off`, built-in account · lease · `default_client_unavailable`, no token-endpoint call (test-plan #X3)
- [x] 5.8 L1 test (same file): own-client account, 401 `invalid_client` · lease · `refresh_failed` with today's message and log (test-plan #X4)
- [x] 5.9 L1 test in `packages/google-plugin/src/server/__tests__/signin.test.ts` (exemplar: that file) + dialog render in `packages/google-plugin/src/client/__tests__/connect-dialog.test.tsx`: built-in sign-in, code exchange 401 `invalid_client` · deliver callback · flow code `client_rejected`, built-in-unavailable text + `google-setup-org`, no "Download its JSON again", log `result=client_rejected` (test-plan #X5)
- [x] 5.10 L1 test in `packages/google-plugin/src/client/__tests__/connect-dialog.test.tsx`: waiting on `builtin` · pick "Google says this app is disabled or unknown" · built-in-unavailable text + `google-setup-org`, flow cancel called once (test-plan #X6)
- [x] 5.11 L1 test (same file): waiting on `own:bb` · render report list · no `google-report-client_rejected`, the four existing report buttons present (test-plan #X7)
- [x] 5.12 L1 test in `packages/gmail-plugin/src/bridge/__tests__/google-delegation.test.ts` (exemplar: that file): lane answers `client_rejected: Google disabled the pi-dashboard.dev sign-in; …` · `gmail_search` · code `no_client`, message contains "organisation sign-in" (test-plan #X8)
- [x] 5.13 L1 test (same file): lane answers `default_client_unavailable: …` · `gmail_search` · `no_client: the Gmail OAuth client is not configured` unchanged (test-plan #X9)

## 6. `gdrive_pick` until the picker ships (D7)

- [x] 6.1 `PICKER_SHIPPED = false` in `shared/default-clients.ts`; the bridge checks it before opening the lease (`bridge/runtime.ts`), `gdrive_pick` fails at once with `picker_unavailable` (no prompt, no refresh); `/picker-token` → `403 picker_unavailable`
- [x] 6.2 "files" level label "Files the agent creates" (`client/products.ts`, i18n); `gdrive_pick` / `gdrive_search` descriptions, `LEVEL_NOTE` and the account card Drive note say picking comes later; picking tests in `gdrive.test.ts` run with the switch on
- [x] 6.3 L1 test in `packages/google-plugin/src/bridge/__tests__/gdrive.test.ts` (exemplar: that file): `PICKER_SHIPPED = false`, built-in Drive "files", lease lane counting calls · call `gdrive_pick` · `picker_unavailable` saying only agent-created files are visible, `ctx.ui.input` never called, lease calls 0 (test-plan #E15)
- [x] 6.4 L1 test in `packages/google-plugin/src/server/__tests__/routes.test.ts`: `PICKER_SHIPPED = false`, local browser, built-in Drive account · `POST /picker-token` · 403 `picker_unavailable`, `leaseToken` not called (test-plan #E16)
- [x] 6.5 L1 test in `packages/google-plugin/src/bridge/__tests__/gdrive.test.ts` + `packages/google-plugin/src/client/__tests__/accounts-page.test.tsx`: `PICKER_SHIPPED = false` · read `gdrive_pick`/`gdrive_search` descriptions, `LEVEL_NOTE`, `drive.files` label, AccountCard Drive note · no promise of picking now; label "Files the agent creates" (test-plan #E17)
- [x] 6.6 L1 test in `packages/google-plugin/src/bridge/__tests__/gdrive.test.ts`: existing picking cases with `PICKER_SHIPPED = true` · run · pass unchanged (test-plan #E18)

## 7. Ship constants (after 0.7)

- [ ] 7.1 Manual release checklist: both projects In production; Desktop id → `local`, Web id → `remote`; redirect URI and scopes match the verified consent screens (test-plan: manual-only, #F4)
- [ ] 7.2 Set `BUILT_IN.local` from project `pi-dashboard` (with or before `remote`); handle GitHub push protection for the committed secrets with the documented reason
- [ ] 7.3 Set `BUILT_IN.remote` from project `pi-dashboard-remote` (same or later release than 7.2)
- [ ] 7.4 Update the header comment in `default-clients.ts` (no longer "ships EMPTY")
- [ ] 7.5 Manual: release build with the real constants and a fresh Google account · connect on localhost with no own client, then through a tunnel · both complete with the verified pi-dashboard branding and no unverified-app warning (test-plan: manual-only, #F5)

## 8. Release

- [x] 8.1 CHANGELOG + release note
- [x] 8.2 Developer docs (DocScribe): `docs/google-plugin.md` (built-in shipped, refresh error table, `PUT /disclosure` remote + `browser`, log fields, `/picker-token` refusing)
- [x] 8.2b Durable decisions (DocScribe): promote design.md risks marked `(durable)` ("In production" and client type checked by hand; remote acceptance widens who can consent) into `docs/google-plugin.md`
- [x] 8.3 DOX rows: update the `AGENTS.md` rows of every changed source file (`packages/google-plugin/src/{server,shared,client,bridge}/AGENTS.md`, `packages/gmail-plugin/src/bridge/AGENTS.md`, `site/AGENTS.md` if present)
- [ ] 8.4 Post-launch monitoring per kit Phase 6 (consent metrics, quota, abuse)

## 9. User documentation

- [x] 9.1 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/google-connect-dialog.mdx`: built-in sign-in without an own client, data-use notice accepted from any computer when the built-in app is offered there, the return-page switch (Gmail off, can't be added later), "Google says this app is disabled or unknown"
- [x] 9.2 Update `packages/docs-site/src/content/docs/tools/connected-apps.mdx`: Google without an own OAuth client; Drive at "Files the agent creates" until file picking ships
- [x] 9.3 Re-record the `google-connect-dialog` capture target (`capture` / `capture:try` into `packages/docs-site/frames/`; never hand-edit frames) — re-captured 2026-12-16: both Google frames unchanged in content (harness has no built-in client), frames left as committed
- [x] 9.4 `docs/user-features.md` bullet (DocScribe) + `packages/docs-site/src/user-features-map.json` mapping for "connect Google without an own OAuth client"
- [x] 9.5 Run `pnpm --filter ./packages/docs-site build`, `check-frames`, `check-inventory`

