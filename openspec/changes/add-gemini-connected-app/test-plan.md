# Test Plan — add-gemini-connected-app

Stage: design   Generated: 2026-12-10

**Levels** (from `.pi/openspec-pipeline.json`):
- `L1`: vitest, `packages/*/**/__tests__/*.test.ts`.
- `L3`: Playwright, `tests/e2e/*.spec.ts`, against the docker harness port from `.pi-test-harness.json`.
- `android`: JUnit on `:core`, `packages/gemini-bridge-android/**/src/test/**/*Test.kt`. Added in this planning step; category L1.

Device-bound behaviour (Keystore, clipboard, AppFunctions registration, Gemini) is `manual-only`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | bad: Direct token issuance (voice mints control) | EP | L1 | automated | operator-authenticated inject, admitted host | `POST /api/paired-devices {"label":"pixel-gemini","purpose":"voice"}` | `200`; `data.device.tier === "control"`; `data.device.purpose === "voice"`; token is a non-empty string not starting with `pi_tls_` |
| E2 | bad: Direct token issuance (voice with other tier) | decision table | L1 | automated | `{purpose:"voice", tier:"operate"}`, `{purpose:"voice", tier:"observe"}`, `{purpose:"voice", tier:"control"}` | POST each | `400`, `400`, `200`; registry row count rises by exactly 1 |
| E3 | bad: Unknown purpose rejected | EP | L1 | automated | `{label:"x", purpose:"foo"}` | POST | `400`; error mentions `bridge` and `voice`; no row created |
| E4 | bad: Voice devices are identifiable and keep their purpose | state-transition | L1 | automated | registry with one voice row on disk | reload registry → revoke → restore → reload | `GET /api/paired-devices` view has `purpose:"voice"` after each step; the voice bearer is still refused `403 purpose_not_allowed` on `POST /api/session/spawn` after restore |
| E5 | bad: Voice-purpose bearers are confined (road table) | decision table | L1 | automated | voice bearer header; requests `GET /api/sessions`, `POST /api/session/spawn`, `POST /api/file/write`, `GET /api/paired-devices`, `GET /`, `GET /editor/x`, `GET /api/does-not-exist`, `POST /mcp` (tools/list), `GET /api/health`, `POST /api/pair/challenge`, `POST /api/pair/device-key` | inject each on a server with the mcp plugin mounted | sessions → `200`; spawn, file/write, paired-devices, `/`, `/editor/x`, does-not-exist, `/mcp`, health → `403 {error:"purpose_not_allowed"}`; pair/challenge and pair/device-key → same status as an `observe` device bearer gets; no spawn or write handler invoked |
| E6 | bad: Voice confinement overrides network exemptions | decision table | L1 | automated | trust mode `legacy`, `trustedNetworks:["100.64.0.0/10"]`; voice bearer from `100.83.251.119`; voice bearer from `127.0.0.1` | `POST /api/session/s1/abort` (tailnet); `POST /api/session/spawn` (loopback) | both `403 purpose_not_allowed`; no abort or spawn forwarded |
| E7 | bad: Operator-only road keeps its own refusal | EP | L1 | automated | voice bearer from `127.0.0.1`; device `abc` active | `DELETE /api/paired-devices/abc` | `401`; device `abc` still active |
| E8 | bad: Cookie carries the confinement | state-transition | L1 | automated | voice bearer | `POST /api/device-session`, then `POST /api/session/spawn` with only the returned cookie | first: `Set-Cookie` with the device cookie; second: `403 purpose_not_allowed` |
| E9 | bad: Refusal is logged | invariant | L1 | automated | voice bearer `pdt_CANARY123` | `POST /api/session/spawn` | exactly one `auth.purpose_refused` line with deviceId, method `POST`, route `/api/session/spawn`, purpose `voice`; no captured log line contains `pdt_CANARY123` |
| E10 | bad: Voice prompts carry plain text only | EP | L1 | automated | voice bearer; fake gateway recording `sendToSession`; bodies `{"text":"!rm -rf build"}`, `{"text":"  /quit"}`, `{"text":"stop","delivery":"steer"}`, `{"text":"hi","images":[]}`, `{"text":"run the tests"}` | `POST /api/session/s1/prompt` each | first four `403 purpose_not_allowed` and 0 `sendToSession` calls; last `200`, exactly 1 call with `text:"run the tests"` and no `delivery` |
| E11 | bad: Voice answers are limited to single-answer questions | decision table | L1 | automated | open questions of type `batch`, `multiselect`, `confirm`; unknown id `zzz` | voice bearer `POST /api/questions/:id/answer` | batch, multiselect → `403 purpose_not_allowed`, question still listed; confirm `{"answer":"true"}` → `200`; `zzz` → `404` |
| E12 | design D1 (MCP host services) | EP | L1 | automated | one voice token, one control token | `verifyDeviceTokenTier(token)` | voice → `null`; control → `{id, tier:"control"}` |
| E13 | bad: E7 regression (non-voice unaffected) | EP | L1 | automated | ordinary `control` device bearer (no purpose) | `POST /api/session/spawn` with a valid body | not refused by the purpose gate (no `purpose_not_allowed`); handled as before this change |
| E14 | gca: Profile validation (alias) | EP + BVA | android | automated | aliases `""`, `"a"`, 20×`a`, 21×`a`, `"2"`, `"iroda-gép"`, `"-ab"`, `"Laptop"` when `laptop` exists | `ProfileRules.validateAlias` | valid only: `"a"`, 20×`a`; all others invalid with a reason |
| E15 | gca: Profile validation (URL) | EP + BVA | android | automated | `http://h`, `https://`, `https://u@h`, `https://h/x`, `https://h?q=1`, `https://h#f`, `https://h/`, `https://h:8443` | `ProfileRules.normaliseUrl` | invalid ×6; `https://h/` → `https://h`; `https://h:8443` valid unchanged |
| E16 | gca: Server profiles (default reassignment) | state-transition | android | automated | profiles `imac`, `laptop` (default) | delete `laptop`; then delete `imac` | after the first delete, `imac` is the default; after the second, the list is empty and has no default |
| E17 | gca: Setup string paste | EP | android | automated | `"pi-voice:https://m.ts.net#pdt_abc\n"`, `"  pi-voice:https://m.ts.net#pdt_abc"`, `"pi-voice:https://m.ts.net"`, `"pi-voice:https://m.ts.net#"`, `" pdt_xyz "` | `ProfileRules.parseSetupString` | first two → (`https://m.ts.net`, `pdt_abc`); next two → malformed; last → token `pdt_xyz` |
| E18 | gca: Changing the address needs a new token | state-transition | android | automated | saved profile with stored token; fake `DashboardApi` counting calls | change URL, leave token empty, evaluate the form | `canTest == false`, `canSave == false`, 0 API calls; cancel → stored URL and token unchanged |
| E19 | gca: Connection test proves a voice-scoped token | decision table | android | automated | fake replies (sessions, probe): (200, 403 purpose_not_allowed), (200, 403 insufficient_scope), (200, 200 with invalid JSON body), (401, –), (403 network_not_allowed, –), (404, –), (401 sign_in_required, –) | run the connection test | pass; "not a voice token…"; "not a voice-scoped token…" (no JSON parse error); "token rejected"; "token not recognised, or this network is not allowed"; "this address is not a pi-dashboard server"; "…requires sign-in…" |
| E20 | gca: Error reporting | decision table | android | automated | statuses 401, 401 `bearer_expired`, 401 `sign_in_required`, 403 `network_not_allowed`, 403 `insufficient_scope`, 403 `purpose_not_allowed`, 403 `host_not_allowed`, 404, 429, 500, 502, 302, timeout | `ErrorMapper.map` | the spoken reason exactly per the spec list; 302 and timeout → "unreachable"; 429 → "refused" + `429` |
| E21 | gca: List pending questions (merge and cap) | EP + BVA | android | automated | laptop rows `askedAt` 100, 300, 500; imac rows 100 (id `a`), 200, 400, 600, 700 (8 rows, tie at 100) | `listPendingQuestions()` | items 1–5 in order: (100,`a`), (100, laptop id), 200, 300, 400, where the tie at 100 sorts by id; text ends "and 3 more"; detail fetch count == 5 |
| E22 | gca: Spoken session label | EP | android | automated | question for a session with name `bosch-api`; one with no name and cwd `/Users/robson/Project/bosch`; one whose session is absent from `/api/sessions` and whose `sessionLabel == sessionId` | list | labels `bosch-api`, `bosch`, "an unnamed session"; the session id never appears |
| E23 | gca: Question detail for speech | EP | android | automated | spoken `select` with options `yes`,`no`,`later`; one detail fetch failing; `briefStatus` `provided`, `ready`, `pending` | list | options read as "1. yes 2. no 3. later"; the failed item uses the preview and is marked not answerable; brief included for provided and ready only; 0 summarize calls |
| E24 | gca: Listing snapshot | BVA | android | automated | listing at t0; 8 questions | answer item 1 at t0+9:59, t0+10:00, t0+10:01; answer item 7 | 9:59 → submitted; 10:00 and 10:01 → "list the questions again", 0 submissions; item 7 → "valid range 1–5" |
| E25 | gca: Answer normalisation (select) | EP + decision table | android | automated | options [`yes`, `**Deploy** staging`, `Deploy to https://a.x`, `Deploy to https://b.x`], `allowOther` false/true | answers `Yes`, `2`, `deploy staging`, `deploy to link`, `6`, `maybe later` | `yes`; `**Deploy** staging`; `**Deploy** staging`; refused as ambiguous with numbered list; refused with range; refused listing options (allowOther false) or submitted `maybe later` (allowOther true) |
| E26 | gca: Answer normalisation (confirm and input) | EP | android | automated | confirm answers `yes`, `IGEN`, `no`, `nem`, `maybe`; input answers `"  hello "`, `"   "` | answer | `"true"`, `"true"`, `"false"`, `"false"`, refused; `"hello"`, refused blank |
| E27 | gca: Answer outcome reporting | decision table | android | automated | replies `200 {data:{transmitted:true}}`, `200 {data:{transmitted:false}}`, `409`, `404`, `400 {error:"answer must be one of the options"}`, `403 purpose_not_allowed` | answer item 1 (session label `bosch`) | "delivered to bosch"; "not delivered … still open"; "already answered"; "no longer exists"; "refused: answer must be one of the options"; "not allowed" |
| E28 | gca: Voice-unsupported question types | EP | android | automated | snapshot entries typed `batch`, `multiselect`, `editor`, `custom-x`, and a `select` marked not answerable | answer each | 0 submissions; first four "answer it in the dashboard"; last "cannot be answered by voice right now" |
| E29 | gca: Session name matching | decision table | android | automated | live: `bosch`, `bosch-staging`, `bosch-api`, `bosch-ui`, `Zenit-Böngésző`; `bosch-old` ended; `bosch-flow` hidden | match `bosch`, `boschap`, `zenit bongeszo`, `bosch_api`, `flow`, `---` | `bosch` (exact wins); `bosch-api`; `Zenit-Böngésző`; `bosch-api`; no match (hidden excluded); refused, asks for a name |
| E30 | gca: Send a prompt to an existing session | EP | android | automated | texts `/compact`, `!ls`, `"   "`, `"run the tests "`; fake replies 200, 502, 409, 404 | `sendPrompt("bosch", text)` | first three → 0 calls; the fourth sends body exactly `{"text":"run the tests"}`; 502 → "not reachable … not delivered"; 409 and 404 → "not accepted" + reason |
| E31 | gca: Session status | EP | android | automated | laptop 9 live sessions (3 streaming) + 2 questions; imac `bosch` live; imac questions fetch fails | `getSessionStatus()`, `getSessionStatus("bosch")`, `getSessionStatus("nope")` | names 5, "and 4 more", working/idle per state, "2 open questions"; imac named with reason; `bosch` reported for both servers with alias; "no live session named nope" |
| E32 | gca: Agent-authored text is made speakable | BVA | android | automated | question `"Deploy to https://staging.example.com **now**?"`; option texts of 299, 300 and 301 chars | phrase | "Deploy to link now?"; lengths 299, 300, 300 |
| E33 | gca: Speech-shaped results (no secrets) | invariant | android | automated | profile bearer `pdt_CANARY`, session id `sess-CANARY`, question id `q-CANARY`, URL in session name | every function over the fakes, all branches | no result contains `pdt_CANARY`, `sess-CANARY`, `q-CANARY` or `https://` |
| E34 | gca: Speech-shaped results (locale) | EP | android | automated | locale `hu-HU`, `en-US`, `de-DE` | `listPendingQuestions()` with no questions | Hungarian string; English string; English string |
| E35 | gca: Server selection | EP | android | automated | profiles `laptop` (default), `imac`; none | prompt with server `office`; status with `LAPTOP`; any call with no profiles | "known: imac, laptop", 0 requests; laptop only queried; "open the app and add a server", 0 requests |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | gca: Bounded network behaviour (parallel fan-out) | threshold, virtual time | android | automated | 2 servers, each fake list and detail call takes 3 s | `listPendingQuestions()` completes in ≤ 7 s virtual time (lists in parallel, then details in parallel), not ≥ 12 s | single call |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | bad: Settings token flow (voice purpose) | state-transition | L3 | automated | harness dashboard with an `https` reachable URL configured | open Settings › Paired devices › create token → choose "Voice assistant (Gemini app)" → mint | tier control shows Control and is disabled; base-URL options all start with `https://`; the result shows a QR `<canvas>`/`<img>`; the page has no copy button for the token and no text `claude mcp add` |
| F2 | bad: Voice purpose needs https | EP | L3 | automated | harness dashboard with only `http://` reachable URLs | choose the voice purpose | the mint button is absent; text explains that https (Tailscale or a tunnel) is needed |
| F3 | bad: Voice badge | EP | L3 | automated | one voice row and one MCP control row minted through the API | open Paired devices | exactly one row shows a "Voice" badge, the voice row |
| F4 | bad: MCP flow unchanged | regression | L3 | automated | MCP-client purpose | mint | token with copy control and the `claude mcp add … /mcp` line shown, as before |
| F5 | gca: settings screens match the accepted mockup | visual | — | manual-only | Compose screens on an Android 16 emulator, light and dark | compare against `mockups/gemini-bridge-settings` | [judgment: layout, states and copy match the board] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | gca: Bounded network behaviour (slow server) | fault-injection (delay) | android | automated | fake server A never answers; B answers in 100 ms | `getSessionStatus()` under virtual time | result returned by 8 s virtual time, listing B and "A unreachable"; no retry call to A |
| X2 | gca: Bounded network behaviour (redirect) | fault-injection | android | automated | transport returns `302 Location: https://evil.example/` | any function | "unreachable"; the transport saw 0 requests to `evil.example` |
| X3 | gca: Bounded network behaviour (budget) | fault-injection (delay) | android | automated | all 3 servers stall | `listPendingQuestions()` | returns at ≤ 12 s virtual time with all three named unreachable |
| X4 | gca: Bearer custody (Keystore round trip, fresh IV, invalidation) | device | — | manual-only | Android 16 emulator: save, re-save, remove the screen lock | inspect ciphertext files; call a function | two different IVs for the same bearer; after removing the lock, the profile shows "token unavailable, paste a new one" |
| X5 | gca: Bearer custody (backup exclusion) | device | — | manual-only | profile saved | `adb shell bmgr backupnow` + restore to a fresh install | no profile token is restored |
| X6 | gca: Bearer custody (no lock screen; locked phone) | device | — | manual-only | emulator without a screen lock; locked device | save a profile; invoke a function via adb while locked | save refused with "set a screen lock"; function says to unlock, 0 requests in server log |
| X7 | gca: Clipboard hygiene | device | — | manual-only | clipboard holds a setup string | tap Paste | both fields filled; clipboard empty immediately after |
| X8 | gca: Gemini-callable functions | device | — | manual-only | app installed on Android 16 | `adb shell cmd app_function list-app-functions --package com.blackbelttechnology.pidashboard.gemini` | exactly 4 functions listed |
| X9 | gca: end-to-end with Gemini (EN and HU) | live | — | manual-only | laptop and iMac profiles over Tailscale, preview access granted | speak "Are there open questions on my dashboard?", "Answer question one with yes", "Tell the bosch session to run the tests", "Van nyitott kérdés az imacen?" | spoken results correct; answers and prompts visible in the dashboard |
| X10 | bad: prompt filter end to end | live | — | manual-only | voice token from the phone profile | `curl` `POST /api/session/<id>/prompt` with `{"text":"!ls"}` and `{"text":"/quit"}` | both `403 purpose_not_allowed`; session unaffected |

---

## Coverage summary

- Requirements covered:
  - `bearer-device-auth` delta: 8/8 (2 MODIFIED, 6 ADDED);
  - `gemini-connected-app`: 26/26.
- Scenarios by class: edge 35 · perf 1 · frontend 5 · error 10.
- Scenarios by level: L1 13 · L3 4 · android 26 · manual-only 8.
- Scenarios by disposition: automated 43 · manual-only 8.

## New infra needed

- `android` test level: added to `.pi/openspec-pipeline.json` in this planning step. Trust must be re-granted (`node packages/openspec-pipeline/dist/cli.js trust --grant`, human-only).
- `:core` needs a virtual-time test clock (kotlinx-coroutines-test `runTest`) for X1–X3 and P1. It is part of task 7.1 scaffolding, not a new level.
