# Spec Delta

## MODIFIED Requirements

### Requirement: WebSocket upgrade admits bypassHosts trust without OAuth
**Only when the effective trust mode is `"legacy"`**, the WebSocket upgrade handler in `server.ts` SHALL admit a connection from an IP matching `resolvedTrustedNetworks` regardless of whether OAuth is configured. When `config.authConfig` is absent or its resolved provider registry is empty and the mode is `"legacy"`, the upgrade SHALL NOT require a JWT cookie; the IP match alone SHALL be sufficient to proceed. In `"pair"` mode the IP match SHALL NOT be sufficient.

When `requireLocalProof` is in effect (the default: absent or `true`), `isTrustedSource` SHALL additionally return `false` for a loopback-range peer that presents no local proof (local token, local credential proof, or local-proof cookie), as specified by the "Opt-in local proof for loopback trust" requirement of `trust-and-credential-boundaries`. Only with it explicitly `false` is this requirement unchanged; a scenario below that says `requireLocalProof` is disabled means it is explicitly `false`.

Worker channels (`/ws/worker` and the paths below it) are excluded: they SHALL be admitted only by a worker ticket in every mode.

#### Scenario: WebSocket upgrade from bypassHosts-only trusted network
- **WHEN** config is `{ "auth": { "providers": {}, "bypassHosts": ["192.168.1.0/24"] } }` (effective mode `"legacy"`) and a WebSocket upgrade request arrives from `192.168.1.42` with no auth cookie
- **THEN** the upgrade SHALL proceed (101 Switching Protocols)
- **AND** the connection SHALL NOT be rejected with 403 or 401

#### Scenario: WebSocket upgrade from listed network in pair mode
- **WHEN** config is `{ "network": { "trustMode": "pair" }, "auth": { "providers": {}, "bypassHosts": ["192.168.1.0/24"] } }` and a WebSocket upgrade request arrives from `192.168.1.42` with no ticket and no auth cookie
- **THEN** the upgrade SHALL be rejected with 403

#### Scenario: WebSocket upgrade from untrusted IP in bypassHosts-only config
- **WHEN** config is `{ "auth": { "providers": {}, "bypassHosts": ["192.168.1.0/24"] } }` and a WebSocket upgrade request arrives from `10.0.0.5` (not in trusted list)
- **THEN** the upgrade SHALL be rejected with 403

#### Scenario: Worker channel from a trusted network
- **WHEN** the effective mode is `"legacy"` and an upgrade to `/ws/worker` arrives from a trusted network without a worker ticket
- **THEN** the upgrade SHALL be refused
