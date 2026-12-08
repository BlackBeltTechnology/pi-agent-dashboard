## ADDED Requirements

### Requirement: The localProof health field admits nothing

When `/api/health` reports `localProof`, the client SHALL show the full-page lockout screen with a copyable `pi-dashboard open` command. The field SHALL NOT admit anything: it only tells the client which screen to show.

#### Scenario: Reported field does not admit a request
- **GIVEN** `/api/health` reports `localProof: "required"` to a bare local tab
- **WHEN** that tab calls a `control` route
- **THEN** the route SHALL refuse with `local_proof_required` and the lockout screen SHALL show

### Requirement: An unproven local browser sees a full-page lockout screen

When `/api/health` reports `localProof` for this browser, the client SHALL replace the app (and the first-run `/setup` route, which shows this same screen and wording) with one full-page lockout screen titled "Open the dashboard on this computer", showing the command `pi-dashboard open` with a "Copy command" button and a waiting status line. A settings or provider load refused for missing local proof SHALL show this screen, never "Failed to load settings".

#### Scenario: Never authorized

- **GIVEN** `requireLocalProof` is in effect and a tab at `http://localhost:8000` holds no proof cookie
- **WHEN** the dashboard loads
- **THEN** the lockout screen SHALL show "Run this once in a terminal on the computer where pi runs.", the `pi-dashboard open` command, "Copy command" and "Waiting. This page opens as soon as you run it."

#### Scenario: Copy command

- **WHEN** the operator chooses "Copy command"
- **THEN** exactly `pi-dashboard open` SHALL be placed on the clipboard

#### Scenario: No dead end from Settings

- **GIVEN** an unproven local tab
- **WHEN** the operator tries to open Settings or "Connect a provider"
- **THEN** the lockout screen SHALL show instead of "Failed to load settings"

### Requirement: The lockout screen explains itself

The lockout screen SHALL offer a collapsed "Why do I need this?" disclosure. Opened, it SHALL say: "pi can read and change your files. A program or web page on this computer could try to control it through this port. The command proves you are at this computer, so only this browser gets in."

#### Scenario: Why opened

- **WHEN** the operator opens "Why do I need this?"
- **THEN** the explanation SHALL appear under it and the control SHALL report `aria-expanded="true"`

### Requirement: The lockout screen unlocks itself without weakening local proof

While shown, the lockout screen SHALL poll `/api/health` every 2 s. When this browser presents a valid local-proof cookie (for example after `pi-dashboard open` opened a tab in the same browser), the status SHALL change to "Unlocked. Opening setup…" and the app SHALL load without a manual refresh (Welcome on the start page while setup is unfinished). Polling SHALL admit nothing: a bare loopback request without proof SHALL never unlock, and loopback SHALL NOT be trusted automatically.

#### Scenario: Unlocks after the command

- **GIVEN** the lockout screen is shown in a browser
- **WHEN** `pi-dashboard open` sets the local-proof cookie in that same browser
- **THEN** on its next poll, within 2 s, the screen SHALL show "Unlocked. Opening setup…" and load the app

#### Scenario: Waiting never trusts loopback

- **GIVEN** the lockout screen has polled for ten minutes and no proof cookie was set
- **WHEN** it polls again
- **THEN** it SHALL stay locked and every `control`/`operate` route SHALL still refuse with `local_proof_required`

### Requirement: Expired authorization is told apart from never authorized

This is a server change: `/api/health` SHALL report `localProof: "expired"` when the browser presented a local-proof cookie that has expired after 12 h idle. At the absolute cap the browser drops the cookie, so it reads `localProof: "required"`. The lockout screen SHALL then show, above the command, the warning "Your access expired. Run the command again." without naming a duration. Everything else on the screen and every refusal SHALL be the same as for a browser that was never authorized.

#### Scenario: Expired copy

- **GIVEN** this browser's local-proof cookie was last used more than 12 hours ago
- **WHEN** the dashboard loads
- **THEN** the lockout screen SHALL show "Your access expired. Run the command again." and SHALL NOT name a number of hours

#### Scenario: Expired admits nothing

- **WHEN** a request presents an idle-expired local-proof cookie
- **THEN** it SHALL be refused exactly like a request with no cookie

### Requirement: The lockout screen helps when the command opens another browser

The lockout screen SHALL say: "Opened in another browser? Run the command, then paste the one-time link it prints into this browser." The UI SHALL NOT show any link or token and SHALL offer no control to copy one. This SHALL NOT weaken local proof: the screen stays locked until this browser presents a valid local-proof cookie.

#### Scenario: No cookie arrives in this browser

- **GIVEN** the lockout screen is shown in a browser that is not the default browser
- **WHEN** the operator ran `pi-dashboard open` and no local-proof cookie reached this browser
- **THEN** the screen SHALL still show "Copy command" and the line "Opened in another browser? Run the command, then paste the one-time link it prints into this browser."
- **AND** it SHALL show no link or token and no "Copy link" control
- **AND** the screen SHALL stay locked

### Requirement: Every security prompt says why it appears

Every security prompt SHALL state its reason in plain words, without mechanism words such as "gate", "nonce" or config keys. The lockout screen uses "Why do I need this?"; the access prompt "Why am I seeing this?" (`access-grant-dialog`); the setup-script prompt names what runs, where from and when (`worktree-init-hook`); the sudo prompt shows the command (`sudo-credential-prompt`). Each prompt SHALL keep its existing check.

#### Scenario: Access prompt reason

- **WHEN** the operator opens "Why am I seeing this?" in the access-grant prompt
- **THEN** it SHALL read "pi only touches files you have let it use. Anything outside the session's own folder needs a yes. Choosing "This project" once means you won't be asked again for it."

#### Scenario: No mechanism words

- **WHEN** any security prompt is shown
- **THEN** it SHALL NOT contain "gate: false", "command: true" or a raw config key

## MODIFIED Requirements

### Requirement: A refused local browser is told how to authorize itself
When `requireLocalProof` is in effect, `/api/health` SHALL report `localProof` only to a caller that is genuinely local (loopback, no forwarding header), unauthenticated (no session, device bearer or device cookie), and without valid local proof: `"expired"` when it presents a local-proof cookie signed for this port whose 12 h idle window has passed, else `"required"`. It SHALL omit the field for every other caller, decided by the same predicate that produces the `local_proof_required` refusal.

#### Scenario: bare local tab sees the remedy
- **WHEN** `requireLocalProof` is in effect and a browser tab opened at `http://localhost:<port>` without a proof cookie loads the dashboard
- **THEN** `/api/health` SHALL report `localProof: "required"` and the client SHALL show the full-page lockout screen naming `pi-dashboard open`, not a banner and not only a generic offline/reconnecting state

#### Scenario: remedy shown when OAuth is configured
- **WHEN** an OAuth provider is configured and a bare local tab without proof or session navigates to the dashboard
- **THEN** the login page SHALL show the `pi-dashboard open` remedy and SHALL NOT auto-redirect to a single provider, and a loaded app in the `auth_required` state SHALL also show it

#### Scenario: proofed tab sees no banner
- **WHEN** the tab presents a valid local-proof cookie, or `requireLocalProof` is explicitly `false`
- **THEN** `/api/health` SHALL omit `localProof` and no lockout screen SHALL be shown

#### Scenario: field is absent for non-local callers
- **WHEN** a non-loopback caller without a session requests `/api/health`
- **THEN** the body SHALL NOT contain `localProof`

#### Scenario: field is absent for authenticated callers
- **WHEN** a signed-in session or a paired device (bearer or device cookie) without local proof requests `/api/health`, from loopback or from the LAN (a loopback session cookie SHALL be recognised before the strict observe exception returns)
- **THEN** the body SHALL NOT contain `localProof` and no lockout screen SHALL be shown

#### Scenario: idle-expired cookie is reported as expired
- **WHEN** a genuinely-local, unauthenticated tab presents a local-proof cookie signed for this port and last used more than 12 hours ago
- **THEN** `/api/health` SHALL report `localProof: "expired"` and the request SHALL be refused like one with no cookie
