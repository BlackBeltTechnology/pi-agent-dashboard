# Design

## Context

See proposal.md (Why). The voice roads, their tiers in `packages/shared/src/route-tiers.ts`, and how they are used:

| Road | Tier | Used for |
|---|---|---|
| `GET /api/sessions` | observe (`route-tiers.ts:313`) | status, name resolution, connection test |
| `GET /api/questions` | observe (`:56`) | list. Rows are newest-first (`packages/server/src/questions/question-store.ts:406`) and carry no options or brief (`rowOf`, `question-store.ts:256`) |
| `GET /api/questions/:id` | observe (`:57`) | detail: `question`, `options`, `allowOther`, `answerable`, `brief`, `briefStatus` (`packages/shared/src/question-types.ts`) |
| `POST /api/questions/:id/answer` | control (`:58`) | answer. Replies are `200 {success, data:{transmitted}}` (`packages/server/src/questions/question-routes.ts:116`), `409` answered, `404` unknown or invisible, `403` for file-origin prompts (`:94`) |
| `POST /api/session/:id/prompt` | control (`:549`) | send prompt. Replies are `400` empty text, `404` unknown, `409` btw refusal, `502` no bridge. An absent `delivery` field means follow-up (`packages/server/src/session/session-api.ts:147-190`) |

How bearers are checked today:
- **Verification:** `packages/server/src/auth/bearer-auth.ts:130-145` sets `authVia = "device"`, `principalTier` and `principalDeviceId`.
- **Tier gate:** `packages/server/src/auth/route-tier-gate.ts:114` runs on `onRequest` against the route pattern. It is skipped for locally-trusted and trusted-network requests (`tierRefusalFor`, `:79-89`).
- **Purposes:** `purpose: "bridge"` already exists (`packages/server/src/pairing/paired-devices.ts:129`, `packages/server/src/routes/pairing-routes.ts:834-880`).
- **`/mcp`:** mounted on the same root Fastify instance (`packages/mcp-server-plugin/src/server/routes.ts:322-336`), so root `onRequest` hooks apply to it.
- **Hook order:** `registerBearerAuth` (`server.ts:2695`) runs before `registerAuthPlugin` (`server.ts:2784`). The auth plugin returns early for `request.isAuthenticated` (`packages/server/src/auth/auth-plugin.ts:640`), so a valid bearer also skips OAuth on non-`/api` paths.
- **Prompt text is executable:** the bridge turns text starting with `!` into a host bash command, and `/quit`, `/new`, `/reload`, `/model …` and extension slash commands into host actions (`packages/extension/src/command-handler.ts:262-431`).
- **Unrecognised bearers:** an unknown or revoked bearer falls through as unauthenticated (`bearer-auth.ts:122-145`). Without OAuth, the network guard then answers `403 network_not_allowed` (`packages/server/src/auth/localhost-guard.ts:406-416`), or admits the request from a legacy trusted network.
- **Token dialog:** `packages/client/src/components/connectivity/PairedDevicesSection.tsx:73-110` has a `TokenPurposeFieldset` with the purposes MCP and bridge.

Answer encoding follows `openspec/specs/prompt-answer-response-encoding`: select and input answers are sent as text, confirm answers as `"true"`/`"false"`.

`add-android-server-host` plans `packages/android/`: `:core` + `:app`, JDK 17, `minSdk 29`/`targetSdk 35`, `applicationId com.blackbelttechnology.pidashboard`.

## Goals / Non-Goals

**Goals:**
- Least-privilege voice credential enforced on the server.
- Four Gemini-callable functions.
- A testable pure-Kotlin core.

**Non-Goals (design level):**
- No background work or polling in the app.
- No in-app voice UI.
- No new server route.
- No change to the tier vocabulary.

## Decisions

### D1 Voice purpose is a server-enforced road allowlist (durable)
- **Context:**
  - A tier is a ceiling over hundreds of roads, and `control` includes spawn, abort, file write and git push.
  - Prompt text itself can run bash or session commands (Context).
  - The phone holds a long-lived token that an LLM drives.
  - The user chose least privilege enforced on the server.
- **Choice:**
  - **Purpose field:** a voice row persists `purpose: "voice"` (new field; bridge rows stay prefix-encoded and unchanged). It is minted only at tier `control`, kept by revoke and restore, and exposed in `PairedDeviceView`.
  - **Road list:** `VOICE_ROADS` in `packages/shared`, next to `ROUTE_TIERS`, lists the five `{method, pattern}` roads plus the device's own roads (`/api/pair/challenge`, `/api/pair/device-status`, `/api/pair/device-key`, `POST`/`DELETE /api/device-session`). Every device is guaranteed these roads (`bearer-device-auth` tier-gate requirement, `device-key-mutual-check`). The cookie carries the same voice bearer, so the gate still confines it.
  - **Operator-only roads:** routes registered with `operatorGuard` (`pairing-routes.ts:164`) carry a route-config flag `operatorOnly`. The gate lets them through, and their guard answers `401` to every paired-device bearer as the spec requires. They are never served to a voice bearer. `/api/health` is not exempt, because it discloses posture to authenticated callers (`localhost-guard.ts:126-131`).
  - **Purpose gate:** a global `onRequest` hook registered right after `registerBearerAuth`. When `authVia === "device"` and the purpose is `voice`, it refuses **every** request whose `(method, routeOptions.url)` is not in the list, with `403 {error:"purpose_not_allowed"}`. This covers all paths, `/mcp` (same Fastify instance, `mcp-server-plugin/src/server/routes.ts:322-336`), unmatched routes and the device-session exchange. There is no prefix filter, so the bearer's OAuth bypass cannot reach SPA, `/editor/`, plugin-asset or app routes.
  - **Prompt-body check:** a `preHandler` for `POST /api/session/:id/prompt`, active only for voice bearers. It refuses `images`, `delivery`, and text whose first non-whitespace character is `!` or `/`, with `403 purpose_not_allowed`.
  - **Answer-type check:** a `preHandler` for `POST /api/questions/:id/answer`, active only for voice bearers. It looks up the question in the store and refuses any type other than `select`, `confirm` or `input`. It does not reveal whether the question exists: an unknown or invisible id still follows the route's `404`.
  - **MCP host services:** `host.verifyDeviceToken*` (`device-token-services.ts:23-24`) return `null` for voice rows. This is defence in depth for any future non-root mounting.
  - **Gate ordering:** both checks only refuse and run before every exemption. Loopback, local trust and trusted networks cannot widen a voice token. On operator-only roads they also replace the usual `401`.
- **Rejected:**
  - A new tier. It would change the tier vocabulary across specs, MCP manifests and UI.
  - Extending `createRouteTierGate`. Its prefix filter and its exemptions are exactly what this gate must not inherit.
  - An app-side-only text filter. Not enforced on the server.
  - Per-device custom allowlists.
  - Relying on the app's fixed call set. The user rejected it.

### D2 Standalone package `packages/gemini-bridge-android/` (durable)
- **Context:** the user chose a thin app first.
- **Choice:**
  - A separate Gradle project with a committed wrapper, JDK 17, Kotlin and Compose.
  - `:core` is pure JVM: the HTTP interface, profile rules, matcher, normaliser, snapshot and phraser. It is tested with JUnit 5.
  - `:app` is Android: the `AppFunctionService`, Keystore storage, the HTTP implementation and the settings UI.
- **Rejected:**
  - A module inside `packages/android/`, which does not exist yet.
  - A Kotlin Multiplatform or shared npm package.
- **Trade-off:** merging into the host app later is **not mechanical**. The host app targets `minSdk 29`, so the AppFunctions service will need API-level gating there. Accepted.

### D3 `applicationId com.blackbelttechnology.pidashboard.gemini` (durable)
- **Context:** Play links an app to one Connected App. The ID cannot change after the first upload.
- **Choice:** a sub-namespace of the planned host ID, so both apps can be installed side by side.
- **Rejected:** reusing the host ID, which would pre-empt the host app's listing.

### D4 `minSdk = compileSdk = targetSdk = 36` (Android 16) (durable)
- **Context:** AppFunctions exist only on Android 16 and later.
- **Choice:** the app is not installable below Android 16.
- **Rejected:** `minSdk 29` with runtime gating. That gating code would never be exercised here.

### D5 Listing snapshot instead of stateless refs
- **Content:** only the spoken items (at most 5). Each maps an item number to `(alias, questionId, type, options, allowOther, answerable, sessionLabel)`.
- **Lifetime:** kept in memory and in an app-private file, with a 10-minute TTL.
- **Resolution:** answers resolve only through the snapshot, so a number always means the question that was read out. Server-side `409`/`404` cover questions answered or removed in the meantime.
- **Rejected:** a stateless re-fetch. Newest-first server ordering (`question-store.ts:406`) and concurrent changes make positions unstable.

### D6 Session matching
- Normalise the name: NFKD, strip diacritics, lowercase, remove whitespace and `-_./:`. An empty result is refused.
- Fields: `name` and the cwd basename; a session matches if either field does.
- Tiers: exact, then prefix, then contains. The first tier with at least one matching session decides. Exactly one match resolves; more than one is ambiguous. Status reports every match at the deciding tier instead of refusing.
- Spoken label: the session `name`, else the cwd basename, else "an unnamed session". Never `QuestionRow.sessionLabel`, which falls back to the session id (`question-store.ts:260`).

### D7 HTTP client
- `java.net.HttpURLConnection` behind a `:core` `DashboardApi` interface. No OkHttp.
- `instanceFollowRedirects=false`.
- An overall 8-second deadline per request: the call is abandoned at the deadline and the server is reported unreachable. A watchdog also calls `disconnect()` on a best-effort basis. A thread still blocked in DNS or a TLS handshake is left behind; its result is ignored.
- Each function call has a 12-second budget. Servers are queried in parallel. Detail fetches run in parallel and only for the spoken items (at most 5 in total).
- `Content-Type: application/json` on bodies, to avoid the `415` that `add-android-server-host` saw.
- Lenient kotlinx-serialization: unknown fields are ignored.
- Errors are mapped from the status plus the body's `error` field, as in the spec's "Error reporting".

### D8 Connection test probe
The test proves the token is voice-scoped without a new route:
1. `GET /api/sessions` must answer `200`.
2. `GET /api/paired-devices` must answer `403` with JSON `error: "purpose_not_allowed"`. Only the `error` field is read. A `200` body is discarded unread.

A probe `200` (an operate token, or a legacy trusted network admitting an unrecognised token) fails as "not voice-scoped". `403 network_not_allowed` fails as "token not recognised or network not allowed". A "who am I" route was rejected, because it would need route-tier, MCP manifest and denylist entries for a one-off check.

### D8a Token transfer via setup string
The dashboard's voice result shows a QR code of `pi-voice:<baseUrl>#<token>`, with no copy control, so nothing lands on the desktop clipboard. The client already depends on `qrcode`. The phone's camera decodes the QR to text, and the app's token field recognises the string and fills both fields. No in-app scanner is needed (QR pairing stays a non-goal).

### D9 Bearer custody
- A Keystore AES-256-GCM key with `setUnlockedDeviceRequired(true)`.
- A random 12-byte IV per encryption, stored with the ciphertext in an app-private file.
- `android:allowBackup="false"`, plus `dataExtractionRules` that exclude the file from both `cloud-backup` and `device-transfer`.
- When the token field receives a one-step insertion (a paste), `clearPrimaryClip()` runs at once, while the app is focused. No clipboard read is needed.
- Saving needs a secure lock screen (`KeyguardManager.isDeviceSecure`), because `setUnlockedDeviceRequired` depends on one.

### D10 Bilingual phrasing
String resources in `en` and `hu`, chosen by the device locale. Results stay short and factual, because Gemini may paraphrase them.

### D11 Human-in-the-loop stance (trade-off)
`dashboard-mcp-server` keeps prompt answers off MCP, so that agents do not answer agent prompts. Voice uses the REST answer road, which that spec lists as unchanged, and voice bearers are refused on `/mcp` (D1). The app cannot prove that an answer came from the operator's speech rather than from Gemini's own initiative. Voice can confirm agent approval prompts (for example "allow this command?"), which is the purpose of the feature. Mitigations:
- the server accepts only `select`, `confirm` and `input` answers from a voice bearer;
- answers need a fresh listing (snapshot, at most 10 minutes old);
- every answer is visible in the dashboard.

The operator accepted this by choosing voice answering.

### D12 Rollback safety (trade-off)
A voice row stored in `paired-devices.json` would be honoured as a plain `control` bearer by an older build. A separate voice-registry file that older builds ignore would avoid that, but it was rejected: it adds a second active store to verify, list, revoke and restore, all for a rare downgrade. The documented rollback (revoke and permanently delete voice devices first) is the mitigation.

## Risks / Trade-offs

- **[Connected Apps preview access is delayed or denied]** → The app still works through `adb shell cmd app_function` for development. The docs state the dependency on Google's approval.
- **[Platform assumptions not yet verified]** Group 1 is a spike that checks these before the app is built:
  - optional and nullable String parameters, an Int item number, and KDoc-derived descriptions;
  - whether the latest `androidx.appfunctions` uses an `AppFunctionService` subclass or KSP-generated wiring;
  - `adb shell cmd app_function` listing and invocation;
  - plain-String results being read out by Gemini;
  - Gemini's call deadline compared with the 12-second budget;
  - Gemini invoking functions with the device locked or unlocked;
  - Hungarian prompts, and whether the device locale matches the conversation language;
  - the camera app decoding the QR to copyable text;
  - Connected Console asset requirements (capabilities, prompts, policy URLs), and whether one Play app links to exactly one Connected App;
  - `clearPrimaryClip()` from the focused app, without a paste toast blocking;
  - whether camera or Lens QR decoding stays on the device or enters Lens history (if it is uploaded, the docs advise a different scanner);
  - whether `androidx.appfunctions` has a stable release, or only an alpha that must be pinned;
  - whether an internal-testing-track upload is enough to link a Connected App and receive live Gemini calls;
  - Keystore decryption (unlocked-device-required) from a bound `AppFunctionService` with no activity, and key invalidation when the screen lock is removed;
  - network access of a bound `AppFunctionService` under Doze, Battery Saver and restricted background data.
- **[Clipboard history and sync keep the token]** (Gboard or Samsung history, cross-device clipboard) → `clearPrimaryClip` does not reach them. The docs advise the QR route and clearing keyboard history. Accepted.
- **[Gemini calls a write function without asking the user]** → The worst case is one unwanted follow-up prompt or answer in an existing session:
  - the server confines the token to five roads;
  - an ambiguous session name sends nothing;
  - slash commands are refused;
  - the dashboard shows everything that was sent.
- **[A prompt makes the agent run tools]** → This is inherent to prompting a session, and it is the same as typing the prompt in the dashboard. Accepted.
- **[A long-lived bearer on a lost phone]** → Keystore with unlock required, and revoke in Paired devices (documented).
- **[Minting over Tailscale `https` records the device as exposed]** (forwarding headers; `bearer-device-auth` "Plaintext bearer exposure is recorded") → This is informational only for non-bridge tokens. Accepted and documented.
- **[A trusted network admits the phone without any token]** In legacy trust mode, a phone whose Tailscale address is in `trustedNetworks` or `auth.bypassHosts` reaches every road anonymously. Revoking a token does not stop that, and an unrecognised token is admitted anonymously (Context). → The docs tell the operator to remove phone addresses from trusted networks, or use `pair` trust mode, before relying on voice scoping.
- **[The identity plane is enforced on a server]** → Device bearers get `401 sign_in_required` (`packages/server/src/identity/identity-floor.ts`). The app reports this as unsupported. Out of scope.
- **[AppFunctions library churn]** → Pin exact versions. Keep the service a thin adapter over `:core`.

## Migration Plan

- **Server:** additive. Existing rows have no purpose and behave unchanged.
- **Rollback hazard:** older server code does not know `purpose: "voice"`, so it would treat a voice row as a plain `control` bearer. Revoked rows are held and restorable. Rollback order is therefore:
  1. Revoke every voice device in Paired devices.
  2. Delete each one permanently (`DELETE /api/paired-devices/revoked/:id`, "Delete now").
  3. Downgrade the server.

  The docs page states this.
- **App:** install it from the Play internal track. Rollback is uninstalling the app and revoking the voice devices.

## Seams under test

- **`POST /api/paired-devices` + `fastify.inject`** (existing, as in the bridge-purpose tests): catches voice mint validation. Misses the UI.
- **Purpose gate via `fastify.inject` on real routes** (existing seam of `createRouteTierGate` tests): catches the allowlist, exemption ordering, operator-only pass-through, the prompt-body and answer-type checks, and cookie confinement.
- **`host.verifyDeviceTokenTier` service** (existing): catches that voice rows are not MCP devices. It is defence in depth only.
- **Settings › Paired devices UI via Playwright (L3)** (existing e2e harness): catches the voice option, the fixed tier, https-only choices, the QR-only result, the Voice badge and the unchanged MCP flow, against a real mint.
- **Voice gate on `/mcp` via `fastify.inject`** with the mcp plugin mounted: catches the `403` on `/mcp`, `/mcp/observe` and `/mcp/control`.
- **`:core` `DashboardApi` fake** (new; the boundary between pure logic and Android HTTP): catches request shapes, status mapping, fan-out, partial failure and deadlines. Misses real TLS.
- **`:core` `ProfileRules` (incl. setup-string parsing), `ErrorMapper`, `ConnectionTest`, `SessionMatcher`, `AnswerNormaliser`, `ListingSnapshot`, `ResultPhraser`** (new, pure; `ConnectionTest` runs over the `DashboardApi` fake): table tests. They miss how Gemini paraphrases.
- **`AppFunctionService` via adb** (manual, on device): catches registration and argument binding. Misses Gemini intent routing.

## Open Questions

- The exact `androidx.appfunctions` and KSP versions. Pick the latest stable at implementation.
- Where the privacy policy and terms pages are hosted (`site/` or GitHub Pages).
