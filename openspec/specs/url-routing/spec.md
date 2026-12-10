## Purpose

URL routing for the dashboard SPA — defines the route table, deep-link / refresh handling, history navigation, and the contract for sidebar-triggered overlays vs URL-route views.

## Requirements

### Requirement: Route definitions
The client SHALL define routes for `/` (landing page) and `/session/:id` (session view). Any unmatched route SHALL redirect to `/`.

#### Scenario: Navigate to root
- **WHEN** user navigates to `/`
- **THEN** the landing page is displayed with the sidebar and an empty main area showing a "Select a session" hint

#### Scenario: Navigate to session route
- **WHEN** user navigates to `/session/:id` where `:id` is a valid session ID
- **THEN** that session's chat view is displayed and the session is highlighted in the sidebar

#### Scenario: Navigate to unknown route
- **WHEN** user navigates to an unrecognized path (e.g., `/foo/bar`)
- **THEN** the app redirects to `/`

### Requirement: URL-derived session selection
The selected session ID SHALL be derived from the URL path parameter, not from component state. All downstream components SHALL receive `selectedId` the same way as before.

#### Scenario: selectedId from URL
- **WHEN** the current URL is `/session/abc-123`
- **THEN** `selectedId` is `abc-123` and passed to all child components

#### Scenario: No selectedId at root
- **WHEN** the current URL is `/`
- **THEN** `selectedId` is `undefined`

### Requirement: Session selection navigates via push
Clicking a session in the sidebar SHALL navigate to `/session/:id` using push history (not replace).

#### Scenario: Click session in sidebar
- **WHEN** user clicks a session card in the sidebar
- **THEN** the browser URL changes to `/session/:id` and a new history entry is created

#### Scenario: Browser back after session selection
- **WHEN** user selects session A, then session B, then presses browser back
- **THEN** the URL returns to `/session/<sessionA-id>` and session A is displayed

### Requirement: Back navigation button
The session header and overlay headers SHALL display a back button. The back action (back button on desktop and mobile, plus the mobile swipe-back gesture) SHALL be **depth-aware**: one back invocation moves exactly one shell depth toward the list, where depth is `getMobileDepth` (0 = list / cards, 1 = detail, 2 = overlay).

Route depth and parent SHALL be resolved from an ordered `RouteDescriptor` table (`{ pattern, depth, computeParent }`), NOT a hardcoded route switch. Resolution SHALL be most-specific-first, first-match-wins. The table SHALL be the union of (a) static descriptors for core routes and (b) descriptors contributed by plugin `shell-overlay-route` claims. `routeDepth(url)` SHALL return the matched descriptor's depth, or 0 when no descriptor matches. A route that resolves to depth 0 is the card list; a route with no matching descriptor SHALL be treated as depth 0.

Modal routes (`/settings`, `/settings/:page`, `/tunnel-setup`) are entered from a launching route and SHALL return to it. The Settings panel and tunnel-setup back affordances SHALL delegate to the shared depth-aware back action; they SHALL NOT hardcode a fixed `/` destination.

The back action SHALL resolve its target as follows:
- When the current route is a modal route AND the app's tracked in-app navigation stack has a predecessor, it SHALL return to the launching route **regardless of the predecessor's depth** (a modal is same-depth with its launcher, so the strictly-shallower fast-path below never fires for it). A single `window.history.back()` satisfies this ONLY when the surface has not pushed history entries of its own; a surface with internal navigation (e.g. the settings panel's page rail) SHALL unwind its own entries so one dismissal leaves the surface entirely rather than stepping back within it.
- It MAY invoke `window.history.back()` as a fast-path ONLY when the app's tracked in-app navigation stack proves the entry it would return to is an in-app route whose depth is strictly shallower than the current depth.
- Otherwise it SHALL navigate explicitly to the computed parent route `computeBackTarget(currentRoute)`, which returns the matched descriptor's `computeParent(...)` result, or the depth default when no `computeParent` is declared:
  - Depth 1 (`/session/:id`, `/folder/:cwd/...`, `/settings`, `/tunnel-setup`, and depth-1 plugin routes) → `/`.
  - A plugin route nested under a `/folder/:cwd` or `/session/:id` parent SHALL NOT be declared `depth: 1`. The history fast-path requires a *strictly shallower* predecessor, so a surface declared at the same depth as its own parent loses the fast-path and falls through to the depth-1 default `/` — ejecting the user from the folder or session it was opened from. Such routes SHALL declare `depth: 2` plus a `parentPath` naming that parent, which resolves correctly on both the in-app and cold-load paths.
  - Depth 2 `/session/:id/diff` → `/session/:id` (strip the `/diff` segment).
  - Depth 2 `/session/:id/editor` → `/session/:id` (internal Monaco editor pane, opened from a file-read preview's "Open").
  - Depth 2 overlays whose URL does not encode their launching detail (`/folder/:cwd/openspec/*`, `/folder/:cwd/pi-resources`, `/pi-resource?…`) → `/`.
  - Depth 2 plugin routes with a declared `parentPath` → that parent (params interpolated from the current match); when the current URL cannot supply a `parentPath` `:param`, `computeParent` SHALL degrade to `/` and the launching route SHALL instead be reached via the tracked-predecessor fast-path. This degradation is a safety net for third-party manifests; bundled plugin claims SHALL declare a `parentPath` their own `path` can satisfy.
  - Depth 0 → no-op.

The back action SHALL NEVER land on a sibling route of the same depth that was not the launching route (e.g. an unrelated `/session/:id`) and SHALL NEVER navigate outside the dashboard application. The app SHALL maintain the tracked navigation stack by appending each navigation (tagged with its derived depth), overwriting the stack top on `replace`-style navigations, and realigning on `popstate`.

The tracker SHALL record navigations regardless of how they are issued — through the app's wrapped `navigate` OR through a component's direct history mutation (a plugin using wouter's raw `useLocation`, a wouter `<Link>`, or session-card routing). To capture the latter, `initNavTracker` SHALL patch `history.pushState`/`replaceState` (composing over any existing patch, e.g. wouter's) so an untracked navigation into a depth-2 plugin overlay still records its shallower launching predecessor, letting the `history.back()` fast-path return there instead of falling back to `/`. The patch SHALL be reverted on teardown and its restore SHALL be idempotent.

#### Scenario: Back from chat returns to cards regardless of prior chats
- **GIVEN** the user navigated `/` → `/session/A` → `/session/B` (both depth 1)
- **AND** the viewport is mobile so `/session/B` renders at depth 1
- **WHEN** the user invokes the depth-aware back action
- **THEN** the URL SHALL resolve to `/` (cards), not to `/session/A`

#### Scenario: Core route depth resolves via the descriptor table
- **GIVEN** the descriptor table migrated from the prior hardcoded switch
- **WHEN** `routeDepth` is evaluated for `/session/abc/diff`, `/folder/CWD/settings/instructions`, and `/folder/CWD/openspec/specs`
- **THEN** it SHALL return `2`, `1`, and `2` respectively, matching pre-migration behavior

#### Scenario: Plugin overlay route resolves to a defined depth (no dead no-op)
- **GIVEN** a plugin `shell-overlay-route` claim declaring `path: "/folder/:encodedCwd/automations"` with `depth: 2` and `parentPath: "/folder/:encodedCwd"`
- **WHEN** the user is on `/folder/CWD/automations` and invokes the depth-aware back action
- **THEN** `routeDepth` SHALL return `2` (not `0`)
- **AND** the back action SHALL resolve to `/folder/CWD` rather than early-returning as a no-op

#### Scenario: A folder-scoped claim declared at depth 1 ejects to the card list
- **GIVEN** a plugin claim declaring `path: "/folder/:encodedCwd/thing"` with `depth: 1`
- **AND** the user reached it from `/folder/CWD` (also depth 1)
- **WHEN** the user invokes the depth-aware back action
- **THEN** the strictly-shallower fast-path SHALL NOT fire
- **AND** the back target SHALL be `/`, demonstrating why such claims declare `depth: 2` with a `parentPath`

#### Scenario: Plugin overlay route with an interpolable parent returns to it
- **GIVEN** a plugin claim declaring `path: "/folder/:encodedCwd/thing/:id"` with `depth: 2` and `parentPath: "/folder/:encodedCwd/thing"`
- **AND** the current URL supplies `:encodedCwd`
- **WHEN** the user invokes the depth-aware back action with no tracked predecessor
- **THEN** `computeParent` SHALL interpolate `:encodedCwd` and navigate to `/folder/<cwd>/thing`

#### Scenario: Core editor overlay backs to its session
- **GIVEN** the user opened the internal editor at `/session/abc/editor?file=AGENTS.md` from a file-read preview
- **WHEN** the user invokes the depth-aware back action
- **THEN** `routeDepth` SHALL return `2`
- **AND** `computeBackTarget` SHALL return `/session/abc`

#### Scenario: Untracked navigation into a plugin overlay is still recorded
- **GIVEN** a component navigates via wouter's raw `useLocation` (a direct `history.pushState`) from `/session/abc` (depth 1) into a depth-2 plugin overlay, bypassing the app's wrapped `navigate`
- **WHEN** the user invokes the depth-aware back action
- **THEN** the tracker (having observed the `pushState`) SHALL expose `/session/abc` as a strictly-shallower predecessor
- **AND** the back action SHALL invoke `window.history.back()` returning to `/session/abc`, NOT navigate to `/`

#### Scenario: Run monitor back returns to its launching route
- **GIVEN** the user opened `/folder/<encoded /Users/u/proj>/automations/run/S` (depth 2) from the board `/folder/<encoded /Users/u/proj>/automations` (depth 2)
- **WHEN** the user invokes the depth-aware back action
- **THEN** the back action SHALL return to the board
- **AND** the back action SHALL NOT land on `/`
- **AND** on a cold load with no tracked predecessor, `computeParent` SHALL interpolate `:encodedCwd` from the run URL and resolve to the board directly

### Requirement: Content-view dismissal stays on the session
Dismissing a plugin content-view (e.g. the flows-plugin flow YAML preview) SHALL reveal the session's default chat detail at the same `/session/:id` URL and SHALL NOT navigate the application away from the session. The content-view overlays the chat gated by plugin UI state, not by a route; the shell-provided `onClose` for the `content-view` slot SHALL NOT navigate to `/`.

#### Scenario: Closing the flow YAML preview returns to the chat
- **GIVEN** the user is on `/session/abc` and opens the flow YAML preview
- **WHEN** the user presses the preview's back button
- **THEN** the preview SHALL be dismissed and the chat detail SHALL be displayed
- **AND** the URL SHALL remain `/session/abc`
- **AND** the application SHALL NOT navigate to `/`

### Requirement: Deep-link session on refresh
When the page is loaded at `/session/:id` (including `/diff` and `/editor`), the app SHALL resolve the id after the connection's first `sessions_snapshot`, asking the server (`GET /api/sessions?id=`) when no held session matches. An id the server does not know SHALL render an inline "Session not found" state with the URL unchanged; a session that was held and is then archived, or absent after a server switch, SHALL still redirect to `/`. A resolved id SHALL stay selected across reconnects. `/session/:id?archived=1` is exempt. Scope: `/session/*` only.

#### Scenario: Refresh at session URL
- **WHEN** user refreshes the page at `/session/abc-123`
- **THEN** once sessions load via WebSocket, session `abc-123` is selected and its chat is displayed

#### Scenario: Refresh at session URL with unknown ID
- **WHEN** user loads `/session/unknown-id` and no live session has that id or a unique prefix match after the first `sessions_snapshot`
- **THEN** the content area SHALL render the "Session not found" state showing `unknown-id` and a "Back to sessions" action
- **AND** the URL SHALL remain `/session/unknown-id`
- **AND** the app SHALL NOT navigate to `/`

#### Scenario: Ended session outside the snapshot window
- **WHEN** user loads `/session/<id>` for an ended session listed by `GET /api/sessions` but absent from the connection's `sessions_snapshot`
- **THEN** the app SHALL fetch it via `GET /api/sessions?id=<id>`, add it to the held sessions, and render that session

#### Scenario: Lookup failure
- **WHEN** the `GET /api/sessions?id=` lookup fails with a network error or 5xx
- **THEN** the "Session not found" state SHALL render with a retry action and the app SHALL NOT navigate to `/`

#### Scenario: Lookup requires sign-in
- **WHEN** the `GET /api/sessions?id=` lookup returns 401 or 403
- **THEN** the app SHALL follow its existing sign-in redirect and SHALL NOT render the "Session not found" state

#### Scenario: Reconnect keeps the open session
- **WHEN** user is viewing resolved session `abc-123` and the WebSocket reconnects
- **THEN** the session view SHALL stay mounted for `abc-123` while the new snapshot is pending, and SHALL NOT show the landing page, the pending placeholder or the "Session not found" state

#### Scenario: Reconnect while viewing a looked-up ended session
- **WHEN** user is viewing an ended session that was added by the server lookup and the WebSocket reconnects with a snapshot that omits it
- **THEN** the app SHALL look it up again and keep showing it, and SHALL NOT navigate to `/`

#### Scenario: Pending placeholder
- **WHEN** a never-resolved session route is waiting for the snapshot or the lookup
- **THEN** a neutral resolving placeholder SHALL render in the session content area

#### Scenario: Unknown ID on the desktop diff route
- **WHEN** a viewport of at least 768 px loads `/session/unknown-id/diff` and the server knows no such session
- **THEN** the "Session not found" state SHALL render instead of the diff view and no diff request SHALL be made for `unknown-id`

#### Scenario: Unknown ID on the editor route
- **WHEN** user loads `/session/unknown-id/editor` and the server knows no such session
- **THEN** the "Session not found" state SHALL render instead of the editor

#### Scenario: Unknown ID on the mobile diff route
- **WHEN** a viewport below 768 px loads `/session/unknown-id/diff` and the id matches no live session after the first `sessions_snapshot`
- **THEN** the "Session not found" state SHALL render instead of the diff view

#### Scenario: Unknown ID with zero live sessions
- **WHEN** user loads `/session/unknown-id` and the first `sessions_snapshot` contains no sessions
- **THEN** the "Session not found" state SHALL render (not an empty detail pane)

#### Scenario: Not found is not shown before the snapshot
- **WHEN** user loads `/session/abc-123` and the connection's first `sessions_snapshot` has not yet arrived
- **THEN** the "Session not found" state SHALL NOT render

#### Scenario: Session archived while viewing
- **WHEN** user is viewing held session `abc-123` and it is archived
- **THEN** the app SHALL navigate to `/` and SHALL NOT render the "Session not found" state

#### Scenario: Session ended while viewing
- **WHEN** user is viewing held session `abc-123` and it receives `session_removed`
- **THEN** the session SHALL stay displayed as ended and the app SHALL NOT navigate

#### Scenario: Server switch away from an open session
- **WHEN** user is viewing held session `abc-123` and switches to another dashboard server whose snapshot lacks it
- **THEN** the app SHALL navigate to `/`

#### Scenario: No subscription before resolution
- **WHEN** user loads `/session/abc-123` and the connection is open but the first `sessions_snapshot` has not arrived
- **THEN** no session subscription SHALL be sent for `abc-123` until resolution completes

#### Scenario: Archived read-only deep link is exempt
- **WHEN** user loads `/session/old-id?archived=1` and `old-id` is not a live session
- **THEN** the archived read-only view SHALL render and the "Session not found" state SHALL NOT render

#### Scenario: Back to sessions
- **WHEN** the "Session not found" state is shown and the user activates "Back to sessions"
- **THEN** the app SHALL navigate to `/`

### Requirement: SPA fallback on server
The server SHALL return `index.html` for any GET request that does not match a static file, API endpoint, or WebSocket path, except under the API namespace. A request that the network guard admits, whose path in either of the network guard's views (raw, or decoded and dot-segment resolved) is `/api` or starts with `/api/`, and that matches no route SHALL be answered with HTTP 404 and a JSON body `{ "success": false, "error": "not_found", "message": "<text naming the method and path>" }`, for every method, in production mode, in development mode, and when no client build is present. A request path that the static file handler or the network guard refuses before routing (a dot-segment spelling when a client build is served, or an unparseable path) keeps that refusal; it is never answered with `index.html` and never forwarded to Vite. In development mode such a request SHALL NOT be forwarded to the Vite dev server.

#### Scenario: Server serves index.html for client routes
- **WHEN** a GET request is made to `/session/abc-123`
- **THEN** the server responds with `index.html` (HTTP 200)

#### Scenario: Server still serves static files
- **WHEN** a GET request is made to `/assets/main.js`
- **THEN** the server responds with the actual static file

#### Scenario: Unknown API path is a JSON 404
- **WHEN** a GET request the network guard admits is made to `/api/does-not-exist`
- **THEN** the server responds 404 with `content-type: application/json` and `error: "not_found"`
- **AND** the body is not `index.html`

#### Scenario: Encoded API path is a JSON 404
- **WHEN** an admitted GET request is made to `/%61pi/does-not-exist`
- **THEN** the server responds 404 with a JSON body, not `index.html`

#### Scenario: Dotted API path is a JSON 404
- **WHEN** an admitted GET request is made to `/x/../api/does-not-exist`
- **THEN** the server does not answer with `index.html` and does not forward it to Vite
- **AND** the answer is a JSON 404, or the static file handler's 403 refusal when a client build is served

#### Scenario: Unknown API path in development mode
- **WHEN** the server runs with `--dev` and the Vite dev server is up
- **AND** a GET request is made to `/api/does-not-exist`
- **THEN** the server responds 404 with a JSON body
- **AND** the request is not forwarded to Vite

#### Scenario: Registered API routes are unaffected
- **WHEN** a GET request is made to a registered route such as `/api/health` or a plugin route under `/api/plugins/`
- **THEN** that route answers as before

### Requirement: Mobile depth derives from route matches
The mobile `getMobileDepth` SHALL derive depth from `useRoute` match flags, not from `useState` overlay flags. Specifically:
- Depth 0 (list) when only `/` matches
- Depth 1 (detail) when `/session/:id`, `/folder/:cwd/...`, `/terminal/:id`, `/settings`, or `/tunnel-setup` matches without an overlay sub-route
- Depth 2 (preview) when any of the new overlay routes match
- Exception: when the matched route is a `shell-overlay-route` claim with `presentation: "content"`, depth SHALL be the claim's declared `depth` (`getMobileDepth` input `overlayDepth`), which takes precedence over the overlay-route depth 2. Claims with any other presentation keep depth 2.

#### Scenario: Depth 2 on overlay route
- **WHEN** the URL is `/folder/:encodedCwd/openspec/:changeName/:artifactId` on mobile
- **THEN** `getMobileDepth({ hasOverlayRoute: true, ... })` SHALL return `2`

#### Scenario: Settings route sets mobile depth to 1
- **WHEN** the current URL is `/settings` on a mobile viewport
- **THEN** `MobileShell` depth SHALL be 1 and the detail panel SHALL display the Settings page

#### Scenario: Tunnel setup route sets mobile depth to 1
- **WHEN** the current URL is `/tunnel-setup` on a mobile viewport
- **THEN** `MobileShell` depth SHALL be 1 and the detail panel SHALL display the Zrok Install Guide

#### Scenario: Folder terminals route sets mobile depth to 1
- **WHEN** the current URL is `/folder/:encodedCwd/terminals` on a mobile viewport
- **THEN** `MobileShell` depth SHALL be 1 and the detail panel SHALL display the TerminalsView for the decoded cwd

#### Scenario: Content claim declares its mobile depth
- **WHEN** the URL matches a `shell-overlay-route` claim with `presentation: "content"` and `depth: 1` on mobile
- **THEN** `getMobileDepth({ hasOverlayRoute: true, overlayDepth: 1, ... })` SHALL return `1`

### Requirement: Folder terminals route
The client SHALL define a route `/folder/:encodedCwd/terminals` that displays the TerminalsView for the decoded folder path. The `encodedCwd` SHALL be base64url-encoded.

#### Scenario: Navigate to folder terminals
- **WHEN** user navigates to `/folder/:encodedCwd/terminals`
- **THEN** the TerminalsView SHALL be displayed for the decoded cwd
- **THEN** the folder group SHALL be visually indicated in the sidebar

#### Scenario: Invalid encoded cwd
- **WHEN** user navigates to `/folder/invalid-base64/terminals`
- **THEN** the app SHALL redirect to `/`

### Requirement: Folder editor route
The client SHALL define a route `/folder/:encodedCwd/editor` that displays the EditorView for the decoded folder path.

#### Scenario: Navigate to folder editor
- **WHEN** user navigates to `/folder/:encodedCwd/editor`
- **THEN** the EditorView SHALL be displayed for the decoded cwd

### Requirement: OpenSpec proposal preview route
The client SHALL define a route `/folder/:encodedCwd/openspec/:changeName/:artifactId` that renders the OpenSpec proposal preview for the specified change and artifact. `:encodedCwd` is base64url-encoded via `encodeFolderPath`. `:changeName` and `:artifactId` are `encodeURIComponent`-encoded. The preview SHALL NOT render when `:changeName` is `archive`; that path space belongs to the archive routes.

#### Scenario: Direct navigation to preview URL
- **WHEN** user navigates to `/folder/:encodedCwd/openspec/my-change/proposal`
- **THEN** the OpenSpecPreview component SHALL be rendered with `cwd`, `changeName="my-change"`, and `initialArtifact="proposal"` derived from the URL

#### Scenario: Refresh on preview URL
- **WHEN** user refreshes the page at the preview URL with no in-memory state
- **THEN** the page SHALL show a loading state until WebSocket replay populates `openspecMap`
- **THEN** the preview SHALL render once data is available

#### Scenario: Invalid change name in URL
- **WHEN** user navigates to a preview URL with a `:changeName` that does not exist in the folder's openspec data
- **THEN** the page SHALL render a "Not found" inline component with a back button — NOT redirect to `/` automatically

### Requirement: OpenSpec archive browser route
The client SHALL define a route `/folder/:encodedCwd/openspec/archive` that renders the archive browser for the specified folder.

#### Scenario: Navigate to archive URL
- **WHEN** user navigates to `/folder/:encodedCwd/openspec/archive`
- **THEN** ArchiveBrowserView SHALL be rendered with the decoded `cwd`

### Requirement: OpenSpec specs browser route
The client SHALL define a route `/folder/:encodedCwd/openspec/specs` that renders the specs browser for the specified folder.

#### Scenario: Navigate to specs URL
- **WHEN** user navigates to `/folder/:encodedCwd/openspec/specs`
- **THEN** SpecsBrowserView SHALL be rendered with the decoded `cwd`

### Requirement: Pi resources index route
The client SHALL define a route `/folder/:encodedCwd/pi-resources` that renders the pi resources browser for the specified folder.

#### Scenario: Navigate to pi-resources URL
- **WHEN** user navigates to `/folder/:encodedCwd/pi-resources`
- **THEN** PiResourcesView SHALL be rendered with the decoded `cwd`

### Requirement: Pi resource file preview route
The client SHALL define a route `/pi-resource` that accepts query parameters `path` (URL-encoded absolute filesystem path) and `title` (URL-encoded display title) and renders the resource file preview.

#### Scenario: Navigate to pi-resource URL
- **WHEN** user navigates to `/pi-resource?path=...&title=...`
- **THEN** MarkdownPreviewView SHALL be rendered with content fetched via `/api/pi-resource-file?path=...`
- **AND** the page header SHALL display the decoded `title`

#### Scenario: Missing path parameter
- **WHEN** user navigates to `/pi-resource` without a `path` query parameter
- **THEN** the page SHALL redirect to `/`

### Requirement: Session file diff route
The client SHALL define a route `/session/:id/diff` that renders the file diff view for the specified session.

#### Scenario: Navigate to diff URL
- **WHEN** user navigates to `/session/abc/diff`
- **THEN** FileDiffView SHALL be rendered for session `abc`
- **AND** the diff data SHALL be fetched via `/api/session-diff?sessionId=abc`

### Requirement: Shell overlay URL reflects current state
For every full-content-area view owned by the shell (i.e. excluding plugin-contributed `content-view` claims), the current URL SHALL be the single source of truth for which view is rendered. Shell components SHALL NOT keep parallel `useState` flags that determine which overlay is active. State derivable from the URL (cwd, change name, artifact id, session id, query params) SHALL be read from `useRoute` params or `URLSearchParams`, not from in-memory copies.

#### Scenario: URL is sole source of truth for shell overlays
- **GIVEN** any shell overlay route in the proposal table is the current URL
- **WHEN** the page is hard-refreshed
- **THEN** the same overlay SHALL re-render once any required async data resolves
- **AND** no `useState` flag in `App.tsx` or `useContentViews` SHALL gate that rendering

#### Scenario: Plugin-owned overlays remain out of scope
- **GIVEN** a plugin contributes a `content-view` claim selected by predicate (e.g. `flows-plugin`'s `FlowAgentDetailClaim` / `FlowArchitectDetailClaim` / `FlowYamlPreviewClaim`)
- **WHEN** that overlay is active
- **THEN** the URL is NOT required to reflect it under this requirement
- **AND** a follow-up change covers URL participation for plugin claims

### Requirement: Sidebar interactions push onto browser history
Every sidebar action that opens a shell-owned content-area view (OpenSpec artifact letters, pi-resource links, archive browser, specs browser, file-diff toggle) SHALL invoke `navigate(<route>)` with default push semantics. Replace semantics SHALL NOT be used unless explicitly required for an invalid-URL redirect.

#### Scenario: Sidebar action grows browser history
- **GIVEN** the user is on any URL with `window.history.length === N`
- **WHEN** the user clicks any sidebar action that opens a shell-owned content-area view
- **THEN** `window.history.length` SHALL become `N + 1` (push, not replace)

### Requirement: Plugin-owned overlay routes are dispatched exclusively via `shell-overlay-route`

URL routes that belong to a plugin (full-screen pages mounted at the top of the shell, e.g. subagent detail page, flow agent popout, future plugin overlays) SHALL be dispatched via the `shell-overlay-route` slot. The shell (`packages/client/src/App.tsx`) SHALL:

- NOT contain any `useRoute(<plugin-owned-path>)` call for plugin pages.
- NOT import any plugin page component (`SubagentDetailPage`, `SubagentDetailClaim`, `FlowAgentPopoutPage`, `*PopoutClaim`, or equivalent).
- Mount exactly one `<ShellOverlayRouteSlot>` at the top of the desktop overlay switch.
- Mount exactly one `<ShellOverlayRouteSlot>` inside `MobileShell.detailPanel`.
- Treat the slot's match state as the single source of truth for "is a plugin overlay active?" via `useShellOverlayRouteMatched()`.

When a plugin overlay claim matches, the slot's element SHALL render as the top-level content for that layout. The shell SHALL NOT fall through to `LandingPage`, `sessionDetail`, or any plugin-content-view slot for that URL.

Pre-existing direct-dispatch code in App.tsx for the subagent page (the `useRoute("/session/:sessionId/subagent/:agentId")` call, its decoded params, its cold-open subscribe effect, and both desktop+mobile dispatch arms) SHALL be removed.

#### Scenario: Desktop deep-link to a plugin overlay route renders the claim

- **GIVEN** the viewport is at desktop width
- **AND** the subagents-plugin has registered a `shell-overlay-route` claim with `config.path: "/session/:sessionId/subagent/:agentId"`
- **WHEN** the URL is `/session/sess_1/subagent/agent_x`
- **THEN** `<ShellOverlayRouteSlot>` SHALL render the subagents-plugin's claim component as the top-level content
- **AND** `LandingPage` SHALL NOT be rendered
- **AND** no session-detail JSX gated by `selectedId` SHALL be rendered

#### Scenario: Mobile deep-link to a plugin overlay route renders the claim

- **GIVEN** the viewport is at mobile width
- **WHEN** the URL is `/session/sess_1/flow/my-pipe/agent/agent_3`
- **THEN** `MobileShell.detailPanel` SHALL render the flows-plugin's claim component via the slot consumer
- **AND** `LandingPage` SHALL NOT be rendered inside `detailPanel`

#### Scenario: No matching overlay claim falls through cleanly

- **WHEN** the URL has no matching `shell-overlay-route` claim
- **THEN** `<ShellOverlayRouteSlot>` SHALL render `null`
- **AND** the shell SHALL render the next branch in its dispatch chain (folder view, session detail, landing) as before

#### Scenario: Shell static-analysis ban

- **WHEN** static analysis (or a repo-lint test) inspects `packages/client/src/App.tsx`
- **THEN** the file SHALL NOT contain `from "@blackbelt-technology/pi-dashboard-subagents-plugin"` imports for `SubagentDetailPage` or `SubagentDetailClaim`
- **AND** the file SHALL NOT contain `from "@blackbelt-technology/pi-dashboard-flows-plugin"` imports for `FlowAgentPopoutPage` or `FlowAgentPopoutClaim`
- **AND** the file SHALL NOT contain a `useRoute` call whose path begins with a plugin-owned namespace (`/session/:*/subagent/...`, `/session/:*/flow/...`)

#### Scenario: Single slot mount per layout

- **WHEN** static analysis scans `packages/client/src/App.tsx`
- **THEN** the file SHALL contain at most two `<ShellOverlayRouteSlot` JSX mounts (one for the desktop overlay switch, one for `MobileShell.detailPanel`)

### Requirement: Artifact tab reflected in URL segment
The `:artifactId` segment of `/folder/:encodedCwd/openspec/:changeName/:artifactId` SHALL stay in sync with the artifact tab visible in the OpenSpec preview. Switching tabs SHALL navigate via push history (mirroring "Session selection navigates via push"), so each artifact view is a discrete, shareable, refresh-safe history entry. The visible tab SHALL be derived from this segment, making the URL the single source of truth for which artifact within a change is shown.

#### Scenario: Tab switch pushes a new history entry
- **WHEN** the user is at `/folder/:cwd/openspec/my-change/proposal` and clicks the design tab
- **THEN** the URL SHALL change to `/folder/:cwd/openspec/my-change/design`
- **AND** a new browser history entry SHALL be created (push, not replace)

#### Scenario: Back walks artifact history
- **WHEN** the user navigates proposal → design → specs within one change and presses browser Back twice
- **THEN** the URL SHALL return first to the design artifact, then to the proposal artifact

#### Scenario: Tab switching pushes history so browser Back walks artifacts
- **WHEN** the user switches artifact tabs any number of times and then presses the **browser Back** button
- **THEN** the browser's native `window.history.back()` SHALL step to the previously viewed artifact tab (history length is greater than 1)
- **AND** the in-app depth-aware back button (`Back navigation button` requirement) SHALL instead move exactly one shell depth up via `computeBackTarget`, never landing on a sibling artifact tab

### Requirement: Route-backed overlay container

A converted surface SHALL keep its URL as the addressing contract and SHALL choose its container as a rendering decision independent of that URL. On desktop a converted surface SHALL render in a `Dialog` over a scrim over a pinned background underlay. On mobile it SHALL render inside `MobileShell` at its declared depth.

A matched overlay SHALL NOT render any lower-priority branch **derived from the current location** — session detail, landing, or otherwise. Exactly one branch SHALL be derived from the URL at any time.

The launching route SHALL nevertheless remain visible behind the dialog, rendered as a **pinned background underlay** from a location source independent of `window.location`. The background path SHALL be captured at navigation time and frozen for the overlay's lifetime; on a cold load, where no background was captured, it SHALL be synthesized from `computeBackTarget` of the current route. The underlay SHALL be `aria-hidden`, outside the overlay's focus trap, and non-interactive, and its scroll position SHALL be retained for the overlay's lifetime.

Where the frozen background path ceases to be valid while the overlay is open (its session ended, its folder was removed), the underlay MAY render stale or empty state; dismissal SHALL still navigate to the launching route and resolve through the normal route-matching path.

The guarantee this requirement makes is about **dismissal**, not visibility: dismissing a converted surface SHALL return to the route that launched it.

The following surfaces SHALL be route-backed overlays. Page ids inside these patterns are governed by `settings-panel` and `directory-settings-page`; retired page ids `replace`-redirect to their new pages (see "Retired settings page ids redirect to their new pages"):

- `/settings/:page?/:sub?` (the second segment is read for `plugins`, `services` and `library`)
- `/folder/:cwd/settings/:page?/:sub?` (the page segment is optional; it defaults to `add-ons`; the second segment is read only for `library`; the legacy segment `packages` replace-redirects to `add-ons`)
- `/folder/:cwd/openspec/:changeName/:artifactId`
- `/folder/:cwd/view?path=`
- `/pi-view?url=`
- `/pi-resource?path=`
- `/tunnel-setup`

For each converted surface, the path, its deep link, its browser back button, and its `RouteDescriptor` depth SHALL be preserved exactly. Converting a container SHALL NOT require a change to any e2e `goto(...)` target or to any spec that names one of these paths.

`/folder/:cwd/openspec` (the kanban board) SHALL remain a full page; a board requires horizontal width that a dialog would constrain. `/session/:id/diff` and `/session/:id/editor` SHALL remain full routes and SHALL NOT be dialog-ised; they are read-while-working surfaces. `/pair` SHALL be untouched, as it branches before the router mounts and never enters it.

Dismissing a converted surface — backdrop click, `Esc`, or its close affordance — SHALL mean *leave this surface*, returning to the route that launched it. It SHALL NOT be specified as a single `history.back()` step: a surface that pushes history entries for its own internal navigation would otherwise land on its own earlier state with the container still open. The renderer SHALL unwind the surface's own pushed entries, or navigate directly to the tracked launching route. When no tracked predecessor exists (cold load), the target SHALL be resolved from the `RouteDescriptor` table.

#### Scenario: Settings deep link is unchanged by the container swap

- **WHEN** a client navigates directly to `/settings/security-overview` on a desktop viewport
- **THEN** the settings surface SHALL render at that URL
- **AND** the URL SHALL remain `/settings/security-overview`
- **AND** a direct load of the retired `/settings/security` SHALL `replace`-redirect to `/settings/security-overview`

#### Scenario: Opening settings from a session keeps the session visible behind it

- **GIVEN** the user is on `/session/abc` on a desktop viewport
- **WHEN** the user opens `/settings/appearance`
- **THEN** the settings surface SHALL render in a dialog over a scrim
- **AND** the session detail SHALL be rendered behind it as the pinned underlay, `aria-hidden` and non-interactive
- **AND** the session detail SHALL be derived from the frozen background path `/session/abc`, NOT from the current location

#### Scenario: Cold-loaded overlay synthesizes its underlay from the back target

- **GIVEN** no in-app navigation has occurred in this document
- **WHEN** the user loads `/settings/security-overview` directly
- **THEN** the settings surface SHALL render in a dialog over a scrim
- **AND** the underlay SHALL be rendered from `computeBackTarget("/settings/security-overview")`
- **AND** dismissal SHALL NOT be a no-op

#### Scenario: Dismissing settings returns to the launching route

- **GIVEN** the user opened `/settings/appearance` from `/session/abc`
- **WHEN** the user presses `Esc` (with the settings search box empty)
- **THEN** the URL SHALL return to `/session/abc`

#### Scenario: Dismissal leaves the surface even after internal navigation

- **GIVEN** the user opened `/settings/appearance` from `/session/abc`
- **AND** navigated within the surface to `/settings/plugins/x`, which pushes a history entry
- **WHEN** the user presses `Esc`
- **THEN** the surface SHALL be dismissed entirely
- **AND** the URL SHALL return to `/session/abc`, NOT to `/settings/appearance`

#### Scenario: Navigating to a route the overlay owns switches in place

- **GIVEN** the user opened `/settings/appearance` from `/session/abc`
- **WHEN** code inside the surface navigates to `/settings/remote-access`
- **THEN** the overlay container SHALL remain mounted rather than remounting
- **AND** the frozen background SHALL remain `/session/abc`
- **AND** state held by the surface SHALL survive the switch

#### Scenario: Navigating outside the overlay's ownership dismisses it

- **GIVEN** the user opened `/settings/appearance` from `/session/abc`
- **WHEN** code inside the surface navigates to `/session/def`
- **THEN** the overlay SHALL be dismissed, since the target is not a route it owns

#### Scenario: An in-overlay switch does not strand a live one-time code

- **GIVEN** a pairing surface holding a one-time code with a live TTL
- **WHEN** its empty state navigates to another page of the same overlay
- **THEN** the code SHALL NOT be discarded by a container remount

#### Scenario: Cold-loaded surface dismisses to its descriptor parent

- **GIVEN** a client navigates directly to `/settings/security-overview` with no tracked in-app predecessor
- **WHEN** the user dismisses the surface
- **THEN** the target SHALL be resolved from the `RouteDescriptor` table
- **AND** the dismissal SHALL NOT be a no-op

#### Scenario: A converted surface still resolves its declared depth

- **WHEN** `routeDepth` is evaluated for `/settings/security-overview`, `/settings/library/skills` and `/folder/CWD/view?path=README.md`
- **THEN** it SHALL return the same values as for any other settings page and as before the container swap

#### Scenario: The OpenSpec board stays a full page

- **WHEN** the user navigates to `/folder/CWD/openspec` on a desktop viewport
- **THEN** the kanban board SHALL render as a full page
- **AND** SHALL NOT be constrained to a dialog

#### Scenario: Tunnel setup dismisses back to settings

- **GIVEN** the user opened `/tunnel-setup` from `/settings/remote-access`
- **WHEN** the user dismisses the tunnel wizard
- **THEN** the URL SHALL return to `/settings/remote-access`
- **AND** the settings surface SHALL render there

#### Scenario: Route-backed surfaces replace rather than stack

- **GIVEN** the user opened `/tunnel-setup` from `/settings/remote-access`
- **WHEN** the tunnel surface is rendered
- **THEN** the settings surface SHALL NOT be mounted simultaneously
- **AND** exactly one route-backed overlay SHALL be mounted for the current URL

### Requirement: Nested overlay dismissal SHALL unwind without cycling

When a route-backed overlay is opened from another route-backed overlay of a different surface, the launching overlays SHALL form a stack. Returning to the top launcher's surface, whether by dismissal or by browser Back, SHALL consume that launcher and SHALL NOT record the overlay just left as a new launcher. Each dismissal SHALL unwind exactly one level. Dismissing the outermost overlay SHALL return to the base route captured when the first overlay opened. Dismissal SHALL NOT push a browser history entry. It SHALL pop history when the tracked predecessor is the dismissal target, and otherwise SHALL replace the current entry.

#### Scenario: Two dismissals leave both overlays without flipping

- **GIVEN** the user opened `/settings/remote-access` from `/session/abc`
- **AND** then opened `/tunnel-setup` from `/settings/remote-access`
- **WHEN** the user dismisses the tunnel wizard
- **THEN** the URL SHALL return to `/settings/remote-access`
- **WHEN** the user then dismisses settings
- **THEN** the URL SHALL return to `/session/abc`
- **AND** `/tunnel-setup` SHALL NOT be re-opened

#### Scenario: Returning into the launching overlay keeps the original underlay

- **GIVEN** the user opened `/settings/remote-access` from `/session/abc` and then `/tunnel-setup` from settings
- **WHEN** the user dismisses the tunnel wizard back to `/settings/remote-access`
- **THEN** the underlay beneath settings SHALL still render `/session/abc`

#### Scenario: Browser Back into the launcher consumes it

- **GIVEN** the user opened `/tunnel-setup` from `/settings/remote-access`, which was opened from `/session/abc`
- **WHEN** the user presses browser Back and lands on the settings surface
- **AND** then dismisses settings
- **THEN** the URL SHALL return to `/session/abc`

#### Scenario: Deeper nesting unwinds one level per dismiss

- **GIVEN** the chain `/session/abc` → `/settings/remote-access` → `/tunnel-setup` → `/pi-view?url=…`
- **WHEN** the user dismisses three times
- **THEN** the URLs SHALL be `/tunnel-setup`, then `/settings/remote-access`, then `/session/abc`

#### Scenario: Dismissal does not grow browser history

- **GIVEN** the tracked predecessor of the current overlay is the dismissal target
- **WHEN** the user dismisses the overlay
- **THEN** the dashboard SHALL pop history (`history.back()`) rather than push
- **AND** when the predecessor is anything else, the dashboard SHALL replace the current entry

### Requirement: A converted surface SHALL NOT silently discard unsaved edits

A route-backed overlay adds backdrop-click and `Esc` as dismissal gestures that a full-page route never had. When a converted surface holds unsaved edits, a dismissal gesture SHALL NOT discard them silently. The surface SHALL either prompt for confirmation or persist the edit.

#### Scenario: Backdrop click with unsaved edits prompts

- **GIVEN** the settings dialog is open on an editor page with unsaved changes
- **WHEN** the user clicks the backdrop
- **THEN** the user SHALL be prompted before the surface closes
- **AND** the edits SHALL NOT be discarded without that confirmation

#### Scenario: Confirming a discard returns to the launching route, not the card list

- **GIVEN** the user opened the settings surface from `/session/abc` and has unsaved changes
- **WHEN** the user dismisses it and confirms discarding the edits
- **THEN** the URL SHALL return to `/session/abc`
- **AND** SHALL NOT navigate to `/`

#### Scenario: Folder instructions editor is covered by the same guard

- **GIVEN** the user is on `/folder/<encodedCwd>/settings/agent-instructions` with unsaved changes
- **WHEN** the user dismisses the surface via backdrop or `Esc`
- **THEN** the user SHALL be prompted before the surface closes

#### Scenario: Escape with unsaved edits prompts

- **GIVEN** the settings dialog is open on an editor page with unsaved changes and the search box is empty
- **WHEN** the user presses `Esc`
- **THEN** the user SHALL be prompted before the surface closes

#### Scenario: Dismissal without unsaved edits does not prompt

- **GIVEN** the settings dialog is open with no unsaved changes and the search box is empty
- **WHEN** the user presses `Esc`
- **THEN** the surface SHALL close immediately with no prompt

### Requirement: Converted surfaces SHALL unmount on dismissal

A converted surface SHALL mount lazily when its route matches and SHALL unmount when dismissed. A dismissed overlay SHALL NOT retain live subscriptions, polling, or a mounted heavy grid behind a closed container.

#### Scenario: A dismissed overlay releases its subscriptions

- **GIVEN** a converted surface holding a live subscription is open
- **WHEN** the user dismisses it
- **THEN** the surface SHALL unmount
- **AND** its subscription SHALL be released

### Requirement: Archive artifact deep-link route
The client SHALL define a route `/folder/:encodedCwd/openspec/archive/:entry/:artifact`. It SHALL render the archive artifact reader for archive entry `:entry` of the decoded cwd, with `:artifact` (`proposal`, `design`, `tasks` or `specs`) selected.

The route SHALL be a depth-2 overlay covered by the `/folder/:cwd/openspec/*` entry of the back-action table. Back SHALL use history-back semantics. On a cold load, the existing back-action rule for `/folder/:cwd/openspec/*` applies.

Every `/folder/:encodedCwd/openspec/archive/...` route SHALL take precedence over the change-preview route `/folder/:encodedCwd/openspec/:changeName/:artifactId`: the preview route SHALL NOT render when `changeName` is `archive`. `/folder/:encodedCwd/openspec/archive/:entry` without an artifact SHALL render the archive list.

When `:entry` does not exist in the archive, or `:artifact` is not among its artifacts, the client SHALL render the archive browser list for that cwd instead.

#### Scenario: Open archived design directly
- **WHEN** the user navigates to `/folder/<enc /repo>/openspec/archive/2026-09-30-add-auth/design`
- **THEN** the archive artifact reader SHALL render `design` of `2026-09-30-add-auth`

#### Scenario: Back returns to the launching view
- **WHEN** the reader was opened from a session card letter and the user presses Back
- **THEN** the session view SHALL be restored

#### Scenario: Unknown entry falls back to list
- **WHEN** the user navigates to an archive entry that does not exist
- **THEN** the archive browser list for that cwd SHALL render

#### Scenario: Archive path never renders the change preview
- **WHEN** the user navigates to `/folder/<enc /repo>/openspec/archive/2026-09-30-add-auth`
- **THEN** the archive browser list SHALL render
- **AND** the change-preview route SHALL NOT handle it

### Requirement: Session id prefix resolution
A `/session/:id` route id SHALL resolve case-insensitively to a held session id, by exact match or, for ids of at least 8 characters, by unique prefix (after the server lookup when needed). The resolved id SHALL replace the URL (no new history entry) when it differs, keeping suffix and query, and SHALL be the only id used for selection. Several matches SHALL show candidate links. An exact raw match SHALL always win.

#### Scenario: Unique prefix resolves
- **WHEN** user loads `/session/01a16086/diff?embed=1` and exactly one live session id starts with `01a16086`
- **THEN** the URL SHALL be replaced with `/session/<full-id>/diff?embed=1` and that session's diff view SHALL render

#### Scenario: Prefix never selects a non-canonical id
- **WHEN** a unique prefix resolves
- **THEN** session subscription, the viewed-session tracker and selection SHALL use the full id only and SHALL never be sent the prefix

#### Scenario: Uppercase full id is canonicalized
- **WHEN** user loads `/session/<FULL-ID-UPPERCASE>` and a held session id equals it case-insensitively
- **THEN** the URL SHALL be replaced with `/session/<held id>` and that session SHALL render

#### Scenario: Uppercase prefix resolves
- **WHEN** user loads `/session/01A16086` and exactly one live session id starts with `01a16086`
- **THEN** the URL SHALL be replaced with `/session/<full-id>`

#### Scenario: Ambiguous prefix lists candidates
- **WHEN** user loads `/session/01a16086` and two live session ids start with `01a16086`
- **THEN** the "Session not found" state SHALL render with one link per matching session pointing at `/session/<full-id>`

#### Scenario: Short prefix is not resolved
- **WHEN** user loads `/session/01a160` and exactly one live session id starts with `01a160`
- **THEN** the "Session not found" state SHALL render and the URL SHALL NOT change

#### Scenario: Exact match wins over prefix
- **WHEN** the route id equals a live session id that is also a prefix of another live session id
- **THEN** the exactly matching session SHALL render

### Requirement: Embed mode toggle
An `embed=1` query parameter on any client route SHALL enable embed mode for the browser tab, persisted in `sessionStorage`; `embed=0` SHALL disable it and clear the flag. Embed mode SHALL expose a visible "Open full dashboard" control that disables it while keeping the current path and other query parameters.

#### Scenario: Embed persists across in-app navigation
- **WHEN** embed mode was enabled via `?embed=1` and the user navigates in-app to `/session/<id>/diff` (no query)
- **THEN** embed mode SHALL still be on

#### Scenario: Independent tab is not affected
- **WHEN** embed mode is on in one tab and the dashboard is opened in a separate tab that was not opened from it, without `embed`
- **THEN** that tab SHALL render the normal shell

#### Scenario: Leaving embed mode keeps other parameters
- **WHEN** the user activates "Open full dashboard" on `/session/<id>?archived=1`
- **THEN** the app SHALL replace the URL (no new history entry) with `/session/<id>?archived=1&embed=0`, clear the flag, and render the normal shell with the archived view

#### Scenario: Embed survives sign-in
- **WHEN** auth is enabled and an unauthenticated user opens `/session/<id>?embed=1` in a tab and completes sign-in in that tab
- **THEN** the user SHALL return to `/session/<id>` with embed mode on
- **AND** no credential SHALL appear in any URL

### Requirement: Embed mode layout
While embed mode is on, the app SHALL keep the viewport's shell but SHALL NOT render the session list: the desktop shell omits the session sidebar, sidebar hamburger and mobile overlay, and the mobile shell's list panel shows an embed home message. Session views, settings, route-backed overlays, plugin overlay routes, banners and toasts SHALL be unchanged.

#### Scenario: Embed session view hides the sidebar
- **WHEN** user opens `/session/<id>?embed=1` in a 1024 px wide viewport
- **THEN** the session chat and composer SHALL render
- **AND** no session sidebar, sidebar hamburger, or session list SHALL be rendered

#### Scenario: Narrow embed shows the session, not the list
- **WHEN** user opens `/session/<id>?embed=1` in a 400 px wide viewport
- **THEN** the mobile shell SHALL show the session detail at depth 1
- **AND** navigating back to depth 0 SHALL show the embed home message, not the session list

#### Scenario: Overlay routes still work in embed
- **WHEN** embed mode is on and the user opens a plugin overlay route or `/settings`
- **THEN** that surface SHALL render as it does outside embed mode

#### Scenario: Embed home has no session list
- **WHEN** embed mode is on and the route is `/`
- **THEN** the content area SHALL show a short "no session selected" message with the "Open full dashboard" control instead of the session list

### Requirement: Retired settings page ids redirect to their new pages

A Settings or Folder settings URL that names a retired page id SHALL `replace`-navigate (no extra history entry) to the new page that took its place, before the surface renders. The full Settings table is owned by `settings-panel` ("Retired settings page ids redirect"); the Folder settings table by `directory-settings-page` ("Legacy folder page ids SHALL redirect"). An unknown Settings page id SHALL open the last page used and replace the URL with it.

#### Scenario: Old Security URL redirects
- **WHEN** a client navigates directly to `/settings/security`
- **THEN** the URL SHALL be replaced with `/settings/security-overview` and the Overview page SHALL render
- **AND** browser Back SHALL NOT return to `/settings/security`

#### Scenario: Old Gateway URL redirects
- **WHEN** a client navigates directly to `/settings/gateway`
- **THEN** the URL SHALL be replaced with `/settings/remote-access`

#### Scenario: Old folder instructions URL redirects
- **WHEN** a client navigates directly to `/folder/<encodedCwd>/settings/instructions`
- **THEN** the URL SHALL be replaced with `/folder/<encodedCwd>/settings/agent-instructions`

#### Scenario: Unknown page id replaces the URL
- **GIVEN** the last Settings page used on this browser is Remote access
- **WHEN** a client navigates directly to `/settings/bogus`
- **THEN** the URL SHALL be replaced with `/settings/remote-access`

#### Scenario: Old Devices URL redirects to Remote access
- **WHEN** a client navigates directly to `/settings/devices`
- **THEN** the URL SHALL be replaced with `/settings/remote-access`, with no `#devices` hash
- **AND** the Devices section SHALL be scrolled into view through the section scroll target of settings-panel's "Page navigation accepts an optional section scroll target"

### Requirement: Library tabs are addressed by URL

Settings › Extend › Library SHALL be addressed as `/settings/library/<tab>` and Folder settings › Library as `/folder/:cwd/settings/library/<tab>`, with `<tab>` one of `skills`, `agents`, `prompts`, `themes`. Folder settings SHALL match `/folder/:encodedCwd/settings/:page?/:sub?`; the second segment SHALL be read only for `library`. Switching tabs SHALL change the URL; `/settings/library` with no tab SHALL open Skills.

#### Scenario: Library tab deep link
- **WHEN** a client navigates directly to `/settings/library/prompts`
- **THEN** Settings › Extend › Library SHALL render with the Prompts tab selected
- **AND** the URL SHALL remain `/settings/library/prompts`

#### Scenario: Folder Library tab deep link
- **WHEN** a client navigates directly to `/folder/<encodedCwd>/settings/library/agents`
- **THEN** Folder settings › Library SHALL render with the Agents tab selected

#### Scenario: Second folder segment ignored elsewhere
- **WHEN** a client navigates directly to `/folder/<encodedCwd>/settings/session-cards/anything`
- **THEN** Folder settings › Session cards SHALL render and the trailing segment SHALL be ignored
