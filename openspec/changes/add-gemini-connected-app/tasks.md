# Tasks

## 1. Android platform spike

Blocked by: none

- [ ] 1.1 Build a throwaway Android 16 app with one `@AppFunctionDeclaration` function taking an optional String, a nullable String and an Int, and returning a String. Record in `packages/gemini-bridge-android/SPIKE.md`:
  - whether the library is stable or alpha (and the pinned version);
  - whether it uses `AppFunctionService` subclassing or KSP wiring;
  - KDoc-derived descriptions;
  - `adb shell cmd app_function list-app-functions` and invocation.

  Verify: SPIKE.md answers each item with the command output.
- [ ] 1.2 In the same spike, check:
  - Keystore AES-GCM with `setUnlockedDeviceRequired(true)` decrypting from a bound `AppFunctionService` with no activity;
  - key invalidation after the screen lock is removed;
  - network access under Doze and Battery Saver;
  - `clearPrimaryClip()` from the focused app.

  Verify: results recorded in SPIKE.md.
- [ ] 1.3 Once preview access exists, check with Gemini: an internal-track upload links and is invoked; plain-String results are read out; Gemini's call deadline versus 12 s; locked versus unlocked invocation; Hungarian prompts and the locale; camera or Lens QR decoding staying on the device. Verify: results recorded in SPIKE.md; any assumption that fails is raised as a design change before group 11 starts.

## 2. Voice-purpose issuance and persistence (server)

Blocked by: none

- [ ] 2.1 `packages/server/src/pairing/paired-devices.ts`:
  - `AddOptions.purpose` and the row gain `"voice"`; a voice row persists `purpose: "voice"`;
  - `PairedDeviceView` exposes `purpose`;
  - revoke holds it and restore returns it;
  - bridge rows are unchanged;
  - `verify` results carry the purpose.

  Verify: tests 2.4–2.7 pass.
- [ ] 2.2 `packages/server/src/routes/pairing-routes.ts` `POST /api/paired-devices`: accept `purpose: "voice"`; force tier `control`; refuse other tiers with `400`; the unknown-purpose message names `bridge` and `voice`. Verify: tests 2.4–2.6 pass.
- [ ] 2.3 `packages/server/src/auth/bearer-auth.ts` sets `principalPurpose` from the verify result. `packages/server/src/pairing/device-token-services.ts` returns `null` for voice rows. Verify: test 2.8 passes.
- [ ] 2.4 L1 test in `packages/server/src/__tests__/pairing-token-purpose.test.ts` (seam: `POST /api/paired-devices` via `fastify.inject`; exemplar: the same file's bridge-purpose cases). Voice mints control. Input: operator-authenticated inject on an admitted host. Trigger: `POST /api/paired-devices {"label":"pixel-gemini","purpose":"voice"}`. Observable: `200`; `data.device.tier === "control"`; `data.device.purpose === "voice"`; the token is non-empty and does not start with `pi_tls_` (test-plan #E1).
- [ ] 2.5 L1 test in `packages/server/src/__tests__/pairing-token-purpose.test.ts` (seam: `fastify.inject`; exemplar: the same file). Voice with another tier. Input: `{purpose:"voice", tier:"operate"}`, `{…, tier:"observe"}`, `{…, tier:"control"}`. Trigger: POST each. Observable: `400`, `400`, `200`; registry row count rises by exactly 1 (test-plan #E2).
- [ ] 2.6 L1 test in `packages/server/src/__tests__/pairing-token-purpose.test.ts` (seam: `fastify.inject`; exemplar: the same file's "unknown purpose" case). Input: `{label:"x", purpose:"foo"}`. Trigger: POST. Observable: `400`; the error mentions `bridge` and `voice`; no row created (test-plan #E3).
- [ ] 2.7 L1 test in `packages/server/src/__tests__/paired-devices-revoked.test.ts` (seam: real routes via `fastify.inject`; exemplar: the same file's revoke/restore cases). Input: a registry with one voice row on disk. Trigger: reload → revoke → restore → reload. Observable: after each step, the view from `GET /api/paired-devices` has `purpose:"voice"`; after restore, the voice bearer still gets `403 purpose_not_allowed` on `POST /api/session/spawn` (test-plan #E4).
- [ ] 2.8 L1 test in `packages/server/src/__tests__/pairing-token-purpose.test.ts` (seam: `host.verifyDeviceTokenTier` service; exemplar: `packages/server/src/__tests__/live-server-proxy.test.ts` for wiring the service). Input: one voice token and one control token. Trigger: `verifyDeviceTokenTier(token)`. Observable: voice → `null`; control → `{id, tier:"control"}` (test-plan #E12).

## 3. Voice confinement gate (server)

Blocked by: 2

- [ ] 3.1 `packages/shared`: `VOICE_ROADS` (the five voice roads plus the device's own pairing and `device-session` roads, as `{method, pattern}`), exported beside `ROUTE_TIERS`. Verify: test 3.6 covers every entry.
- [ ] 3.2 New `packages/server/src/auth/voice-purpose-gate.ts`: a global `onRequest` hook registered in `server.ts` right after `registerBearerAuth`. For `authVia === "device"` with purpose `voice`:
  - a route with config `operatorOnly` passes through;
  - any `(method, routeOptions.url)` not in `VOICE_ROADS`, or an unmatched path, gets `403 {success:false, error:"purpose_not_allowed"}`;
  - one log line `auth.purpose_refused {deviceId, method, route|unmatched, purpose}` is written.

  Mark every `operatorGuard` route in `pairing-routes.ts` with `config: { operatorOnly: true }`. Verify: tests 3.6–3.11 pass.
- [ ] 3.3 Voice `preHandler` on `POST /api/session/:id/prompt`: refuses `images`, `delivery`, and text whose first non-whitespace character is `!` or `/`, with `403 purpose_not_allowed`; nothing is forwarded. Verify: test 3.12 passes.
- [ ] 3.4 Voice `preHandler` on `POST /api/questions/:id/answer`: refuses types other than `select`, `confirm` and `input` with `403 purpose_not_allowed`. An unknown or invisible id keeps the route's `404`. Verify: test 3.13 passes.
- [ ] 3.5 Update `packages/server/src/auth/AGENTS.md` and `packages/server/src/routes/AGENTS.md` rows (DOX). Verify: `node scripts/dox-byte-gate.mjs` passes.
- [ ] 3.6 L1 test in `packages/server/src/__tests__/route-tier-gate.test.ts` (seam: real routes via `fastify.inject`, mcp plugin mounted; exemplar: the same file's tier-refusal decision table). Road table. Input: a voice bearer header on `GET /api/sessions`, `POST /api/session/spawn`, `POST /api/file/write`, `GET /api/paired-devices`, `GET /`, `GET /editor/x`, `GET /api/does-not-exist`, `POST /mcp` (tools/list), `GET /api/health`, `POST /api/pair/challenge`, `POST /api/pair/device-key`. Trigger: inject each. Observable:
  - sessions → `200`;
  - spawn, file/write, paired-devices, `/`, `/editor/x`, does-not-exist, `/mcp`, health → `403 {error:"purpose_not_allowed"}`;
  - pair roads → same status as an `observe` device bearer gets;
  - no spawn or write handler invoked (test-plan #E5).
- [ ] 3.7 L1 test in `packages/server/src/__tests__/route-tier-gate.test.ts` (seam: `fastify.inject`; exemplar: "Trusted-network bearer exempt only in legacy mode" case). Input: trust mode `legacy`, `trustedNetworks:["100.64.0.0/10"]`; a voice bearer from `100.83.251.119` and one from `127.0.0.1`. Trigger: `POST /api/session/s1/abort`; `POST /api/session/spawn`. Observable: both `403 purpose_not_allowed`; nothing forwarded (test-plan #E6).
- [ ] 3.8 L1 test in `packages/server/src/__tests__/paired-devices-revoked.test.ts` (seam: `fastify.inject`; exemplar: "Loopback device bearer cannot revoke" case). Input: a voice bearer from `127.0.0.1`; device `abc` active. Trigger: `DELETE /api/paired-devices/abc`. Observable: `401`; `abc` still active (test-plan #E7).
- [ ] 3.9 L1 test in `packages/server/src/__tests__/bearer-auth.test.ts` (seam: `fastify.inject`; exemplar: the same file's device-session exchange cases). Input: a voice bearer. Trigger: `POST /api/device-session`, then `POST /api/session/spawn` with only the returned cookie. Observable: `Set-Cookie` with the device cookie; then `403 purpose_not_allowed` (test-plan #E8).
- [ ] 3.10 L1 test in `packages/server/src/__tests__/route-tier-gate.test.ts` (seam: `fastify.inject` with captured logger; exemplar: "Refusal is logged" case). Input: voice bearer `pdt_CANARY123`. Trigger: `POST /api/session/spawn`. Observable: exactly one `auth.purpose_refused` line with deviceId, `POST`, `/api/session/spawn`, `voice`; no captured line contains `pdt_CANARY123` (test-plan #E9).
- [ ] 3.11 L1 test in `packages/server/src/__tests__/route-tier-gate.test.ts` (seam: `fastify.inject`; exemplar: the same file). Regression. Input: an ordinary `control` device bearer with no purpose. Trigger: `POST /api/session/spawn` with a valid body. Observable: no `purpose_not_allowed`; handled as before (test-plan #E13).
- [ ] 3.12 L1 test in `packages/server/src/__tests__/session-api.test.ts` (seam: `fastify.inject` with a fake gateway; exemplar: the same file's prompt-route cases). Input: a voice bearer; bodies `{"text":"!rm -rf build"}`, `{"text":"  /quit"}`, `{"text":"stop","delivery":"steer"}`, `{"text":"hi","images":[]}`, `{"text":"run the tests"}`. Trigger: `POST /api/session/s1/prompt` each. Observable: the first four `403 purpose_not_allowed` with 0 `sendToSession` calls; the last `200` with exactly 1 call, `text:"run the tests"` and no `delivery` (test-plan #E10).
- [ ] 3.13 L1 test in `packages/server/src/questions/__tests__/question-routes.test.ts` (seam: `fastify.inject`; exemplar: the same file's answer cases). Input: open questions of type `batch`, `multiselect`, `confirm`; unknown id `zzz`. Trigger: voice bearer `POST /api/questions/:id/answer`. Observable: batch and multiselect → `403 purpose_not_allowed`, still listed; confirm `{"answer":"true"}` → `200`; `zzz` → `404` (test-plan #E11).

## 4. Settings token dialog: voice purpose (client)

Blocked by: 2

- [ ] 4.1 `packages/client/src/lib/pairing/paired-devices-api.ts`: `TokenPurpose = "bridge" | "voice"`. `PairedDevicesSection.tsx` `TokenPurposeFieldset` gains "Voice assistant (Gemini app)":
  - the tier is fixed to `control` and not editable;
  - only `https` base URLs are offered, with the browser origin preselected when it is one;
  - when there is none, an explanation replaces minting;
  - the result is a QR code of `pi-voice:<baseUrl>#<token>` (existing `qrcode` dependency) with no copy control and no MCP snippet.

  Verify: tests 4.3–4.4 and 4.6 pass.
- [ ] 4.2 The Paired Devices list shows a "Voice" badge for `purpose: "voice"` rows. New strings go through `i18nT` with keys in every locale file. Verify: test 4.5 passes; `node scripts/i18n-lint.mjs --strict` and `node scripts/i18n-parity.mjs` pass.
- [ ] 4.3 L3 e2e test in `tests/e2e/voice-token-dialog.spec.ts` (seam: Settings › Paired devices UI via Playwright; exemplar: `tests/e2e/bridge-token-dialog.spec.ts`). Input: harness dashboard with an `https` reachable URL configured. Trigger: Settings › Paired devices › create token → "Voice assistant (Gemini app)" → mint. Observable: the tier control shows Control and is disabled; every base-URL option starts with `https://`; the result shows a QR `<canvas>` or `<img>`; there is no token copy button and no text `claude mcp add` (test-plan #F1).
- [ ] 4.4 L3 e2e test in `tests/e2e/voice-token-dialog.spec.ts` (seam: Playwright UI; exemplar: `tests/e2e/bridge-token-dialog.spec.ts`, "unavailable purpose" case). Input: harness dashboard with only `http://` reachable URLs. Trigger: choose the voice purpose. Observable: the mint button is absent; text explains that https (Tailscale or a tunnel) is needed (test-plan #F2).
- [ ] 4.5 L3 e2e test in `tests/e2e/voice-token-dialog.spec.ts` (seam: Playwright UI; exemplar: `tests/e2e/device-revoke.spec.ts`). Input: one voice row and one MCP control row minted through the API. Trigger: open Paired devices. Observable: exactly one row, the voice row, shows a "Voice" badge (test-plan #F3).
- [ ] 4.6 L3 e2e test in `tests/e2e/voice-token-dialog.spec.ts` (seam: Playwright UI; exemplar: `tests/e2e/bridge-token-dialog.spec.ts`). Regression. Input: MCP-client purpose. Trigger: mint. Observable: token with copy control, and the `claude mcp add … /mcp` line shown (test-plan #F4).

## 5. Android project scaffold

Blocked by: 1

- [ ] 5.1 Create `packages/gemini-bridge-android/` as a standalone Gradle project (design D2–D4):
  - committed wrapper, JDK 17, Kotlin;
  - `:core` (pure JVM, JUnit 5, `kotlinx-coroutines-test` for virtual time) and `:app` (Compose, `applicationId com.blackbelttechnology.pidashboard.gemini`, `minSdk = compileSdk = targetSdk = 36`);
  - versions pinned per SPIKE.md.

  Verify: `./gradlew :core:test :app:assembleDebug` succeeds with one placeholder test under `core/src/test/kotlin/`.
- [ ] 5.2 Keep the project out of the JS toolchain: no `package.json`. Verify: `pnpm install`, `pnpm lint`, `node scripts/knip-config.mjs` and `node scripts/knip-ratchet.mjs` pass unchanged.
- [ ] 5.3 Add `packages/gemini-bridge-android/AGENTS.md` (DOX rows) and `README.md` (build, run, adb). Verify: every committed top-level file has a row.

## 6. Profiles, custody and settings UI (Android)

Blocked by: 5

- [ ] 6.1 `:core` `ProfileRules`: alias, URL, default reassignment, address-change rule, `parseSetupString`. Verify: tests 6.4–6.8 pass.
- [ ] 6.2 `:app` Keystore bearer store (design D9): AES-256-GCM, a fresh IV per write, unlocked-device-required, `allowBackup=false` plus `dataExtractionRules` excluding cloud backup and device transfer, secure-lock-screen check, key-invalidated state. Verify: manual tasks 6.10–6.12 recorded in the README.
- [ ] 6.3 Compose settings screens per the accepted mockup `mockups/gemini-bridge-settings`: list, add, edit and delete; masked token; Paste action that fills, then clears the clipboard; keyboard-paste hint; "Test connection" runs `ConnectionTest` (D8); Save disabled until the test passes. Verify: manual tasks 6.9 and 6.13; a manual run against a live dashboard with a voice token, an ordinary control token and a revoked token.
- [ ] 6.4 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ProfileRulesAliasTest.kt` (seam: `:core` `ProfileRules`). Input: aliases `""`, `"a"`, 20×`a`, 21×`a`, `"2"`, `"iroda-gép"`, `"-ab"`, and `"Laptop"` when `laptop` exists. Trigger: `ProfileRules.validateAlias`. Observable: only `"a"` and 20×`a` are valid; all others invalid with a reason (test-plan #E14).
- [ ] 6.5 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ProfileRulesUrlTest.kt` (seam: `:core` `ProfileRules`). Input: `http://h`, `https://`, `https://u@h`, `https://h/x`, `https://h?q=1`, `https://h#f`, `https://h/`, `https://h:8443`. Trigger: `ProfileRules.normaliseUrl`. Observable: the first 6 invalid; `https://h/` → `https://h`; `https://h:8443` valid and unchanged (test-plan #E15).
- [ ] 6.6 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ProfileDefaultTest.kt` (seam: `:core` `ProfileRules`). Input: profiles `imac`, `laptop` (default). Trigger: delete `laptop`, then delete `imac`. Observable: `imac` becomes the default; then the list is empty with no default (test-plan #E16).
- [ ] 6.7 android test in `packages/gemini-bridge-android/core/src/test/kotlin/SetupStringTest.kt` (seam: `:core` `ProfileRules`). Input: `"pi-voice:https://m.ts.net#pdt_abc\n"`, `"  pi-voice:https://m.ts.net#pdt_abc"`, `"pi-voice:https://m.ts.net"`, `"pi-voice:https://m.ts.net#"`, `" pdt_xyz "`. Trigger: `ProfileRules.parseSetupString`. Observable: the first two → (`https://m.ts.net`, `pdt_abc`); the next two → malformed; the last → token `pdt_xyz` (test-plan #E17).
- [ ] 6.8 android test in `packages/gemini-bridge-android/core/src/test/kotlin/AddressChangeTest.kt` (seam: `:core` `ProfileRules` over the `DashboardApi` fake). Input: a saved profile with a stored token, and a fake counting calls. Trigger: change the URL, leave the token empty, evaluate the form; then cancel. Observable: `canTest == false`, `canSave == false`, 0 API calls; after cancel, the stored URL and token are unchanged (test-plan #E18).
- [ ] 6.9 Compare the Compose settings screens with `mockups/gemini-bridge-settings` in light and dark on an Android 16 emulator (test-plan: manual-only, #F5).
- [ ] 6.10 Keystore round trip, fresh IV and invalidation: save, re-save, remove the screen lock. Expect different IVs and "token unavailable, paste a new one" (test-plan: manual-only, #X4).
- [ ] 6.11 Backup exclusion: `adb shell bmgr backupnow`, then restore to a fresh install. Expect no token restored (test-plan: manual-only, #X5).
- [ ] 6.12 No lock screen and locked phone: saving is refused with "set a screen lock"; while locked, a function says to unlock and the server log shows 0 requests (test-plan: manual-only, #X6).
- [ ] 6.13 Clipboard: tap Paste with a setup string on the clipboard. Expect both fields filled and the clipboard empty at once (test-plan: manual-only, #X7).

## 7. Dashboard REST client (Android)

Blocked by: 5

- [ ] 7.1 `:core` `DashboardApi` interface and models for the five voice roads and the probe (lenient JSON, `{success, data}` envelope); `ConnectionTest` and `ErrorMapper`. Verify: JUnit deserialises fixture JSON recorded from a live server; tests 7.3–7.4 pass.
- [ ] 7.2 `:app` `HttpURLConnection` implementation (design D7): no redirects; 8 s per request, abandoned at the deadline, with best-effort `disconnect()`; JSON content type. Verify: tests 7.5–7.6 pass against the transport fake.
- [ ] 7.3 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ConnectionTestTest.kt` (seam: `:core` `ConnectionTest` over the `DashboardApi` fake). Input: (sessions, probe) replies (200, 403 purpose_not_allowed), (200, 403 insufficient_scope), (200, 200 with an invalid JSON body), (401, –), (403 network_not_allowed, –), (404, –), (401 sign_in_required, –). Trigger: run the test. Observable: pass; "not a voice token…"; "not a voice-scoped token…" with no parse error; "token rejected"; "token not recognised, or this network is not allowed"; "this address is not a pi-dashboard server"; "…requires sign-in…" (test-plan #E19).
- [ ] 7.4 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ErrorMapperTest.kt` (seam: `:core` `ErrorMapper`). Input: 401, 401 `bearer_expired`, 401 `sign_in_required`, 403 `network_not_allowed` / `insufficient_scope` / `purpose_not_allowed` / `host_not_allowed`, 404, 429, 500, 502, 302, timeout. Trigger: `ErrorMapper.map`. Observable: the spoken reason exactly per spec "Error reporting"; 302 and timeout → "unreachable"; 429 → "refused" + `429` (test-plan #E20).
- [ ] 7.5 android test in `packages/gemini-bridge-android/core/src/test/kotlin/RedirectTest.kt` (seam: `DashboardApi` fake transport). Input: the transport returns `302 Location: https://evil.example/`. Trigger: any function. Observable: "unreachable"; 0 requests to `evil.example` (test-plan #X2).
- [ ] 7.6 android test in `packages/gemini-bridge-android/core/src/test/kotlin/DeadlineTest.kt` (seam: `DashboardApi` fake, virtual time). Input: fake server A never answers; B answers in 100 ms. Trigger: `getSessionStatus()`. Observable: the result is returned by 8 s virtual time, listing B and "A unreachable"; no retry call to A (test-plan #X1).

## 8. Pending questions: list and answer (Android)

Blocked by: 7

- [ ] 8.1 Listing: fan out to servers in parallel; merge oldest-first; speak the first 5 and count the rest; fetch details only for the spoken items; spoken session label; partial-failure reporting. Verify: tests 8.4–8.6 and 8.13–8.14 pass.
- [ ] 8.2 `ListingSnapshot` (spoken items only, original and spoken options, TTL under 10 minutes). Verify: test 8.7 passes.
- [ ] 8.3 `AnswerNormaliser` and answer flow. Verify: tests 8.8–8.11 pass.
- [ ] 8.4 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ListingMergeTest.kt` (seam: `DashboardApi` fake). Input:
  - laptop rows with `askedAt` 100, 300, 500;
  - imac rows with `askedAt` 100 (id `a`), 200, 400, 600, 700.

  Trigger: `listPendingQuestions()`. Observable: items 1–5 are (100,`a`), (100, laptop id), 200, 300, 400, with the tie at 100 broken by id; the text ends "and 3 more"; detail fetch count is 5 (test-plan #E21).
- [ ] 8.5 android test in `packages/gemini-bridge-android/core/src/test/kotlin/SpokenLabelTest.kt` (seam: `DashboardApi` fake). Input:
  - a session named `bosch-api`;
  - an unnamed session with cwd `/Users/robson/Project/bosch`;
  - a session missing from `/api/sessions` whose `sessionLabel == sessionId`.

  Trigger: list. Observable: labels `bosch-api`, `bosch`, "an unnamed session"; the session id never appears (test-plan #E22).
- [ ] 8.6 android test in `packages/gemini-bridge-android/core/src/test/kotlin/QuestionDetailTest.kt` (seam: `DashboardApi` fake). Input:
  - a `select` with options `yes`, `no`, `later`;
  - one failing detail fetch;
  - `briefStatus` `provided`, `ready` and `pending`.

  Trigger: list. Observable: "1. yes 2. no 3. later"; the failed item uses the preview and is not answerable; briefs only for provided and ready; 0 summarize calls (test-plan #E23).
- [ ] 8.7 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ListingSnapshotTest.kt` (seam: `:core` `ListingSnapshot`, virtual clock). Input: a listing at t0 with 8 questions. Trigger: answer item 1 at t0+9:59, t0+10:00 and t0+10:01; answer item 7. Observable: 9:59 → submitted; 10:00 and 10:01 → "list the questions again" with 0 submissions; item 7 → "valid range 1–5" (test-plan #E24).
- [ ] 8.8 android test in `packages/gemini-bridge-android/core/src/test/kotlin/SelectAnswerTest.kt` (seam: `:core` `AnswerNormaliser`). Input: options [`yes`, `**Deploy** staging`, `Deploy to https://a.x`, `Deploy to https://b.x`]; `allowOther` false and true. Trigger: answers `Yes`, `2`, `deploy staging`, `deploy to link`, `6`, `maybe later`. Observable: `yes`; `**Deploy** staging`; `**Deploy** staging`; refused as ambiguous with a numbered list; refused with the range; refused listing options when `allowOther` is false, or `maybe later` submitted when true (test-plan #E25).
- [ ] 8.9 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ConfirmInputAnswerTest.kt` (seam: `:core` `AnswerNormaliser`). Input: confirm `yes`, `IGEN`, `no`, `nem`, `maybe`; input `"  hello "`, `"   "`. Trigger: answer. Observable: `"true"`, `"true"`, `"false"`, `"false"`, refused; `"hello"`, refused as blank (test-plan #E26).
- [ ] 8.10 android test in `packages/gemini-bridge-android/core/src/test/kotlin/AnswerOutcomeTest.kt` (seam: `DashboardApi` fake). Input: replies `200 {data:{transmitted:true}}`, `200 {data:{transmitted:false}}`, `409`, `404`, `400 {error:"answer must be one of the options"}`, `403 purpose_not_allowed`. Trigger: answer item 1 (label `bosch`). Observable: "delivered to bosch"; "not delivered … still open"; "already answered"; "no longer exists"; "refused: answer must be one of the options"; "not allowed" (test-plan #E27).
- [ ] 8.11 android test in `packages/gemini-bridge-android/core/src/test/kotlin/UnsupportedTypesTest.kt` (seam: `:core` `AnswerNormaliser` + `ListingSnapshot`). Input: entries of type `batch`, `multiselect`, `editor`, `custom-x`, and a `select` marked not answerable. Trigger: answer each. Observable: 0 submissions; the first four say "answer it in the dashboard"; the last says "cannot be answered by voice right now" (test-plan #E28).
- [ ] 8.12 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ParallelFanOutTest.kt` (seam: `DashboardApi` fake, virtual time). Input: 2 servers, each list and detail call taking 3 s. Trigger: `listPendingQuestions()`. Observable: completes in ≤ 7 s virtual time (test-plan #P1).
- [ ] 8.13 android test in `packages/gemini-bridge-android/core/src/test/kotlin/BudgetTest.kt` (seam: `DashboardApi` fake, virtual time). Input: all 3 servers stall. Trigger: `listPendingQuestions()`. Observable: returns by 12 s virtual time with all three named unreachable (test-plan #X3).
- [ ] 8.14 android test in `packages/gemini-bridge-android/core/src/test/kotlin/ServerSelectionTest.kt` (seam: `DashboardApi` fake). Input: profiles `laptop` (default) and `imac`; then none. Trigger: prompt with server `office`; status with `LAPTOP`; any call with no profiles. Observable: "known: imac, laptop" with 0 requests; only laptop queried; "open the app and add a server" with 0 requests (test-plan #E35).

## 9. Sessions: prompt and status (Android)

Blocked by: 7

- [ ] 9.1 `SessionMatcher` (design D6). Verify: test 9.4 passes.
- [ ] 9.2 Prompt flow. Verify: test 9.5 passes.
- [ ] 9.3 Status flow. Verify: test 9.6 passes.
- [ ] 9.4 android test in `packages/gemini-bridge-android/core/src/test/kotlin/SessionMatcherTest.kt` (seam: `:core` `SessionMatcher`). Input: live sessions `bosch`, `bosch-staging`, `bosch-api`, `bosch-ui`, `Zenit-Böngésző`; `bosch-old` ended; `bosch-flow` hidden. Trigger: match `bosch`, `boschap`, `zenit bongeszo`, `bosch_api`, `flow`, `---`. Observable: `bosch`; `bosch-api`; `Zenit-Böngésző`; `bosch-api`; no match; refused with a request for a name (test-plan #E29).
- [ ] 9.5 android test in `packages/gemini-bridge-android/core/src/test/kotlin/SendPromptTest.kt` (seam: `DashboardApi` fake). Input: texts `/compact`, `!ls`, `"   "`, `"run the tests "`; replies 200, 502, 409, 404. Trigger: `sendPrompt("bosch", text)`. Observable: the first three → 0 calls; the body is exactly `{"text":"run the tests"}`; 502 → "not reachable … not delivered"; 409 and 404 → "not accepted" plus the reason (test-plan #E30).
- [ ] 9.6 android test in `packages/gemini-bridge-android/core/src/test/kotlin/SessionStatusTest.kt` (seam: `DashboardApi` fake). Input:
  - laptop: 9 live sessions (3 streaming) and 2 questions;
  - imac: `bosch` live, and its questions fetch fails.

  Trigger: `getSessionStatus()`, `getSessionStatus("bosch")`, `getSessionStatus("nope")`. Observable: 5 named plus "and 4 more", working/idle per session, "2 open questions"; imac named with its reason; `bosch` reported for both servers with alias; "no live session named nope" (test-plan #E31).

## 10. Speech-shaped results (Android)

Blocked by: 8, 9

- [ ] 10.1 `ResultPhraser` and the speakable-text filter, with `en` and `hu` resources. Verify: tests 10.2–10.4 pass.
- [ ] 10.2 android test in `packages/gemini-bridge-android/core/src/test/kotlin/SpeakableTextTest.kt` (seam: `:core` `ResultPhraser`). Input: question `"Deploy to https://staging.example.com **now**?"`; option texts of 299, 300 and 301 characters. Trigger: phrase. Observable: "Deploy to link now?"; lengths 299, 300, 300 (test-plan #E32).
- [ ] 10.3 android test in `packages/gemini-bridge-android/core/src/test/kotlin/NoSecretsTest.kt` (seam: all functions over the `DashboardApi` fake). Input: bearer `pdt_CANARY`, session id `sess-CANARY`, question id `q-CANARY`, a URL in a session name. Trigger: every function, every branch. Observable: no result contains `pdt_CANARY`, `sess-CANARY`, `q-CANARY` or `https://` (test-plan #E33).
- [ ] 10.4 android test in `packages/gemini-bridge-android/core/src/test/kotlin/LocaleTest.kt` (seam: `:core` `ResultPhraser`). Input: locales `hu-HU`, `en-US`, `de-DE`. Trigger: `listPendingQuestions()` with no questions. Observable: Hungarian, English, English (test-plan #E34).

## 11. AppFunctions surface (Android)

Blocked by: 6, 10

- [ ] 11.1 Service with exactly four functions (`listPendingQuestions`, `answerQuestion`, `sendPrompt`, `getSessionStatus`): KDoc descriptions, optional `server` alias (not on answer), thin adapters over `:core`, locked-device and no-profile handling. Verify: manual task 11.2.
- [ ] 11.2 Registration: `adb shell cmd app_function list-app-functions --package com.blackbelttechnology.pidashboard.gemini` lists exactly the 4 functions, and each invoked through adb against a live dashboard returns the expected text (test-plan: manual-only, #X8).
- [ ] 11.3 Server prompt filter end to end: with the phone profile's voice token, `curl POST /api/session/<id>/prompt` with `{"text":"!ls"}` and `{"text":"/quit"}`. Expect both `403 purpose_not_allowed` and the session unaffected. Record in the README "Verification" section (test-plan: manual-only, #X10).

## 12. Connected Console submission (Android)

Blocked by: 11

- [ ] 12.1 Under `packages/gemini-bridge-android/console/`: capability descriptions and example prompts in English and Hungarian, each mapped to a function, plus privacy policy and terms text. Verify: files exist, and a table maps each prompt to a function.
- [ ] 12.2 Write the operator runbook in the README: preview access, internal-track `.aab`, Draft release, linking, `@gmail.com` testers. Follow it once. Then, with laptop and iMac profiles over Tailscale, speak "Are there open questions on my dashboard?", "Answer question one with yes", "Tell the bosch session to run the tests" and "Van nyitott kérdés az imacen?". Expect correct spoken results, with answers and prompts visible in the dashboard (test-plan: manual-only, #X9).

## 13. User documentation

Blocked by: 4, 11

- [ ] 13.1 Create `packages/docs-site/src/content/docs/mobile-sharing-settings/gemini-voice.mdx` and register it in `packages/docs-site/src/docs-registry.ts` with spec `bearer-device-auth`. Content:
  - Tailscale `https`;
  - minting a Voice assistant token and scanning the QR;
  - the Paste action;
  - example commands;
  - removing phone addresses from trusted networks or `bypassHosts`;
  - revoke on loss;
  - rollback order (revoke, then delete permanently, before downgrade).

  List the Android app in `packages/docs-site/src/inventory-exclusions.json` if the inventory check requires it. Verify: `pnpm --filter ./packages/docs-site build`, `check-frames` and `check-inventory` pass.
- [ ] 13.2 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/network-access-settings.mdx` (token purposes MCP, bridge and voice; Voice badge). Verify: the docs-site build passes.
- [ ] 13.3 Feature catalog: delegate a `docs/user-features.md` bullet to DocScribe and map it in `packages/docs-site/src/user-features-map.json`. Verify: `check-inventory` passes.
- [ ] 13.4 Delegate to DocScribe the promotion of durable decisions D1 (voice purpose road allowlist), D2 (standalone package), D3 (`applicationId`) and D4 (Android 16 floor) into `docs/architecture.md` (auth and Android sections). Verify: the doc names all four with their rationale.

## Workflow follow-up

- Archive after review; `gemini-connected-app` lands in `openspec/specs/`, and the `bearer-device-auth` delta merges. If `close-loopback-legacy-window` archives first, re-copy "Direct token issuance for a local operator" from the main spec and re-apply this change's edits.
- When `add-android-server-host` ships, open a follow-up to fold the AppFunctions into the host app.
