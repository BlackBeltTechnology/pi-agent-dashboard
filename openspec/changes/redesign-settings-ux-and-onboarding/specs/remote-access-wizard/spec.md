## MODIFIED Requirements

### Requirement: Remote access dialog opens on a status landing
The Remote access dialog SHALL open on a status landing that shows, before any task:
1. one row per road — **This computer** (always on), **Devices on my network**, **Internet** — each with a state word and, when on, the address it serves;
2. the number of paired devices with a link to Security & access ▸ Devices;
3. when one or more devices are waiting for approval, a callout naming the count with a Review action;
4. when any network other than loopback is admitted without authentication, a warning stating how many such networks there are, with a link to Security & access ▸ Devices ▸ Advanced, where those networks are listed;
5. four task entries: **Share over the internet**, **Let a phone or laptop in**, **Allow devices on my network**, **Connect to another machine**;
6. a link to Security & access ▸ Overview.

The road states SHALL be:
- **Devices on my network** — On when the running server's bind host is not loopback-only AND `pairing.acceptLanRequests` is true; "Listening, but requests are off" when only the first holds; "Restart pending" when a non-loopback bind is saved but not live; Off otherwise. When listening, the row SHALL show the bind host (for example "all networks (0.0.0.0)").
- **Internet** — On when at least one tunnel provider is connected by this server, showing its address; for a private-mesh provider (tailscale, zerotier) the row SHALL say the address is reachable only from that private network. Off otherwise.

Each task entry SHALL show a hint derived from that task's own step plan: the number of outstanding steps, or "Ready" when none remain. State SHALL be conveyed in text, never by colour alone. The landing SHALL re-read its sources when the operator returns to it from a task.

#### Scenario: Fresh install landing
- **GIVEN** the server binds loopback only, no tunnel provider is configured and no device is paired
- **WHEN** the operator opens the Remote access dialog
- **THEN** the landing SHALL show This computer On, Devices on my network Off, Internet Off
- **AND** SHALL show 0 paired devices
- **AND** SHALL list the four task entries

#### Scenario: Internet share up
- **GIVEN** zrok is the primary provider, connected and serving `https://robson-home.shares.zrok.io`, and no network bypasses authentication
- **WHEN** the landing renders
- **THEN** the Internet row SHALL read On and show `https://robson-home.shares.zrok.io`
- **AND** the Share over the internet entry SHALL show "Ready"

#### Scenario: Listening but requests off
- **GIVEN** the server binds `0.0.0.0` and `pairing.acceptLanRequests` is false
- **WHEN** the landing renders
- **THEN** the Devices on my network row SHALL read "Listening, but requests are off"

#### Scenario: Devices waiting
- **GIVEN** one pairing request is pending
- **WHEN** the landing renders
- **THEN** a callout SHALL state that 1 device is waiting to connect
- **AND** its Review action SHALL raise the approval dialog for that request

### Requirement: Tasks are ordered step lists with state-derived satisfaction
Each task SHALL be an ordered list of steps. Every step SHALL have a satisfaction check evaluated against current server state:

| Step | Satisfied when |
|---|---|
| Choose provider | a tunnel provider is configured |
| Install | the primary provider's readiness is not `not-installed` |
| Enable | the primary provider's readiness is neither `not-installed` nor `not-set` |
| Public address | a zrok reserved name is configured and the live share is not degraded (serving a name other than the configured one), or `tunnel.zrok.persistent` is false (the operator chose a temporary address) |
| Go online | the primary provider is connected by this server |
| Listen on network | the bind host the running server resolved is not loopback-only |
| Let devices ask | `pairing.acceptLanRequests` is true |
| Who may enter | every network admitted without authentication is loopback-only (confined to `127.0.0.0/8` or `::1`); match-all entries such as `0.0.0.0/0` or `*.*.*.*` are not loopback-only |

A configured sign-in provider SHALL NOT satisfy Who may enter, because networks admitted without authentication bypass sign-in.

Share over the internet SHALL be: Choose provider → Install → Enable → Public address → Go online → Who may enter. Allow devices on my network SHALL be: Listen on network → Let devices ask → Who may enter. Let a phone or laptop in and Connect to another machine are defined by their own requirements.

#### Scenario: zrok ready but offline
- **GIVEN** zrok is the primary provider, installed, enabled and has a reserved name, but is not connected
- **WHEN** the operator opens Share over the internet
- **THEN** the current step SHALL be Go online
- **AND** Choose provider, Install, Enable and Public address SHALL be satisfied

#### Scenario: Temporary address
- **GIVEN** zrok has no reserved name and a persistent tunnel is requested
- **WHEN** the operator chooses "Use a temporary address" in Public address
- **THEN** `tunnel.zrok.persistent` SHALL be saved as false, so connecting does not generate a reserved name
- **AND** Go online SHALL become current

#### Scenario: Who may enter under legacy network trust
- **GIVEN** `192.168.16.0/24` is admitted without authentication
- **WHEN** the Who may enter step is evaluated
- **THEN** it SHALL be unsatisfied even if a sign-in provider is enabled
- **AND** its body SHALL state how many networks get full access without sign-in and link to Security & access ▸ Devices ▸ Advanced

#### Scenario: Loopback trust entries do not count
- **GIVEN** the only networks admitted without authentication are `127.0.0.1` and `::1`
- **WHEN** the Who may enter step is evaluated
- **THEN** it SHALL be satisfied

#### Scenario: Match-all entry is not loopback
- **GIVEN** `0.0.0.0/0` is admitted without authentication
- **WHEN** the Who may enter step is evaluated
- **THEN** it SHALL be unsatisfied

#### Scenario: Degraded reserved name
- **GIVEN** zrok has reserved name `robson-home` configured but the live share serves a temporary name
- **WHEN** the Public address step is evaluated
- **THEN** it SHALL be unsatisfied and show the degraded-share notice

### Requirement: Choose provider never changes a connected primary
Choose provider SHALL show each provider's readiness and SHALL NOT offer the Make-primary action (it remains on Security & access ▸ Remote access ▸ Tunnel). Selecting a provider when no primary is configured, or when the configured primary is not connected, SHALL make it the primary. When the configured primary is connected, the step SHALL NOT change `tunnel.provider`; it SHALL say that the connected provider must be disconnected first, or the other provider connected and made primary on Security & access ▸ Remote access.

#### Scenario: Switching away from a connected primary
- **GIVEN** zrok is the connected primary
- **WHEN** the operator re-opens Choose provider and picks tailscale
- **THEN** `tunnel.provider` SHALL remain zrok
- **AND** the step SHALL explain how to switch and link to Security & access ▸ Remote access
