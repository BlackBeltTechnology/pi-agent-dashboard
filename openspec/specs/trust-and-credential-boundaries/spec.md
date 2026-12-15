# trust-and-credential-boundaries Specification

## Purpose
TBD - created by archiving change harden-trust-and-credential-boundaries. Update Purpose after archive.

## Requirements

### Requirement: Login OAuth flow is CSRF-protected and returnUrl is constrained
The dashboard login OAuth flow SHALL bind its state nonce to a short-lived,
HMAC-signed, httpOnly, `SameSite=Lax` cookie set when login starts, and SHALL
verify on callback — before exchanging the authorization code — that the state
nonce matches the cookie. A missing or mismatched state SHALL reject the login
with no session issued and no code exchange. The post-login `returnUrl` SHALL be
constrained to same-origin absolute paths by one shared predicate
(`sanitizeReturnUrl`), which is also the predicate for the local-proof
redemption return target (see "Opt-in local proof for loopback trust"). A value
SHALL be accepted only when ALL of the following hold, and SHALL otherwise be
replaced by `/`: it is a non-empty string; it begins with a single `/` that is
not followed by `/` or `\`; it contains no control character (`U+0000`–`U+001F`,
`U+007F`) — in particular no TAB, CR or LF; and, resolved against a fixed
sentinel origin, it still has that sentinel origin (no scheme, no authority).
The value SHALL NOT be decoded a second time before validation.

#### Scenario: mismatched state rejected
- **WHEN** an OAuth callback arrives whose state nonce does not match the state cookie
- **THEN** the login SHALL be rejected, no session cookie SHALL be set, and the authorization code SHALL NOT be exchanged

#### Scenario: missing state cookie rejected
- **WHEN** an OAuth callback arrives with a state parameter but no state cookie
- **THEN** the login SHALL be rejected with no session issued

#### Scenario: cross-origin returnUrl neutralized
- **WHEN** login is initiated with `return=https://evil.example/steal`, `return=//evil.example`, `return=/\evil.example`, or a double-encoded `return=%252F%252Fevil.example`
- **THEN** the post-login redirect SHALL go to `/`, not the cross-origin URL

#### Scenario: control-character returnUrl neutralized
- **WHEN** login is initiated with a `returnUrl` containing a TAB, CR, LF or other control character — for example `/<TAB>/evil.example` or `/<CR><LF>Set-Cookie: x=y`
- **THEN** the post-login redirect SHALL go to `/`
- **AND** no `Location` value containing a control character SHALL be emitted

#### Scenario: normal login succeeds
- **WHEN** a valid OAuth callback matches the state cookie and `returnUrl` is a same-origin path
- **THEN** the session SHALL be issued, the state cookie cleared, and the user redirected to that path

### Requirement: Opt-in local proof for loopback trust
The server SHALL support a top-level `requireLocalProof` setting, independent of
whether OAuth providers are configured. When the setting is absent it SHALL
default to `true`. Only an explicit `false` SHALL restore the earlier behaviour,
where a genuinely-local request is trusted without proof; that is the documented
opt-out and rollback path.

When `requireLocalProof` is `true`, a genuinely-local request (loopback, no
forwarding header) SHALL count as genuinely local only if it also carries a
valid local-proof cookie, a valid per-request local credential proof
(`X-Pi-Local-Proof`), or a valid local token. There is one exception: a bare
genuinely-local request SHALL still be admitted to `/api/*` routes whose route
tier is `observe`. The `Host` header SHALL NOT relax this. A loopback peer
claiming `Host: 127.0.0.1:<port>` or `Host: localhost:<port>` without proof is
refused like any other bare loopback request, because a relayed connection from a
local container or VM presents the same peer address and Host it chooses.

This SHALL hold at every genuinely-local decision point through one shared
predicate: the network guard, the auth `onRequest` skip, every WebSocket upgrade
scope (`/ws`, `/ws/terminal/*`, `/live/*`), `/editor/*`, the pairing operator
guard, bridge-ticket minting, and the route-tier exemption. Under strict mode a
trusted-network entry SHALL NOT admit a loopback-range peer that lacks local
proof. Access-posture disclosure keeps its existing predicate. `/v1/*`
model-proxy traffic SHALL keep its existing admission.

The local-proof bootstrap SHALL be available whether or not `requireLocalProof`
is enabled; pairing approval accepts the cookie in every mode. The local-proof
cookie SHALL be obtainable only by redeeming a single-use code, valid for at most
60 seconds, minted by a request carrying a valid local token, and redeemed at
`/auth/local-proof`. The cookie SHALL be httpOnly, `SameSite=Strict`, and signed
with a key derived from the local token. The signature SHALL cover the dashboard
port the cookie was issued for, and a cookie presented on any other port SHALL
be rejected. The cookie SHALL expire 12 hours after its last use (sliding
refresh on an admitted request) and at most 30 days after issue.

The redemption endpoint SHALL accept an optional return target naming where the
browser is sent after the cookie is set. A return target SHALL be constrained by
the SAME rule, and the SAME single implementation, that constrains the post-login
`returnUrl` in "Login OAuth flow is CSRF-protected and returnUrl is constrained"
(`sanitizeReturnUrl`). The rule:
- the value is non-empty;
- it has a single leading `/` not followed by `/` or `\`;
- it has no control character (`U+0000`–`U+001F`, `U+007F`). This rules out TAB,
  CR and LF in particular. URL parsing would otherwise strip them before
  resolution, and they would allow response-header injection on a response that
  sets a credential cookie;
- it is same-origin after resolution against a sentinel origin.

Validation SHALL NOT decode the value a second time. A rejected or absent return
target SHALL redirect to `/`, as before. Honoring a return target SHALL NOT
change code validity, single-use semantics, or the cookie's attributes. There
SHALL NOT be a second return-target predicate in the codebase.

#### Scenario: default denies a bare loopback request
- **WHEN** `requireLocalProof` is unset and a loopback request with no forwarding header, no cookie and no token calls a `control`/`operate` `/api/*` route or opens `/ws`
- **THEN** the request SHALL be denied as in strict mode, with the `local_proof_required` reason on the REST refusal

#### Scenario: spoofed loopback Host from a relayed container is denied
- **WHEN** `requireLocalProof` is unset and a request arrives from peer `127.0.0.1` with `Host: 127.0.0.1:<port>`, no forwarding header and no proof, calling `POST /api/paired-devices`, `POST /api/ws-ticket` with `scope:"bridge"`, or `GET /api/paired-devices`
- **THEN** each request SHALL be refused and no device token or bridge ticket SHALL be minted

#### Scenario: default off preserves loopback access
- **WHEN** `requireLocalProof` is explicitly `false` and a loopback request with no credential calls an `operate`-tier route
- **THEN** the request SHALL be admitted as before

#### Scenario: default keeps local tooling working
- **WHEN** `requireLocalProof` is unset and the desktop shell, the `pi-dashboard` CLI, the bridge extension or the reload script presents its local proof
- **THEN** it SHALL be admitted without any configuration change

#### Scenario: marker-less loopback relay denied under strict mode
- **WHEN** `requireLocalProof` is `true` and a loopback request with no forwarding header, no cookie, and no token calls a `control`/`operate` `/api/*` route, opens `/ws`, `/ws/terminal/<id>` or `/live/*`, or calls a pairing operator route
- **THEN** the request SHALL be denied

#### Scenario: observe-tier route still allowed under strict mode
- **WHEN** `requireLocalProof` is `true` and a bare loopback request calls an `observe`-tier `/api/*` route
- **THEN** the request SHALL be admitted

#### Scenario: local-proof cookie admits the desktop browser
- **WHEN** `requireLocalProof` is `true` and the browser presents a valid local-proof cookie obtained via the launcher code
- **THEN** `control`/`operate` routes and every WebSocket scope SHALL be admitted

#### Scenario: loopback trusted entry does not admit a relay under strict mode
- **WHEN** `requireLocalProof` is `true`, `trustedNetworks` contains `127.0.0.1`, and a bare loopback request with no proof calls an `operate` route
- **THEN** the request SHALL be denied

#### Scenario: local token still admits local tooling
- **WHEN** `requireLocalProof` is `true` and a loopback request presents a valid `X-Pi-Local-Token`
- **THEN** it SHALL be admitted as before

#### Scenario: strict mode works without OAuth providers
- **WHEN** `requireLocalProof` is `true` and no OAuth provider is configured
- **THEN** the launcher SHALL still mint a code and the browser SHALL still obtain a local-proof cookie

#### Scenario: local-proof code is single-use and token-gated
- **WHEN** a code is minted without a valid local token, or a code is redeemed a second time or after 60 seconds
- **THEN** no code SHALL be minted, and no local-proof cookie SHALL be set

#### Scenario: same-origin return target is honored
- **WHEN** a valid code is redeemed with the return target `/settings/gateway`
- **THEN** the proof cookie SHALL be set and the browser SHALL be sent to `/settings/gateway`

#### Scenario: off-origin return target is refused
- **WHEN** a valid code is redeemed with a return target of `https://evil.example/`, `//evil.example/`, `/\evil.example/`, a double-encoded `%252F%252Fevil.example`, or a value not beginning with `/`
- **THEN** the proof cookie SHALL be set and the browser SHALL be sent to `/`
- **AND** no redirect to any other origin SHALL be issued

#### Scenario: whitespace-smuggled authority is refused
- **WHEN** a valid code is redeemed with a return target containing a TAB, CR or LF before the authority — for example `/<TAB>/evil.example` or `/<CR><LF>/evil.example`
- **THEN** the proof cookie SHALL be set and the browser SHALL be sent to `/`
- **AND** no `Location` value containing a line break SHALL be emitted

#### Scenario: one return-target rule for both redemption and login
- **WHEN** the same return-target value is given to `/auth/local-proof` and to the post-login redirect
- **THEN** both SHALL accept it or both SHALL reject it, because both apply the same predicate

#### Scenario: proof cookie is bound to its port
- **WHEN** a `pi_dash_local` cookie issued by the dashboard on port 8000 is presented to a dashboard on port 8001
- **THEN** it SHALL NOT count as local proof

#### Scenario: idle proof cookie expires
- **WHEN** a `pi_dash_local` cookie has not been used on an admitted request for 12 hours
- **THEN** it SHALL NOT count as local proof

#### Scenario: return target does not revive a spent code
- **WHEN** a code that has already been redeemed is presented again with any return target
- **THEN** no cookie SHALL be set and no return redirect SHALL be issued

### Requirement: Secret-bearing config file is written 0600
Every write of `config.json` SHALL produce a file with mode `0600`, independent
of the process umask, across all write paths. On load, an existing
`config.json` readable by group or others SHALL be tightened to `0600`.

#### Scenario: config file mode on write
- **WHEN** the server writes or updates `config.json` through any write path
- **THEN** the resulting file mode SHALL be `0600`

#### Scenario: legacy world-readable file tightened
- **WHEN** the server loads a `config.json` with mode `0644`
- **THEN** the file mode SHALL become `0600`

### Requirement: Browser device credential is not JS-readable
A browser whose API base is same-origin and that pairs SHALL exchange its paired-device bearer for an
httpOnly, `SameSite=Strict` cookie scoped to `path=/api/` that the server
accepts, on `/api/*` only, as a device credential with the same tier and
revocation as the bearer, and SHALL NOT keep the bearer in `localStorage`. The
exchange route SHALL be callable by a device of any tier. The cookie SHALL NOT
be sent on WebSocket upgrades. A client whose API base is cross-origin SHALL
keep authenticating with `Authorization: Bearer`, but the bearer it holds SHALL be short-lived and rotated (see `bearer-device-auth`), SHALL be kept in a slot specific to that API origin, and SHALL NOT be a non-expiring credential in `localStorage`. The legacy single global bearer slot (`pi-dashboard:device-bearer`) SHALL be discarded on load whatever the API base is: never exchanged for the cookie, never sent to any server, and never migrated into a per-origin slot. A same-origin browser that finds only that legacy slot re-pairs once and then obtains the cookie by pairing. A same-origin browser that cannot keep the cookie SHALL keep its bearer (see `bearer-device-auth`, "Browser keeps its bearer until the cookie is proven") in the per-origin slot for its own origin, never the legacy global slot; that bearer is non-expiring until the cookie is proven, a documented residual, and is not a reason to exchange the legacy slot. WebSocket access SHALL continue to use
single-use tickets, with one exception: a `live`-scope upgrade MAY instead be
admitted by a live-preview capability path (see the `live-server-preview`
capability), which is short-lived, bound to one preview, never the durable
device credential, and never valid on core sockets (`/ws`, `/ws/terminal/*`,
`/ws/bridge`).

#### Scenario: pairing stores no bearer in localStorage
- **WHEN** a browser completes pairing
- **THEN** `localStorage` SHALL hold no bearer value and subsequent `/api/*` requests SHALL authenticate via the cookie

#### Scenario: legacy stored bearer migrated
- **WHEN** the client loads, with a same-origin or a cross-origin API base, with a bearer under the legacy global `localStorage` key
- **THEN** the legacy value SHALL be removed from `localStorage` without being exchanged for the cookie or sent to any server
- **AND** the user SHALL re-pair once, after which a same-origin browser authenticates by the cookie

#### Scenario: revoked device cookie refused
- **WHEN** a paired device is revoked and its browser presents the device cookie
- **THEN** the request SHALL NOT be authenticated

#### Scenario: observe-tier device can exchange
- **WHEN** a paired device with tier `observe` posts its bearer to the exchange route
- **THEN** the cookie SHALL be set and requests SHALL keep tier `observe`

#### Scenario: cross-origin API base keeps the bearer
- **WHEN** the client's API base is on a different origin than the page
- **THEN** no exchange SHALL occur, REST + WS-ticket minting SHALL use `Authorization: Bearer`, and the stored bearer SHALL carry a server-enforced expiry

#### Scenario: legacy global slot is not copied for a cross-origin base
- **WHEN** the client loads with a bearer under the legacy global `localStorage` slot and its API base is cross-origin
- **THEN** the legacy bearer SHALL NOT be copied into a per-origin slot
- **AND** the user SHALL re-pair once with that server

#### Scenario: same-origin keep-failed bearer is kept per origin
- **WHEN** a same-origin browser pairs, the cookie exchange succeeds but the cookie-only check fails
- **THEN** the browser SHALL keep its bearer in the slot for its own origin, keep authenticating with it, and SHALL NOT write it to the legacy global slot

#### Scenario: cross-origin bearers are kept per API origin
- **WHEN** the client has paired with two different cross-origin API bases
- **THEN** each base's bearer SHALL be stored separately and SHALL NOT be sent to, or overwritten by, the other origin

#### Scenario: WS ticket minted via cookie
- **WHEN** a cookie-paired browser opens the WebSocket
- **THEN** it SHALL mint a single-use ticket using the cookie, and the durable credential SHALL NOT ride the socket

#### Scenario: live capability never opens a core socket
- **WHEN** a `/ws` upgrade presents a live-preview capability path or token
- **THEN** it SHALL NOT be admitted by it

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

### Requirement: Dashboard state is never served to an unproven caller
Every route that reads, writes, searches or probes a filesystem path for a client
(`/api/file*`, `/api/session-file`, `/api/pi-resource-file`, `/api/file/write*`,
`/api/grep`, file-mention resolution, open-in-system / reveal, and the live-server
static gates) SHALL
decide on the resolved real path. `<dashboard dir>/local/**` and
`<dashboard dir>/identity.key` SHALL be refused for every caller in every mode,
re-checked against the opened handle. Any other dashboard-dir path SHALL be
refused unless the caller is locally trusted or holds a login session.

The pi-agent credential files SHALL be refused on the same terms as
`<dashboard dir>/local/**`: for every caller, in every mode, at every route and
containment layer (session-cwd anchor including a cwd of `$HOME`, the `~/.pi`
anchor, git-root widening, operator access grants, file-mention resolution, grep
and the writable-markdown allowlist), decided on the resolved real path and
re-checked against the opened handle. The set is, in each agent directory
(`~/.pi/agent`, and the directory named by `PI_CODING_AGENT_DIR` when set):
`auth.json`, `mcp-auth.json`, `providers.json`, `plugin-credentials.json`,
`models.json`, `mcp.json` and `system-one/auth.json`, plus every sibling whose file
name starts with one of those names followed by `.`. The agent directory named by
`PI_CODING_AGENT_DIR` is read from the server process environment only. File names
SHALL be compared exactly on a case-sensitive volume and case-folded only on a
volume that folds case (volume class probed once per directory; a failed probe counts
as folding, so the over-refusing rule applies). Only the entry whose own file name
matches is refused: a file inside a directory whose name merely starts with
`<name>.` (for example `models.json.d/frag.json`) is a different entry and is
admitted. Nothing else under `~/.pi` or the agent directory SHALL be
newly refused: the `~/.pi` anchor stays, so skills, prompts and other agent files
(including `settings.json`) remain readable. The names of the credential files are
not secret, so `GET /api/file/tree` MAY list them; `GET /api/file/exists` for a
credential path is refused like every other credential read (it shares the containment
predicate, so there is no existence oracle). Their content is never served.

The refusal SHALL run on the real path before any in-cwd shortcut, including the
session-file route, and the opened-handle recheck SHALL cover every site that serves
file content: `GET /api/file`, `/api/file/raw`, `/api/file/render`, `/api/file/digest`,
`/api/file/md-read`, `/api/file/sheet`, the EML routes, `GET /api/session-file`,
`GET /api/pi-resource-file`, operator-grant reads and live-server static files. A converter that opens the path
out of process (`/api/file/rendered-pdf`) is decided on the real path before the
call. At the sites that have no refusal shape for this case today, the refusal SHALL
be: HTTP 403 `{"success":false,"error":"path outside working directory"}` for
`/api/file/digest`, `/api/file/md-read`, `/api/file/eml`, `/api/file/eml-attachment` and
`/api/file/rendered-pdf` (the shape `/api/file` and `/api/file/raw` already use), and the
live-server static file's existing not-servable answer, 404
`{"error":"live-server target not found"}`; never a 2xx and never a 500.
`GET /api/pi-resource-file` SHALL apply the same refusal, both tiers, on the
real path after its own location allowlist admits the path.

Search SHALL NOT return a match from a file whose device and inode equal an
always-refused file, whatever name or path it is reached by (a hard link inside the
searched directory included).

`POST /api/file/write-binary` SHALL apply the same refusal to its target on the real
path — for the overwrite and for the content hash it computes and may return — and
SHALL read that hash through the opened-handle recheck. A plugin-registered route that
returns file content SHALL obtain it through the host's guarded read
(`ServerPluginContext.readFileGuarded`, see `dashboard-plugin-loader`), which applies
the same refusal on the real path and the opened-handle recheck, and SHALL refuse the
request when that member is unavailable; it SHALL NOT read the path with plain
filesystem calls.

#### Scenario: local token unreadable from a relayed container
- **WHEN** `requireLocalProof` is unset, any session is running, and a bare loopback request with no proof calls `GET /api/file` for `~/.pi/dashboard/local/token` through that session's `~/.pi` anchor
- **THEN** the server SHALL refuse it and return no file content

#### Scenario: token dir refused even with proof
- **WHEN** a proofed local caller (Electron, CLI) or a signed-in session requests a path inside `~/.pi/dashboard/local/`, or `~/.pi/dashboard/identity.key`
- **THEN** the server SHALL refuse it

#### Scenario: symlink to the state dir is refused
- **WHEN** a session cwd contains a symlink that resolves into `~/.pi/dashboard/local/` and a caller requests it
- **THEN** the server SHALL refuse it, because the decision uses the resolved real path of the opened file

#### Scenario: auth secret unreadable without proof
- **WHEN** `requireLocalProof` is unset and a bare loopback caller without proof, or a paired device, requests `~/.pi/dashboard/config.json`
- **THEN** the server SHALL refuse it

#### Scenario: proofed local editor still opens config.json
- **WHEN** a proofed local caller opens `~/.pi/dashboard/config.json` in the editor pane
- **THEN** the read SHALL be admitted as before

#### Scenario: unproven local caller cannot raise an access prompt
- **WHEN** `requireLocalProof` is unset and a bare loopback request with no proof reads a path outside every containment anchor
- **THEN** the read SHALL be refused without holding the request for an operator access prompt

#### Scenario: grep cannot surface the token
- **WHEN** a bare loopback request with no proof runs `/api/grep` in a session whose cwd contains `.pi/dashboard/local/token`, with or without ripgrep installed
- **THEN** no match or content from that file SHALL be returned

#### Scenario: always-refused file swapped in after the check
- **WHEN** a path is replaced by a symlink to `~/.pi/dashboard/local/token` between the path check and the open
- **THEN** the read SHALL be refused because the opened handle's device and inode match the always-refused file

#### Scenario: provider credentials unreadable at observe tier
- **WHEN** a paired `observe`-tier caller calls `GET /api/file` for `~/.pi/agent/auth.json` through the `~/.pi` anchor of a running session
- **THEN** the server SHALL refuse it and return no file content

#### Scenario: credential file refused even with proof or operate
- **WHEN** a proofed local caller, a signed-in session or an `operate`-tier caller requests `~/.pi/agent/auth.json`, `mcp-auth.json`, `providers.json`, `plugin-credentials.json`, `models.json`, `mcp.json` or `system-one/auth.json`
- **THEN** the server SHALL refuse it

#### Scenario: HOME cwd does not expose credentials
- **WHEN** a session's cwd is `$HOME` and a caller requests `.pi/agent/auth.json` relative to that cwd, or by absolute path
- **THEN** the server SHALL refuse it, because the refusal runs before every anchor

#### Scenario: access grant does not admit a credential file
- **WHEN** an operator grant covers `~/.pi/agent` and a caller requests `~/.pi/agent/auth.json`
- **THEN** the server SHALL refuse it

#### Scenario: relocated agent directory is covered
- **WHEN** `PI_CODING_AGENT_DIR=/srv/pi-agent` is set and a caller requests `/srv/pi-agent/auth.json`
- **THEN** the server SHALL refuse it
- **AND** `~/.pi/agent/auth.json` SHALL still be refused

#### Scenario: quarantine and backup siblings are refused
- **WHEN** a caller requests `~/.pi/agent/auth.json.corrupt-20260101T000000Z`
- **THEN** the server SHALL refuse it

#### Scenario: symlink to a credential file is refused
- **WHEN** a session cwd contains a symlink that resolves to `~/.pi/agent/auth.json` and a caller requests it
- **THEN** the server SHALL refuse it, because the decision uses the resolved real path

#### Scenario: credential file swapped in after the check
- **WHEN** a path is replaced by a symlink or hard link to `~/.pi/agent/auth.json` between the path check and the open
- **THEN** the read SHALL be refused because the opened handle's device and inode match the credential file

#### Scenario: mention resolution does not resolve a credential file
- **WHEN** a file mention `~/.pi/agent/auth.json` is resolved for a session
- **THEN** the resolver SHALL return no match

#### Scenario: grep cannot surface or read credential content
- **WHEN** `/api/grep` runs in a session whose cwd is `$HOME`, with or without ripgrep installed, for a string that occurs in `~/.pi/agent/auth.json`
- **THEN** no match from that file SHALL be returned
- **AND** the JS fallback scan SHALL NOT read that file

#### Scenario: session-file in-cwd shortcut does not bypass the refusal
- **GIVEN** a running session whose cwd is `$HOME`
- **WHEN** an `observe`-tier caller requests `GET /api/session-file` with `path` `.pi/agent/auth.json`
- **THEN** the server SHALL respond 403 and return no file content
- **AND** the same request for `.pi/dashboard/local/token` SHALL respond 403

#### Scenario: pi-resource-file refuses provider credentials
- **WHEN** an `observe`-tier caller calls `GET /api/pi-resource-file` with `path` `~/.pi/agent/auth.json`
- **THEN** the server SHALL respond 403 and return no file content

#### Scenario: pi-resource-file through a HOME cwd cannot read dashboard state
- **GIVEN** a session whose cwd is `$HOME`, so `<cwd>/.pi/` is an admitted resource location
- **WHEN** an unproven caller requests `GET /api/pi-resource-file` for `~/.pi/dashboard/config.json`
- **THEN** the server SHALL refuse it
- **AND** the same request for `~/.pi/dashboard/local/token` SHALL be refused for every caller

#### Scenario: pi-resource-file decides on the real path of a symlink
- **WHEN** a symlink under a `node_modules/` directory resolves to `~/.pi/agent/auth.json` and a caller requests it through `GET /api/pi-resource-file`
- **THEN** the server SHALL refuse it, because the decision uses the resolved real path

#### Scenario: pi-resource-file still serves resource files
- **WHEN** a caller requests `GET /api/pi-resource-file` for `~/.pi/agent/skills/<name>/SKILL.md`
- **THEN** the file SHALL be served exactly as before this change

#### Scenario: grep drops a hard link to a credential file
- **GIVEN** a file inside the session cwd that is a hard link to `~/.pi/agent/auth.json`
- **WHEN** `/api/grep` runs in that session, with or without ripgrep installed, for a string that occurs in the credential file
- **THEN** no match from the hard-linked file SHALL be returned
- **AND** matches from ordinary files SHALL still be returned

#### Scenario: a file named like a models fragment is refused as a sibling
- **WHEN** a caller requests `~/.pi/agent/models.json.d`
- **THEN** the server SHALL refuse it, because its name starts with `models.json.`

#### Scenario: children of a directory named like a credential sibling are admitted
- **GIVEN** `~/.pi/agent/models.json.d/frag.json` and `~/.pi/agent/auth.json.bak/x.txt` exist
- **WHEN** a caller reads either file
- **THEN** the credential refusal SHALL NOT apply to it by name, because only the entry whose own name starts with `<name>.` is refused
- **AND** a request that resolves to a credential file's inode SHALL still be refused

#### Scenario: session-file refuses a swapped-in credential file
- **WHEN** a path inside the session cwd is replaced by a symlink or hard link to `~/.pi/agent/auth.json` between the check and the open
- **THEN** `GET /api/session-file` SHALL refuse the read because the opened handle matches the credential file

#### Scenario: grant reads are rechecked after open
- **GIVEN** an operator grant admits a directory
- **WHEN** a path inside it is swapped for a link to `~/.pi/agent/auth.json` after the containment check and read through any grant-admitted byte-serving site
- **THEN** the read SHALL be refused because the opened handle matches the credential file

#### Scenario: digest, markdown read, EML and live-server static recheck the handle
- **WHEN** a path is swapped for a link to `~/.pi/agent/auth.json` after the check and requested through `GET /api/file/digest`, `GET /api/file/md-read`, `GET /api/file/eml`, `GET /api/file/eml-attachment` or a live-server static file
- **THEN** each file route SHALL answer 403 `{"success":false,"error":"path outside working directory"}` and the live-server static file SHALL answer 404 `{"error":"live-server target not found"}`
- **AND** none SHALL return content or a digest of it

#### Scenario: listing the credential file names is not a disclosure
- **WHEN** a caller lists `~/.pi/agent` through `GET /api/file/tree`
- **THEN** the listing MAY include `auth.json` by name, and no content SHALL be returned
- **WHEN** a caller probes `GET /api/file/exists` for `~/.pi/agent/auth.json`
- **THEN** the route SHALL refuse it exactly like a content read, so the probe is not an existence oracle

#### Scenario: markdown write cannot target a credential sibling
- **WHEN** a caller asks the writable-markdown route to write `~/.pi/agent/auth.json.md`
- **THEN** the write SHALL be refused

#### Scenario: case-sensitive volume keeps distinct names
- **GIVEN** a case-sensitive volume holding both `auth.json` and `Auth.json` in the agent directory
- **WHEN** a caller requests `Auth.json`
- **THEN** the credential refusal SHALL NOT apply to it by name
- **AND** a request that resolves to the `auth.json` inode SHALL still be refused

#### Scenario: case-insensitive volume folds names
- **GIVEN** a case-insensitive volume
- **WHEN** a caller requests `~/.pi/agent/AUTH.JSON`
- **THEN** the server SHALL refuse it

#### Scenario: volume probe failure counts as folding
- **GIVEN** the volume-class probe of an agent directory fails
- **WHEN** a caller requests `~/.pi/agent/Auth.json`
- **THEN** the server SHALL refuse it, and the probe SHALL be made once per directory and cached

#### Scenario: write-binary refuses a hard link to a credential file
- **GIVEN** a file `x.docx` inside the admitted cwd that is a hard link to `~/.pi/agent/auth.json` and an enabled edit claim listing `.docx`
- **WHEN** a caller posts `/api/file/write-binary` with `mode=overwrite` for `x.docx` and an `expectSha1` that does not match
- **THEN** the server SHALL respond 403 `"target is not a writable handler file in scope"`
- **AND** no SHA-1 of the credential file SHALL appear in any response, and the file SHALL be unchanged

#### Scenario: write-binary refuses a credential target under a claimed extension
- **GIVEN** an enabled edit claim that lists `.json` and a cwd of `$HOME`
- **WHEN** a caller posts `/api/file/write-binary` for `.pi/agent/auth.json` in either mode
- **THEN** the server SHALL refuse it with 403 and write nothing

#### Scenario: write-binary still saves an ordinary handler file
- **WHEN** a caller saves a claimed file inside the cwd that is not a state or credential file
- **THEN** the save SHALL behave exactly as before this change

#### Scenario: flows plugin file route refuses a symlink to a credential file
- **GIVEN** a live session whose bridge reports a flow source `<cwd>/x.md` that is a symlink to `~/.pi/agent/auth.json`
- **WHEN** an `observe`-tier caller requests `GET /api/plugins/flows/file` for that session and path
- **THEN** the server SHALL respond 403 `"not a flow file of this session"` and return no file content

#### Scenario: flows plugin file route still serves a reported flow file
- **WHEN** an `observe`-tier caller requests a reported flow YAML or agent markdown file that is an ordinary file
- **THEN** its content SHALL be returned exactly as before this change

#### Scenario: automation plugin routes refuse a symlinked prompt or result file
- **GIVEN** `<cwd>/.pi/automation/<name>/prompt.md` (or a run's `result.md`) is a symlink to `~/.pi/agent/auth.json`
- **WHEN** a caller requests `GET /api/plugins/automation/definition` (or `/result`)
- **THEN** no credential bytes SHALL be returned and the route SHALL take its existing failed-read branch

#### Scenario: plugin route fails closed without the host seam
- **WHEN** a plugin file route runs on a host whose plugin context has no guarded read
- **THEN** it SHALL refuse the request and SHALL NOT fall back to reading the path directly

#### Scenario: other agent files stay readable
- **WHEN** a caller inside the `~/.pi` anchor requests `~/.pi/agent/skills/<name>/SKILL.md` or `~/.pi/agent/settings.json`
- **THEN** the read SHALL be admitted exactly as before this change

### Requirement: Secrets exposed before this version are rotated once
On the first start of a server that carries this change, under an exclusive
lock, the server SHALL rotate the local token and `auth.secret` exactly once,
recording a rotation epoch so later starts do not rotate again. Rotation SHALL
happen before the server derives any verifier or proof key from them; if it
cannot complete, the server SHALL NOT start. Every
login session and local-proof cookie issued before the rotation SHALL stop
being valid.

#### Scenario: first start rotates once
- **WHEN** a server carrying this change starts on a HOME whose rotation epoch is below this change's epoch
- **THEN** the local token and `auth.secret` SHALL be replaced, the epoch SHALL be recorded, and a second start SHALL NOT rotate again

#### Scenario: harvested secrets stop working
- **WHEN** a token or `auth.secret` value read before the upgrade is used after the first start
- **THEN** a proof minted from the old token, and a session JWT signed with the old secret, SHALL be rejected

#### Scenario: local tooling follows the new token
- **WHEN** the CLI, the bridge, Electron or the reload script runs after the rotation
- **THEN** it SHALL use the new token without configuration, because each reads the token file per use

#### Scenario: rotation failure fails closed
- **WHEN** the rotation lock cannot be acquired within 35 seconds, or the token or `auth.secret` write fails
- **THEN** the server SHALL exit 1 without listening, log one line naming the failed step and the lock and epoch paths, leave the epoch unwritten, and the next start SHALL retry the whole rotation

#### Scenario: concurrent first starts rotate once
- **WHEN** two servers carrying this change start at the same time on one HOME
- **THEN** exactly one rotation SHALL happen and both SHALL use the rotated values

### Requirement: Auth-relevant mutations leave an audit line
The server SHALL write one audit log line for each of: paired-device revoke, direct device-token mint, bearer rotation, provider credential write or delete (API-key PUT, provider DELETE, flow value input), Radius MCP configure, and OAuth flow start. A line SHALL carry the event name, the device id prefix or actor, and the socket-peer IP where a request exists. A line SHALL NEVER contain a token, key, secret, code or submitted value.

#### Scenario: Device revoke is logged
- **WHEN** an operator revokes a paired device
- **THEN** a line naming the revoke event, the first 8 characters of the device id, the actor and the peer IP SHALL be logged
- **AND** the line SHALL NOT contain the bearer or its hash

#### Scenario: Token mint and rotation are logged
- **WHEN** a device token is minted directly, or a browser bearer is rotated
- **THEN** a line naming the event, the device id prefix and the peer IP SHALL be logged without any token value

#### Scenario: Provider credential write and delete are logged
- **WHEN** a provider API key is stored or a provider credential is deleted
- **THEN** a line naming the event and provider, the actor and the peer IP SHALL be logged
- **AND** the line SHALL NOT contain the key

#### Scenario: Flow value input is logged without the value
- **WHEN** a value is submitted to `POST /api/provider-auth/flow/:flowId/input` (an authorization code or a redirect URL carrying one)
- **THEN** a line naming the event, the flow id prefix, the actor and the peer IP SHALL be logged
- **AND** the line SHALL NOT contain the submitted value

#### Scenario: Radius MCP configure is logged
- **WHEN** `POST /api/provider-auth/radius/mcp` writes the Radius MCP server entry that routes the Radius credential
- **THEN** a line naming the event, the actor and the peer IP SHALL be logged without any header or credential content

#### Scenario: OAuth start is logged with the request IP
- **WHEN** a provider OAuth flow is started
- **THEN** a line naming the event, the provider, the actor and the requesting peer IP SHALL be logged

#### Scenario: Peer IP is the socket peer only
- **WHEN** a request arrives through a tunnel or carries forwarding headers
- **THEN** the logged IP SHALL be the socket peer address (loopback for tunnel traffic) and SHALL NOT be taken from any forwarding header

#### Scenario: System writers are attributed
- **WHEN** a credential is written by a system process (legacy migration or token refresh) rather than a request
- **THEN** the actor SHALL be recorded as `system` and no IP SHALL be required

#### Scenario: Pairing decision lines keep their format
- **WHEN** a pairing request is approved, denied, locked out or expires
- **THEN** the existing `[pairing] <verb> id=<8>` line SHALL be emitted unchanged, with no IP required, because the pairing core has no request context

### Requirement: Audit values are sanitized and refusals are audited
Every value written to an audit line SHALL have each character outside `[\w.:-]` replaced with `_`; a device id prefix SHALL be taken after sanitizing. A refused bearer rotation of a known device SHALL be audited as `[pairing] rotate_refused id=<8> reason=<code> ip=<ip>`. A revoke of an unknown id SHALL NOT be audited. A failure to write an audit line SHALL NOT fail the mutation.

#### Scenario: Control characters cannot forge a line
- **WHEN** an audited value contains a newline, space or other character outside `[\w.:-]`
- **THEN** each such character SHALL appear as `_` and the entry SHALL stay on one line

#### Scenario: Refused rotation is audited
- **WHEN** a rotation of a known device is refused (expired, superseded, rate limited or failed)
- **THEN** a line `[pairing] rotate_refused id=<8> reason=<code> ip=<ip>` SHALL be logged with the refusal's error code and no token

#### Scenario: Unknown-id revoke is not audited
- **WHEN** a revoke targets an id absent from the registry
- **THEN** no audit line SHALL be written for it

#### Scenario: Audit write failure fails open
- **WHEN** the audit line cannot be written during a mutation
- **THEN** the mutation SHALL still complete

### Requirement: Health reports the caller's own network-guard verdict
`GET /api/health` SHALL include `networkAccess: { error: "network_not_allowed", hint }` if and only if the REST network pass predicate would refuse that request, and the caller is not one for which `localProof: "required"` is reported; the admission list MAY be read up to 1 s stale. The REST network guards and the health field SHALL share one predicate function. The `hint` SHALL be the generic `403 network_not_allowed` hint constant.

#### Scenario: Unpaired remote caller is told it is refused
- **GIVEN** `network.trustMode: "pair"` with no OAuth provider
- **WHEN** a non-loopback caller with no device cookie, bearer or session requests `/api/health`
- **THEN** the response SHALL be `200` with `networkAccess.error === "network_not_allowed"` and the generic hint
- **AND** a per-route-guarded route from the same caller SHALL answer `403 network_not_allowed` with the same hint

#### Scenario: Signed-out caller on an OAuth server also gets the verdict
- **GIVEN** `network.trustMode: "pair"` with a sign-in method configured (OAuth provider or passkeys)
- **WHEN** a non-loopback caller with no device cookie, bearer or session requests `/api/health`
- **THEN** the response SHALL be `200` with the same `networkAccess` value
- **AND** guarded routes from that caller SHALL keep answering `401` from the auth hook, unchanged

#### Scenario: Admitted callers see no field
- **WHEN** `/api/health`, with or without a query string, is requested by a genuinely-local proofed caller, a local-token caller, a paired device (bearer or device cookie), a signed-in session, or (in `legacy` mode) a trusted-network caller
- **THEN** the body SHALL NOT contain `networkAccess`

#### Scenario: Local-proof caller gets only the local-proof field
- **WHEN** a bare-loopback caller lacking proof requests `/api/health` under `requireLocalProof`
- **THEN** the body SHALL contain `localProof: "required"` and SHALL NOT contain `networkAccess`

#### Scenario: Verdict failure omits the field
- **WHEN** evaluating the verdict throws
- **THEN** `/api/health` SHALL answer `200` without `networkAccess`

### Requirement: Health network verdict has no admission side effects
Reporting `networkAccess` on `/api/health` SHALL NOT admit the caller, record a block event, raise an access-grant prompt, change any network-only admission counter, or emit a per-request trusted-list or network-only log line. Existing config-snapshot diagnostics are unchanged.

#### Scenario: Refused caller polling health has no side effects
- **WHEN** an unpaired remote caller requests `/api/health` repeatedly
- **THEN** no block event SHALL be recorded and no access-grant prompt SHALL be raised
- **AND** (accepted residual) credential probing against `/api/health` alone is therefore unrecorded, while WebSocket and per-route-guarded attempts stay recorded

#### Scenario: Trusted legacy caller polling health is not counted
- **GIVEN** `legacy` mode and a caller admitted only by a trusted-network entry
- **WHEN** it requests `/api/health` repeatedly
- **THEN** the network-only admission snapshot (admissions, distinct peers) SHALL be unchanged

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
