# Proposal

## Why

The operator wants to reach the dashboards on the laptop and the home iMac by voice while away from the desk, saying "Hey Google" on an Android phone. Google is replacing the classic Assistant with Gemini on Android phones (rollout reported from 2026-09). That leaves only one route that carries free-form text from Gemini to a third-party backend: a **Gemini Connected App** built on Android **AppFunctions** (Android 16+, Jetpack `androidx.appfunctions`, Google Connected Console, developer preview). The other routes are dead or unreliable:
- Conversational Actions were shut down in 2023.
- Custom App Actions intents are deprecated.
- `OPEN_APP_FEATURE` triggers unreliably under Gemini.

The server already exposes the voice surface over bearer-authenticated REST:
- `GET /api/sessions` (observe),
- `POST /api/session/:id/prompt` (control),
- `GET /api/questions` and `GET /api/questions/:id` (observe),
- `POST /api/questions/:id/answer` (control).

However, the only way to hand a phone a credential is a tiered device bearer. A `control` bearer also unlocks `POST /api/session/spawn`, `/abort`, `/shutdown`, `/api/file/write` and git push (`packages/shared/src/route-tiers.ts`). A token stored on a phone and driven by an LLM needs least privilege, so the server gains a narrowly scoped bearer.

## What Changes

- **SERVER: voice-scoped device bearer.**
  - `POST /api/paired-devices` accepts `purpose: "voice"`. Such a token always has tier `control`.
  - A voice bearer is confined to exactly five roads: `GET /api/sessions`, `GET /api/questions`, `GET /api/questions/:id`, `POST /api/questions/:id/answer`, `POST /api/session/:id/prompt`.
  - The device's own pairing and cookie-exchange roads stay reachable; the cookie is confined the same way. Operator-only roads keep refusing it with `401`.
  - Every other request answers `403 purpose_not_allowed`: every path, including `/mcp` and unmatched paths. This applies regardless of loopback, trusted-network or legacy-trust exemptions.
  - On the answer road, a voice bearer may answer only `select`, `confirm` and `input` questions.
  - On the prompt road, a voice bearer may send only `text`, and the text must not start with `!` (host bash) or `/` (session commands). The bridge would otherwise execute these.
  - The device list shows voice devices with a **Voice** badge. Revoke and restore keep the purpose.
  - No new route and no new tier. This follows the pattern of the existing `purpose: "bridge"`.
- **CLIENT: token dialog.** Settings › Paired devices › create token gains a third purpose, **Voice assistant (Gemini app)**.
  - The tier is fixed to Control and the MCP snippet is hidden.
  - Only `https` base URLs are offered. When none exists, the dialog explains that voice needs https (Tailscale or a tunnel).
  - The result shows a QR code of a setup string `pi-voice:<baseUrl>#<token>`, with no copy control. The phone's camera scans the QR code, and pasting the string into the app fills both the URL and the token. The token goes through neither the desktop clipboard nor chat or mail.
- **NEW** `packages/gemini-bridge-android/`: a standalone thin Android app (Kotlin, Gradle wrapper committed, no npm package). It is chosen over building on `add-android-server-host` (0/132 tasks done) so that voice ships first.
  - **Settings screen (Compose):** server profiles, each with an alias, an `https` base URL, a pasted voice bearer (or setup string) and a default flag. A connection test confirms the token really is voice-scoped.
  - **Credentials:** the bearer is encrypted under an Android Keystore key and usable only while the device is unlocked, which requires a secure lock screen. It is excluded from backup and device transfer. The app clears the clipboard right after the token is pasted.
  - **AppFunctions for Gemini:**
    - `listPendingQuestions(server?)`
    - `answerQuestion(questionRef, answer)`
    - `sendPrompt(session, text, server?)`
    - `getSessionStatus(session?, server?)`
  - **Question references** come from the last listing, so an answer always lands on the question that was read out.
  - **Results** are short, plain text in English or Hungarian, with no ids, tokens or URLs.
- Mockup: mockups/gemini-bridge-settings (in this change). It is a static Material 3 board accepted on 2026-12-10, showing:
  - first run,
  - the server list,
  - add server (http refused),
  - edit server with a connection test.
- **Connected Console assets** are added to the package:
  - three or more capabilities,
  - example prompts in English and Hungarian,
  - privacy policy and terms text.

## Capabilities

### New Capabilities
- `gemini-connected-app`: an Android app that exposes the dashboard's question, prompt and status roads to Gemini as AppFunctions, using per-server voice-scoped bearers.

### Modified Capabilities
- `bearer-device-auth`: direct issuance accepts `purpose: "voice"`. A voice-purpose bearer is confined to the five voice roads plus its own pairing and cookie roads. Everywhere else, including `/mcp`, it gets `403 purpose_not_allowed`. Its prompts carry plain text only, and its answers are limited to single-answer questions. Voice rows persist their purpose and are badged. The Settings token flow offers the voice purpose with a QR-only result.

## Non-goals

- Classic Google Assistant, App Actions and Google Home smart-home routes. They were considered and rejected because they cannot carry free-form text.
- Building on `add-android-server-host` now. That merge is deferred.
- Push notifications in this app. Questions reach the phone through the existing Web Push.
- Spawning, resuming, aborting or shutting down sessions by voice, and any road outside the voice road set.
- The QR and LAN pairing ceremonies (`qr-device-pairing`, `lan-knock-pairing`), mDNS discovery, server identity pinning, and an in-app QR scanner. v1 takes the URL and bearer from a pasted setup string; the QR code in the dashboard only carries that string to the phone's camera.
- Answering `multiselect`, `batch`, `editor`, file-access or custom-type prompts by voice.
- Protecting a phone that a trusted network or `bypassHosts` already admits without any token. The docs tell the operator to remove such addresses.
- Servers with the identity plane **enforced**. A device bearer carries no person principal there and gets `401 sign_in_required`. Supporting this needs a separate change.
- A Play Store production listing, CI build and release signing. v1 is distributed on the Play internal testing track, uploaded by the operator.
- iOS.

## Discipline Skills

- `security-hardening`: the voice-purpose gate, which must fail closed on every path and ignore trust exemptions; the prompt-body (`!`/`/`) and answer-type checks; bearer custody on the phone (Keystore, unlock-required, no backup, clipboard clearing); setup-string transfer by QR only.
- `doubt-driven-review`: irreversible choices, namely `applicationId com.blackbelttechnology.pidashboard.gemini`, the Android 16 floor and the persisted `purpose` field (rollback hazard). Four cycles have run in planning.
- `observability-instrumentation`: the new `auth.purpose_refused` log line (device id, method, route, purpose, never the bearer); the app's per-server outcome reporting.
- `performance-optimization`: explicit latency budgets of 8 s per request and 12 s per Gemini call, with parallel fan-out and at most 5 detail fetches.
- `review-code`: before commit.

## Impact

- **Server:**
  - `packages/server/src/pairing/paired-devices.ts`: purpose union, the voice tier rule, and purpose in the device view and on restore.
  - `packages/server/src/routes/pairing-routes.ts`: mint validation.
  - `packages/server/src/auth/bearer-auth.ts`: puts the purpose on the request.
  - a new purpose gate (global `onRequest`) plus prompt-body and answer-type checks beside `packages/server/src/auth/route-tier-gate.ts`, registered in `packages/server/src/server.ts`; an `operatorOnly` route flag in `packages/server/src/routes/pairing-routes.ts`.
  - `packages/server/src/pairing/device-token-services.ts`: voice rows are not MCP devices (defence in depth).
  - `packages/shared`: the voice road list.
  - Older dashboards reject `purpose: "voice"` with `400` when minting.
- **Client:**
  - `packages/client/src/components/connectivity/PairedDevicesSection.tsx`: a third purpose option, a QR-only voice result view, and a Voice badge.
  - `packages/client/src/lib/pairing/paired-devices-api.ts`: `TokenPurpose` gains `"voice"`.
- **New directory:** `packages/gemini-bridge-android/`, a Gradle project outside the pnpm build graph. It adds `androidx.appfunctions` (+ KSP), Jetpack Compose and kotlinx-serialization, pinned at implementation.
- **Operator prerequisites (outside the repo):**
  - an Android 16+ phone,
  - Connected Apps developer preview access,
  - a Play Console account,
  - a `@gmail.com` tester account,
  - Tailscale or another `https` route on the phone.
- **Rollback:** uninstall the app, then **revoke and permanently delete every voice device before downgrading the server**. Older server code does not know the voice purpose and would treat a voice row as a full `control` bearer. Apart from that, the server change is additive and unused unless a voice token is minted.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/gemini-voice.mdx (NEW, registered in packages/docs-site/src/docs-registry.ts with spec `bearer-device-auth`)
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/network-access-settings.mdx (token purposes incl. voice)
- Docs: catalog
