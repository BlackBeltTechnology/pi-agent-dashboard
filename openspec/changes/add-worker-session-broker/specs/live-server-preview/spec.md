## MODIFIED Requirements

### Requirement: Targets SHALL be loopback-only and allowlisted (SSRF guard)

The server SHALL accept live-server **port** targets **only** for loopback hosts
(`127.0.0.1`, `::1`, `localhost`), never on a port of the dashboard host the dashboard itself listens on. Only ports the
user has explicitly added SHALL be written to the persisted allowlist. A loopback server or URL
declared by the agent SHALL be fetched only after the user taps its confirm chip, and SHALL then
register an in-memory preset target that is never persisted and is served under the restricted
preview policy. Any non-loopback host, cloud-metadata address, or unconfirmed free-form port target
SHALL be rejected. Port targets SHALL never be fetched automatically from tree contents or
agent-supplied input. For a delegated session (one that runs in a task container on a worker), a loopback port target SHALL
mean that port inside the container. It SHALL be reached only through the worker, SHALL never be
fetched from the dashboard host, SHALL never be persisted or shared with another session, and SHALL
end with the task. **Static**
targets make no network request: they serve files admitted by the raw file-read gate, are never
persisted, and MAY be registered for an agent-declared or auto-opened file.

#### Scenario: Loopback target accepted
- **WHEN** the client requests a proxy for `127.0.0.1:5173` present in the allowlist
- **THEN** the server returns a proxied path

#### Scenario: Remote host rejected
- **WHEN** the client requests a proxy for a non-loopback host (e.g. `10.0.0.5:80` or `169.254.169.254`)
- **THEN** the server rejects the request and creates no proxy

#### Scenario: Unconfirmed port rejected
- **WHEN** the client requests a proxy for a loopback port not on the allowlist
- **THEN** the server rejects the request until the user confirms/adds the target

#### Scenario: Agent-declared loopback URL waits for confirmation and is not persisted
- **WHEN** the agent declares `http://localhost:54321/`
- **THEN** a confirm chip appears and nothing is fetched
- **AND** after the user taps it, a preset target serves it under the restricted policy
- **AND** after a server restart the allowlist does not contain port 54321

#### Scenario: Dashboard's own port refused
- **GIVEN** the dashboard listens on port 8000
- **WHEN** a target for `localhost:8000` is requested by any path for a session that is not delegated
- **THEN** it is refused

#### Scenario: Static target for an admitted file
- **GIVEN** session cwd `/p` and file `/p/mockups/a/index.html`
- **WHEN** the client requests a static target for that file
- **THEN** the server registers a static target and returns its proxied path
- **AND** the persisted allowlist is unchanged, also after a server restart

#### Scenario: Static target outside admitted roots refused
- **WHEN** the client requests a static target for a file that a raw file read of the same cwd and path would refuse
- **THEN** the server refuses it with the same status and registers nothing

#### Scenario: Port of a delegated session is not a host port
- **GIVEN** a delegated session declares `http://localhost:5173/` and the dashboard host also listens on 5173
- **WHEN** the user confirms the chip
- **THEN** the preview, including its WebSocket connections, SHALL be served from port 5173 of the task container
- **AND** the host's port 5173 SHALL NOT be contacted

#### Scenario: Port typed by the user in a delegated session
- **WHEN** the user types port 3000 into the preview of a delegated session
- **THEN** the preview SHALL open port 3000 of the task container and the persisted allowlist SHALL be unchanged

#### Scenario: Container port with the dashboard's number
- **GIVEN** the dashboard listens on port 8000
- **WHEN** the user confirms `http://localhost:8000/` in a delegated session
- **THEN** port 8000 of the task container SHALL be shown and the dashboard's port SHALL NOT be contacted

#### Scenario: Open in a new tab
- **WHEN** an operator on the dashboard machine uses "open" on the preview of port 3000 of a delegated session
- **THEN** the proxied address SHALL open and no request SHALL go to port 3000 of the operator's machine

#### Scenario: Delegated session ends
- **WHEN** the task ends while its preview is open
- **THEN** the target and its access tokens SHALL be removed and the preview SHALL say that the session has ended

#### Scenario: Other container address
- **WHEN** a client asks for the preview of `10.0.0.5:80` for a delegated session
- **THEN** the server SHALL refuse it and the worker SHALL receive nothing

### Requirement: Open in browser uses the real local address for local operators

For a port target the user added, viewed by a genuinely local operator, the open-in-browser affordance SHALL open the target's own `http://localhost:<port>/<path>` address. For agent-declared preset targets, static targets and remote operators it SHALL open the same URL the viewer frame uses, freshly minted: `origin + path` for tiers 1-4, the dashboard origin plus `/preview/<pid>/` for tier 5, or the legacy capability URL.

A port target of a delegated session SHALL always open the URL of the viewer frame, also when the user typed the port, because the port is in the task container.

#### Scenario: Local operator opens the dev server itself
- **GIVEN** a local operator viewing port target `localhost:5173` at `/dashboard`
- **WHEN** they activate open-in-browser
- **THEN** `http://localhost:5173/dashboard` opens

#### Scenario: Agent server never opens on a loopback origin
- **GIVEN** a local operator viewing an agent-declared preset target `localhost:54321`
- **WHEN** they activate open-in-browser
- **THEN** a capability URL such as `http://k7q4zm2x5c6h3v4d5fjqwyabn7.localhost:8000/` opens, not `http://localhost:54321/`

#### Scenario: Remote operator opens the frame's URL
- **GIVEN** a remote operator on a tier-5 host viewing `vite-5173` framed at `/preview/<pid>/`
- **WHEN** they activate open-in-browser
- **THEN** a tab opens at the same `/preview/<pid>/` URL on the dashboard origin
