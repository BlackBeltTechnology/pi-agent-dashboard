# Spec Delta

## Purpose

Defines which hosts the dashboard's components treat as this computer, so that the bridge, the server, the web client
and the desktop app do not disagree about the same address.

## ADDED Requirements

### Requirement: Loopback hosts are classified by a common rule

The HTTPS listener status, the listen-exposure scan, the remote access indicator, and the pi trust and pipeline trust
decisions SHALL share one rule. Classification SHALL NOT resolve names.

#### Scenario: Components agree on one address

- **WHEN** the HTTPS listener, the listen-exposure scan and the remote access indicator evaluate the bind host `::ffff:127.0.0.1`
- **THEN** all three treat it as loopback

### Requirement: The common rule accepts only literal loopback hosts

Under the common rule a host is loopback only when it is `localhost`, an IPv4 address in `127.0.0.0/8` written as four
decimal numbers without leading zeros, `::1`, or the dotted IPv4-mapped form of such an address. Letter case,
surrounding whitespace and enclosing brackets SHALL be ignored.

#### Scenario: Loopback addresses

- **WHEN** the host is `localhost`, `LOCALHOST`, `127.0.0.1`, `127.0.0.2`, `::1`, `[::1]` or `::ffff:127.0.0.1`
- **THEN** it is classified as loopback

#### Scenario: Names that look like loopback

- **WHEN** the host is `127.example.com`, `127.0.0.1.example.com` or `localhost.example.com`
- **THEN** it is not classified as loopback

#### Scenario: Invalid or other addresses

- **WHEN** the host is empty, `127.0.0.256`, `127.0.0.01`, `127.1`, `126.0.0.1`, `10.0.0.5` or `0.0.0.0`
- **THEN** it is not classified as loopback

#### Scenario: HTTPS listener bound to a look-alike name

- **WHEN** the HTTPS listener is bound to a name that starts with `127.` but is not an IPv4 address
- **THEN** its status does not report that it only accepts connections from this computer

### Requirement: Wider notions of local are separate and named

Link targets and dashboard endpoints SHALL use an extended rule that adds `localhost.`, `*.localhost` and
`*.localhost.` to the common one. Decisions that use the common rule SHALL NOT accept those names.

#### Scenario: Navigation and endpoint checks accept .localhost

- **WHEN** a link target or a dashboard endpoint has the host `app.localhost`
- **THEN** it is classified as loopback under the extended rule

#### Scenario: Trust checks stay narrow

- **WHEN** a trust decision evaluates the host `app.localhost`
- **THEN** it is not classified as loopback

#### Scenario: Desktop app refuses this computer as a remote server

- **WHEN** a user adds `0.0.0.0`, `::`, `app.localhost` or an IPv4-mapped loopback address, dotted or hexadecimal, as a remote server
- **THEN** the desktop app refuses it, as before
