## MODIFIED Requirements

### Requirement: Recorded exceptions to the access-posture disclosure predicate

Notwithstanding the sentence "Access-posture disclosure keeps its existing
predicate" in "Opt-in local proof for loopback trust", the access-posture
disclosure predicate (the caller is authenticated or genuinely local) SHALL keep
governing every disclosure of access posture, unchanged, with exactly three
recorded exceptions.

First: the `request-access` remedy of an `operate_required` refusal
(`operate-required-remedy`) SHALL be disclosed to a caller that is neither
authenticated nor genuinely local when that remedy's presence rule holds. This
exception SHALL be limited to facts the same caller can already obtain from the
public knock route by a same-origin request with the same peer, forwarding
headers and `Host` — whether the knock's admission gates
before its operator switch (Host admission, network position) would pass.

Second: the `networkAccess` field of `GET /api/health` ("Health reports the
caller's own network-guard verdict") SHALL be disclosed to any caller. This
exception SHALL be limited to the caller's own admission outcome, which the same
caller already observes from the WebSocket upgrade and from guarded routes. It is
weaker than the first exception in one respect, recorded here: those observations
are recorded as block events, while the health verdict is not.

Third: the `sameHost` boolean of `clientLocality` on `GET /api/health`
("Health reports the caller's own locality" in `client-environment-detection`)
SHALL be disclosed to any caller. This exception SHALL be limited to whether the
caller's own connection originates on the server's machine, which that caller
already knows; its `basis` (forwarded / loopback-peer / own-interface /
other-peer) SHALL keep the predicate and be withheld otherwise.

No exception's content SHALL disclose `pairing.acceptLanRequests`, pending
knocks, knock limits or cooldowns, the host-gate mode, the trust mode,
trusted-network entries, interface addresses or subnets, or any other posture.
The presence of the second exception's field reveals only whether the caller
itself is admitted. Any further
exception SHALL be recorded by modifying this requirement.

#### Scenario: Exception carries only the knock-gate verdict

- **GIVEN** a caller with no credential, not genuinely local, admitted by the network guard, whose socket peer is on-link and private, with an admitted `Host`
- **WHEN** it is refused with `operate_required`
- **THEN** the body SHALL contain the `request-access` remedy
- **AND** the body SHALL contain no address, subnet, interface, trusted-network entry, LAN-request switch state or knock state

#### Scenario: Other posture surfaces keep the predicate

- **GIVEN** the caller of "Exception carries only the knock-gate verdict"
- **WHEN** it calls `GET /api/health`
- **THEN** the response SHALL carry no access-grant or trust-posture data (`accessGrants` and `trustPosture` stay withheld), exactly as before this change
- **AND** the response SHALL NOT contain `networkAccess`, because the network guard admits that caller

#### Scenario: Health verdict carries no posture

- **GIVEN** an unpaired remote caller refused in `pair` mode, and separately one refused in `legacy` mode by a trusted list that does not cover it
- **WHEN** each requests `/api/health`
- **THEN** both bodies SHALL carry an identical `networkAccess` value
- **AND** neither SHALL carry `accessGrants`, `trustPosture`, the trust mode, or any address, list entry or switch state

#### Scenario: Presence reveals only the caller's own admission

- **GIVEN** a remote caller with no credential, once in `pair` mode and once in `legacy` mode with a trusted list covering it
- **WHEN** it requests `/api/health` in each mode
- **THEN** the field SHALL be present in `pair` and absent in `legacy`, matching whether its per-route-guarded requests are admitted

#### Scenario: Locality boolean carries no posture

- **GIVEN** a remote caller with no credential, once direct and once through a reverse proxy
- **WHEN** it requests `/api/health`
- **THEN** both bodies SHALL carry `clientLocality` equal to `{ sameHost: false }`, with no `basis`, address or interface
