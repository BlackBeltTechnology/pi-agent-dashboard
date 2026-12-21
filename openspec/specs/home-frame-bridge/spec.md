# home-frame-bridge Specification

## Purpose
TBD - created by archiving change add-welcome-tutorial. Update Purpose after archive.

## Requirements

### Requirement: Opaque-origin frame hosting
A marker home page SHALL render in an iframe with `sandbox="allow-scripts"` and SHALL NOT include `allow-same-origin`, `allow-top-navigation`, or `allow-popups-to-escape-sandbox`. The parent SHALL fetch the page's entry document with its own credentials and supply it as the frame's `srcdoc`; the frame SHALL NOT be pointed at a dashboard URL. Binary assets SHALL reach the frame only through the bridge `asset` verb.

#### Scenario: Works for a paired remote device
- **GIVEN** a phone authenticated with a device bearer through a tunnel
- **WHEN** it opens the welcome folder home
- **THEN** the page and its screenshots SHALL render, with every file fetched by the parent using the bearer

#### Scenario: Asset path confined to the marker directory
- **WHEN** a frame posts `asset {path:"../../.pi/agent/auth.json"}`
- **THEN** the parent SHALL refuse it without issuing a request

#### Scenario: Asset confined to the entry subtree and `shots/`, never secrets-shaped paths
- **WHEN** a frame posts `asset` with `.env`, `.git/config`, `.pi/home.json`, `node_modules/x/index.js`, `package.json`, or a path outside the entry file's directories and `shots/`
- **THEN** the parent SHALL refuse it without issuing a request, and the file route SHALL answer 404 for the same paths; a path under the resolved entry directory (`en/…`) or `shots/` SHALL be served; any dot-file / dot-directory segment SHALL be refused everywhere

#### Scenario: Asset requests are flood-limited
- **WHEN** a frame issues more than 4 concurrent `asset` requests
- **THEN** the parent SHALL run at most 4 at a time, queue up to 32 FIFO, and drop (logging once) any beyond that

#### Scenario: The frame has no network
- **WHEN** script in the frame calls `fetch`, `XMLHttpRequest`, `WebSocket` or loads a remote image
- **THEN** a meta Content-Security-Policy prepended to the `srcdoc` (`default-src 'none'`, `connect-src 'none'`, inline script/style and `blob:`/`data:` media only) SHALL block it before any request is made

#### Scenario: Sandbox attributes
- **WHEN** a marker home page renders
- **THEN** the iframe `sandbox` attribute SHALL contain `allow-scripts` and SHALL NOT contain `allow-same-origin`

#### Scenario: Frame has no ambient API authority
- **WHEN** script in the frame issues a mutating request to `/api/*`
- **THEN** the server SHALL reject it (Origin `null` is untrusted) and no state SHALL change

### Requirement: Versioned postMessage bridge
The parent SHALL accept a frame message only when `event.source` is the frame's `contentWindow`, the envelope is `{ pi: "home", v: 1, type, payload }`, the payload passes the verb's schema, and the verb is allowed for the frame's trust tier. For a verb served by a plugin-registered home-verb handler, the schema SHALL be the payload validator the handler declares and the allowed tiers SHALL be the tiers it declares; the parent SHALL enforce both before dispatching to the handler. A verb with no built-in meaning and no registered handler SHALL be ignored and logged once. Rejected messages SHALL be dropped and logged at most once per (directory, reason).

#### Scenario: Allowed navigation
- **GIVEN** a first-party frame
- **WHEN** it posts `{pi:"home", v:1, type:"navigate", payload:{to:"/settings/providers"}}`
- **THEN** the client SHALL navigate to `/settings/providers`

#### Scenario: Message from another window is ignored
- **WHEN** a message with a valid envelope arrives whose `event.source` is not the frame's `contentWindow`
- **THEN** the client SHALL ignore it

#### Scenario: Route outside the allowlist is ignored
- **WHEN** a frame posts `navigate` with `to` not matching an allowlisted route pattern
- **THEN** the client SHALL NOT navigate and SHALL log the rejection

#### Scenario: Unknown version is ignored
- **WHEN** a frame posts an envelope with `v: 2`
- **THEN** the client SHALL ignore it

#### Scenario: Handler validator rejects a bad payload before dispatch
- **GIVEN** a first-party frame and a registered `applyRolePreset` handler
- **WHEN** the frame posts `applyRolePreset` with a payload its declared validator rejects (for example an invalid role name)
- **THEN** the handler SHALL NOT be called and the rejection SHALL be logged at most once per (directory, reason)

#### Scenario: Verb without a registered handler is ignored
- **GIVEN** the roles plugin is disabled, so no `applyRolePreset` handler is registered
- **WHEN** a first-party frame posts `applyRolePreset`
- **THEN** the client SHALL ignore it, log one line, and change no state

### Requirement: Trust tiers
A frame SHALL be first-party only when its directory is the dashboard-managed welcome directory and its content matches the server's copy manifest. All other marker directories SHALL be "other". First-party frames MAY use `navigate`, `openDialog`, `spawn`, `applyRolePreset`, `refreshShots`. Other frames MAY use `navigate` only without confirmation; `spawn` SHALL require an explicit user confirmation; the remaining verbs SHALL be refused. `applyRolePreset` SHALL be served by the roles plugin's registered home-verb handler, which declares first-party as its only allowed tier; the parent SHALL enforce that tier before dispatch. With the roles plugin enabled, `applyRolePreset` SHALL behave exactly as before. Other-tier frames SHALL display a persistent label naming the directory the content comes from.

#### Scenario: Third-party spawn asks first
- **GIVEN** an other-tier frame
- **WHEN** it posts `spawn {prompt:"rm -rf"}`
- **THEN** the client SHALL show a confirm dialog with the full prompt (with its character and line count) and SHALL spawn only on confirm

#### Scenario: One pending confirm per frame
- **GIVEN** a spawn confirm dialog is open
- **WHEN** the frame posts another `spawn`
- **THEN** it SHALL be dropped (logged once) and the confirm SHALL run exactly the prompt shown when it opened

#### Scenario: Bidi and zero-width characters are refused
- **WHEN** a `spawn` prompt contains U+200B–U+200F, U+202A–U+202E or U+2066–U+2069
- **THEN** the message SHALL be rejected as a bad schema and no dialog SHALL open

#### Scenario: Third-party dialog verb refused
- **WHEN** an other-tier frame posts `openDialog {id:"providers-add"}`
- **THEN** the client SHALL refuse it

#### Scenario: Provenance label
- **WHEN** an other-tier frame renders
- **THEN** a label naming its source directory SHALL be visible outside the frame

#### Scenario: Third-party role preset refused before dispatch
- **GIVEN** the roles plugin is enabled and has registered its `applyRolePreset` handler
- **WHEN** an other-tier frame posts `applyRolePreset`
- **THEN** the client SHALL refuse it without calling the handler, and no role prefill SHALL be published

#### Scenario: First-party role preset unchanged
- **GIVEN** the roles plugin is enabled
- **WHEN** the first-party welcome frame posts a valid `applyRolePreset`
- **THEN** the resulting role prefill SHALL equal the prefill produced before this change for the same payload

### Requirement: Theme, language and status pushed to the frame
The parent SHALL post `theme {mode, name, vars}` and `lang {lang}` after `ready` and whenever they change. For first-party frames only, it SHALL post a `status` snapshot restricted to the documented field allowlist (counts, booleans, plugin enablement, tunnel status/provider, paired-device count, `trustedHasLoopback`, `features.remoteAccessSafe`, model capability rows `{id, family, input, reasoning, contextWindow, maxOutput, costIn, costOut}`, role → model refs). The role → model refs SHALL come from the browser model-ref alias registry, not from a core role read; with no `@` alias provider the field SHALL be empty. With the roles plugin enabled, the field's value SHALL be unchanged. The snapshot SHALL NOT contain URLs, tokens, credentials, or filesystem paths.

#### Scenario: Live theme change
- **GIVEN** a rendered frame
- **WHEN** the user switches to dark mode
- **THEN** the parent SHALL post a `theme` message with `mode: "dark"` and the current CSS variable values

#### Scenario: Status excludes secrets
- **WHEN** a zrok tunnel is active with a public URL
- **THEN** the `status` snapshot SHALL report `tunnel.status` and `tunnel.provider` but SHALL NOT include the URL

#### Scenario: Other tier gets no status
- **WHEN** an other-tier frame posts `ready`
- **THEN** the parent SHALL send `theme` and `lang` but no `status`

#### Scenario: Status role refs come from the alias registry
- **GIVEN** the roles plugin is enabled with `@planning` mapped to a model
- **WHEN** a first-party frame posts `ready`
- **THEN** the `status` snapshot's role → model refs SHALL equal those the alias registry lists, identical to the value sent before this change
- **AND WHEN** the roles plugin is disabled
- **THEN** the role → model refs field SHALL be empty
