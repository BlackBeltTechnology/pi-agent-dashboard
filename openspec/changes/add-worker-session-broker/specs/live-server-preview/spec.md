## MODIFIED Requirements

### Requirement: Targets SHALL be loopback-only and allowlisted (SSRF guard)

The server SHALL accept live-server **port** targets **only** for loopback hosts
(`127.0.0.1`, `::1`, `localhost`), never on a port the dashboard itself listens on. Only ports the
user has explicitly added SHALL be written to the persisted allowlist. A loopback server or URL
declared by the agent SHALL be fetched only after the user taps its confirm chip, and SHALL then
register an in-memory preset target that is never persisted and is served under the restricted
preview policy. Any non-loopback host, cloud-metadata address, or unconfirmed free-form port target
SHALL be rejected. Port targets SHALL never be fetched automatically from tree contents or
agent-supplied input. For a worker-backed session, a loopback port target SHALL mean the loopback of that session's task container: it SHALL be reached only through the worker's port forward and SHALL never be fetched from the dashboard host's loopback. **Static**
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
- **WHEN** a target for `localhost:8000` is requested by any path
- **THEN** it is refused

#### Scenario: Static target for an admitted file
- **GIVEN** session cwd `/p` and file `/p/mockups/a/index.html`
- **WHEN** the client requests a static target for that file
- **THEN** the server registers a static target and returns its proxied path
- **AND** the persisted allowlist is unchanged, also after a server restart

#### Scenario: Static target outside admitted roots refused
- **WHEN** the client requests a static target for a file that a raw file read of the same cwd and path would refuse
- **THEN** the server refuses it with the same status and registers nothing

#### Scenario: Worker session loopback target is not host loopback
- **GIVEN** a worker-backed session declares `http://localhost:5173/` and the dashboard host also listens on 5173
- **WHEN** the user confirms the chip
- **THEN** the preview SHALL be served from the task container's port 5173 through the worker
- **AND** the host's port 5173 SHALL NOT be contacted
