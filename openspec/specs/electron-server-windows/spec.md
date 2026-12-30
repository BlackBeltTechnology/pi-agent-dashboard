# electron-server-windows Specification

## Purpose
Lets the Electron app pair with other dashboards on the network from its main process and open each paired dashboard in its own window, on that dashboard's own origin, so the remote dashboard's own client runs against its own server with same-origin device auth while the local dashboard keeps running.

## Requirements

### Requirement: Main-process discovery of other dashboards
The Electron main process SHALL start browsing the local network for dashboard adverts when the app is ready and SHALL keep browsing until the app quits, maintaining a list of discovered servers, each with its display name, advertised fingerprint (when present), host, port and whether a paired keyring entry exists for that fingerprint. The list SHALL exclude adverts discovery marks as local to this machine (the dashboard this app runs). An advert from another machine that carries the local dashboard's fingerprint SHALL still be listed, labelled "same identity as this dashboard". Wherever a fingerprint is shown or logged in short form, the short form SHALL be `sha256:` followed by the first 16 characters of the fingerprint's base64url part. The list SHALL be readable only by the app's trusted windows (see "Server window requests are validated in the main process"); a request from any other frame SHALL be refused and SHALL return no data. A server that advertises no fingerprint SHALL be listed as "identity not advertised" and SHALL be connectable only through the trust-on-first-use path used for a manually entered URL. An advertised display name is untrusted text: wherever the app renders it (lists, menus, window titles, the connecting window) Unicode control and format characters SHALL be removed and the result truncated to at most 64 bytes of UTF-8 on a character boundary; an empty result SHALL fall back to the host.

#### Scenario: Discovered server appears in the list
- **GIVEN** a dashboard named `home-imac` advertises fingerprint F at `192.168.16.204:8000`
- **WHEN** a trusted window requests the discovered servers
- **THEN** the list SHALL contain an entry with name `home-imac`, fingerprint F, host `192.168.16.204`, port `8000` and paired state "not paired"

#### Scenario: Own dashboard is not listed
- **WHEN** the local dashboard's own advert is discovered
- **THEN** it SHALL NOT appear in the discovered list

#### Scenario: Server window cannot read the list
- **WHEN** a frame showing a remote dashboard origin requests the discovered servers
- **THEN** the request SHALL be refused and no server data SHALL be returned

#### Scenario: Bidi override in an advertised name is stripped
- **WHEN** a server advertises a name containing U+202E
- **THEN** no rendered label, menu item or window title SHALL contain U+202E

### Requirement: Identity is verified before any pairing request or credential use
Before knocking a server, and before sending a stored credential to it, the main process SHALL challenge the target address for its identity and SHALL compare the proven fingerprint with the expected one. The expected fingerprint SHALL be the keyring pin when a keyring entry exists, else the fingerprint advertised in discovery; when both exist they SHALL be equal, otherwise the target SHALL be refused as an identity mismatch. When neither exists (manual URL, or an advert without a fingerprint), the full proven fingerprint SHALL be shown to the user in the connecting window with a prompt to compare it with the fingerprint shown on that dashboard, the request SHALL be sent only after the user confirms, and the fingerprint SHALL be pinned only when pairing is approved (trust on first use). A proven fingerprint equal to this machine's own dashboard fingerprint, itself proven against the local server and never taken from an advert, SHALL mark that address as a wrong address: the next alternative address of the same server SHALL be tried, and when none remains the target SHALL be reported unreachable, not as a mismatch. Any other non-expected fingerprint is a mismatch. On mismatch the main process SHALL NOT knock, SHALL NOT send any credential, SHALL NOT replace the pin, and SHALL report an identity mismatch naming the server's label and both short fingerprints. The knock response fingerprint SHALL equal the proven fingerprint before a bearer is stored. A target that cannot answer the identity challenge (unreachable, or a dashboard too old to have one) SHALL be reported as "cannot verify this dashboard's identity", distinct from a mismatch, and SHALL NOT be knocked.

#### Scenario: Impostor at a discovered address is not knocked
- **GIVEN** discovery advertised fingerprint F for `192.168.16.204:8000`
- **WHEN** the challenge at that address proves fingerprint G ≠ F, and G is not this machine's own fingerprint
- **THEN** no pairing request SHALL be sent and the connecting window SHALL show an identity-mismatch error

#### Scenario: Pinned server answers with a different identity
- **GIVEN** a keyring entry pinned to fingerprint F
- **WHEN** the user opens that server and the address proves fingerprint G ≠ F
- **THEN** no credential SHALL be sent to that address, no window SHALL load it, and the pin SHALL remain F

#### Scenario: Manual URL pins on approval after user confirmation
- **GIVEN** no keyring entry and no advert for `http://10.0.0.5:8000`
- **WHEN** the user connects and the challenge proves fingerprint H
- **THEN** the connecting window SHALL show the short form of H and SHALL NOT send the request until the user chooses "Send request"
- **AND** WHEN the user sends it and the operator approves, the keyring entry SHALL be created pinned to H

#### Scenario: Dashboard without an identity challenge
- **WHEN** the challenge at the target answers with a non-success status or does not answer
- **THEN** the connecting window SHALL say the dashboard's identity cannot be verified (it may be unreachable or too old) and no pairing request SHALL be sent

#### Scenario: Knock target reaches this machine itself
- **GIVEN** discovery advertised fingerprint F with addresses `192.168.64.1` and `192.168.16.203`
- **WHEN** `192.168.64.1` proves this machine's own fingerprint and `192.168.16.203` proves F
- **THEN** no identity mismatch SHALL be reported and the pairing request SHALL be sent to `192.168.16.203` only

### Requirement: Main-process LAN knock pairing
Connecting to a server that has no usable keyring credential SHALL run the LAN knock pairing flow from the main process and SHALL show its progress in an app-owned "Connecting to ‹name›" window that loads only bundled content. Before the request is sent, the window SHALL show the target's label, address and short proven fingerprint and an editable "Device name" field prefilled with the computer's name; the request SHALL be sent only when the user chooses "Send request", carrying the field's value as the requester name (empty ⇒ no name) and the device key for that server (`device-key-mutual-check`), which SHALL be generated in memory at that moment after a fresh identity challenge that proved the server, and SHALL be written to the keyring only when the request is approved. For an `http` host the key proof and the request SHALL go only to the address literal whose challenge proved the pin in that same selection ("Proof and use are bound to the same address"); an `https` host keeps its name. While waiting, the window SHALL show the 8-digit confirmation code grouped as two blocks of 4 digits, the instruction to type it on the dashboard machine, the time left until expiry, and, for an `http:` target, that the request and resulting access travel unencrypted on this network. A "Stop waiting" action SHALL stop polling locally and SHALL state that the request stays visible on that dashboard until it expires. On approval the bearer and the device key SHALL be stored in the keyring (the key's private part encrypted as the bearer is) and the server window SHALL open. Knock pairing works only for a dashboard on the same local network segment (the knock admission gates). A rejected, expired or refused request SHALL show a plain-language reason (the same refusal-code meanings as the browser request landing, including the remedy for `knock_disabled`, `knock_not_lan`, `knock_pending` and `knock_busy`) and SHALL store nothing (the in-memory device key created for that request SHALL be discarded, as it SHALL be on "Stop waiting", on expiry and when the app quits or crashes). The confirmation code and the bearer and device private key SHALL never reach any renderer other than the connecting window (the code only) and SHALL never be logged.

#### Scenario: Successful pairing opens the server window
- **GIVEN** `home-imac` accepts LAN requests
- **WHEN** the user chooses Connect on `home-imac`, chooses "Send request", and the operator types the shown code on `home-imac`
- **THEN** the connecting window SHALL show the code as `4821 7730` while waiting
- **AND** after approval a keyring entry for `home-imac` SHALL exist and its server window SHALL open

#### Scenario: Disabled server explains the remedy
- **WHEN** the knock is refused with `knock_disabled`
- **THEN** the connecting window SHALL say the dashboard is not accepting requests from this network and that its owner can enable this in Gateway
- **AND** no keyring entry SHALL be created

#### Scenario: Approval stores the device key
- **WHEN** the operator approves a request that carried a device key
- **THEN** the keyring entry SHALL hold the bearer and that device key, the private part encrypted

#### Scenario: Rejected or expired request leaves no key
- **WHEN** the operator denies the request or it expires
- **THEN** no device key SHALL exist in the keyring or on disk, and the in-memory key SHALL be discarded

#### Scenario: Stopping the wait stores nothing
- **WHEN** the user chooses "Stop waiting" before the operator decides
- **THEN** polling SHALL stop, no keyring entry or device key SHALL be stored, and the window SHALL say the request remains on that dashboard until it expires

#### Scenario: Off-link dashboard explains the limit
- **WHEN** the knock is refused with `knock_not_lan` (for example a dashboard reached through a tunnel or VPN)
- **THEN** the connecting window SHALL say requests are accepted only from the same local network and SHALL store nothing

#### Scenario: User clears the device name
- **WHEN** the user empties the "Device name" field and sends the request
- **THEN** the request SHALL carry no requester name

### Requirement: Server keyring
The app SHALL persist paired servers in a keyring file in the shell's managed directory (the directory holding the shell's dashboard settings file), keyed by server fingerprint. Each entry SHALL hold a display label, the pinned public key and fingerprint, the last known hosts (most recent first, capped), the bearer and, when one exists, the device key for that server as defined by `device-key-mutual-check` (its public key and its private key). The bearer and the device private key SHALL be stored only in encrypted form using the operating system's credential encryption; on POSIX systems the file SHALL be created with owner-only permissions and an existing file with broader permissions SHALL be tightened on load; on Windows it SHALL live in the user's profile directory, whose access list limits it to that user. When operating-system encryption is unavailable, the bearer and the device private key SHALL be kept in memory for the current app run only, the entry SHALL be marked "not remembered", the server's window storage SHALL NOT persist to disk, and the user SHALL be told the server must be paired again after restart. A stored bearer that can no longer be decrypted SHALL be discarded and its entry marked "needs pairing" (pin, label and hosts kept). A stored device private key that can no longer be decrypted SHALL be discarded on its own (the entry keeps its credential and binds a new key on its next authenticated call). A build that does not know the device key SHALL be able to read the keyring file, ignoring the field. An unreadable or malformed keyring file SHALL NOT crash the app: it SHALL be set aside under a distinct name, the keyring SHALL start empty, and the event SHALL be logged. Each known host SHALL record its scheme. A host learned from discovery (always `http`) for a pinned fingerprint SHALL be added to that entry's last known hosts only after the identity challenge at that host proves the pinned fingerprint, and SHALL never replace or precede an `https` host of that entry. No renderer SHALL ever receive a bearer or a device private key; the main process signs device proofs and returns only the resulting status. A route delivered with a pairing result SHALL be added the same way: only after validation and only after the challenge at it proves the pinned fingerprint. Each known host SHALL also record its source (`saved` for an address the user entered, `mdns` for one learned from discovery, `pairing` for one delivered with a pairing result; the same values a known-servers route uses); a host with no recorded source, written by an earlier version, SHALL be treated as having an unknown source and used exactly as before. At most 3 delivered routes SHALL be stored per pairing result (the first delivered `https` routes that pass validation and proof), after which the existing cap of 5 known hosts, most recent first with `https` hosts ahead of `http` hosts, applies unchanged.

#### Scenario: Bearer is not stored in clear text
- **GIVEN** operating-system encryption is available
- **WHEN** a server is paired and a device key was created for it
- **THEN** the keyring file SHALL NOT contain the bearer or the device private key in clear text
- **AND** on POSIX systems the file mode SHALL be `0600`

#### Scenario: Encryption unavailable keeps the bearer off disk
- **GIVEN** operating-system encryption is unavailable
- **WHEN** a server is paired and its window is opened
- **THEN** neither the keyring file nor the window's cookie or storage SHALL write the bearer or the device private key to disk, the entry SHALL be marked "not remembered", and the server window SHALL still open for this run

#### Scenario: Undecryptable bearer
- **WHEN** the stored bearer for `home-imac` cannot be decrypted
- **THEN** the entry SHALL keep its pin and be shown "needs pairing", and opening it SHALL offer "Pair again"

#### Scenario: Corrupt keyring is set aside
- **WHEN** the app starts with a keyring file that is not valid
- **THEN** the app SHALL start with an empty keyring, keep the bad file under a distinct name, and log the event

#### Scenario: Moved server heals its address
- **GIVEN** an entry pinned to F with last host `192.168.16.204`
- **WHEN** discovery advertises F at `192.168.16.77` and the challenge there proves F
- **THEN** `192.168.16.77` SHALL become the entry's most recent host

#### Scenario: Address saved in the dashboard reaches a moved server
- **GIVEN** an entry pinned to F whose last known hosts no longer answer, and the local dashboard's saved server list holds `192.168.16.208` for F
- **WHEN** the user opens that server and the challenge at `192.168.16.208` proves F
- **THEN** its window SHALL open there and `192.168.16.208` SHALL be kept in the entry's last known hosts

#### Scenario: Delivered route is kept after proof
- **GIVEN** an entry pinned to F and an approval that delivered `https://h0me1mac.share.zrok.io`
- **WHEN** the challenge there proves F
- **THEN** the entry's last known hosts SHALL include it with scheme `https` and source `pairing`

#### Scenario: Delivered route proving another identity is dropped
- **WHEN** the challenge at a delivered route proves a fingerprint other than the pin
- **THEN** the route SHALL NOT be stored and an identity mismatch line SHALL be logged

#### Scenario: Only the first delivered routes are kept
- **GIVEN** an approval that delivered five valid `https` routes that all prove the pinned fingerprint
- **WHEN** the routes are recorded
- **THEN** only the first three delivered SHALL be stored, and the entry SHALL still hold at most five known hosts

#### Scenario: Undecryptable device key is dropped alone
- **WHEN** the stored device private key for `home-imac` cannot be decrypted but its bearer can
- **THEN** the entry SHALL keep its credential and show "Paired · key pending", and the app SHALL bind a new key on the next authenticated call

#### Scenario: Device private key never reaches a renderer
- **WHEN** the dashboard page or any window asks the app for the servers list or a server's state
- **THEN** the answer SHALL contain no device private key, and device proofs SHALL be signed in the main process

#### Scenario: Entry with a device key survives an older build
- **WHEN** a build that predates the device key reads a keyring file whose entry has one
- **THEN** it SHALL load the entry's label, hosts and bearer normally, ignoring the device key

### Requirement: One window per paired server on its own origin
Opening a paired server SHALL focus its existing window when one is open (restoring it if minimized); otherwise it SHALL create a window bound to a storage partition derived from the server's fingerprint (persistent unless the entry is "not remembered"), so each server's cookies and storage are isolated from the local dashboard and from every other server. Before loading, the main process SHALL pick a host from the entry's last known hosts and current discovery whose identity challenge proves the pinned fingerprint, SHALL exchange the bearer for the device cookie inside that partition, and SHALL then load the server's own origin (IPv6 literals bracketed). The window SHALL have no preload script, no Node integration, context isolation and the renderer sandbox enabled. Any top-level navigation, including a redirect of a top-level navigation, whose origin differs from the server's origin SHALL be cancelled; new-window requests SHALL be denied. A cancelled or denied URL SHALL be opened in the system browser only when its scheme is `http`, `https` or `mailto`, and SHALL otherwise be dropped. The window title SHALL be the server's label followed by the page title, the page title sanitised like an advertised name. Window size and position SHALL be remembered per server, outside the keyring. The device cookie authenticates only the server's `/api/` routes, so features served outside `/api/` (live previews, the editor) are available in a server window only where that server's own network rules admit this machine. While a server window is open, the main process SHALL re-verify the identity at its host every 60 seconds, when the window regains focus at least 60 seconds after the last verification, and when the system resumes from sleep. When a re-verification proves any fingerprint other than the pin, it SHALL follow "A failed re-verification re-selects the host"; when the challenge cannot be completed (transport failure) it SHALL leave the window loaded, show "not reachable" in the window title, immediately rerun host selection (replacing the window when another host proves the pin), and otherwise retry at the next trigger. Opening (or the open request for) a server that has no usable credential SHALL start the pairing flow instead of loading. For `http` hosts the window origin, the credential exchange and every re-verification SHALL use the address literal that proved the pin (see "Proof and use are bound to the same address"). Host selection SHALL challenge candidates concurrently in ordered batches of at most 12, SHALL prefer stored `https` hosts, then stored `http` hosts, then discovered hosts, and SHALL finish within 5 seconds. A device-cookie exchange that fails for any reason other than a refusal (see "Revoked or expired credentials offer re-pairing") SHALL load nothing, change nothing, and tell the user the server is unreachable.

#### Scenario: Opening a paired server loads its origin authenticated
- **GIVEN** a keyring entry for `home-imac` reachable at `192.168.16.204:8000`
- **WHEN** the user opens `home-imac`
- **THEN** a window titled with `home-imac` SHALL load `http://192.168.16.204:8000/` with the device cookie already set in its partition
- **AND** the dashboard shown SHALL be `home-imac`'s own client, authenticated as the paired device

#### Scenario: Second open focuses the existing window
- **GIVEN** the `home-imac` window is open
- **WHEN** the user opens `home-imac` again
- **THEN** the existing window SHALL be focused and no second window SHALL be created

#### Scenario: Partitions are isolated
- **WHEN** the `home-imac` window and the local dashboard window are both open
- **THEN** cookies and storage set in one SHALL NOT be visible to the other

#### Scenario: Server window has no privileged bridge
- **WHEN** script in a server window inspects its global scope
- **THEN** no app-provided bridge object SHALL be present and any app IPC channel SHALL be unreachable

#### Scenario: Off-origin navigation goes to the system browser
- **WHEN** a link in the `home-imac` window targets `https://example.com`
- **THEN** the window SHALL stay on `home-imac` and the link SHALL open in the system browser

#### Scenario: Off-origin redirect is cancelled
- **WHEN** a top-level navigation in the `home-imac` window to a same-origin URL is redirected to `http://evil.test/`
- **THEN** the window SHALL NOT load `http://evil.test/`

#### Scenario: Dangerous scheme is dropped
- **WHEN** script in the `home-imac` window calls `window.open("file:///Applications/Calculator.app")`
- **THEN** no window SHALL open and the system browser SHALL NOT be invoked

#### Scenario: No host proves the identity
- **WHEN** no known or discovered host for the entry proves the pinned fingerprint
- **THEN** no window SHALL load, no credential SHALL be sent, and the user SHALL be told the server is unreachable or answered with a different identity

#### Scenario: Closing a server window closes only that window
- **WHEN** the user closes the `home-imac` window
- **THEN** that window SHALL be destroyed (not hidden to the tray), its bounds SHALL be remembered, and the local dashboard window and server SHALL be unaffected

#### Scenario: Address taken over while the window is open
- **GIVEN** the `home-imac` window is open and was verified more than 60 seconds ago
- **WHEN** the next re-verification proves a fingerprint other than `home-imac`'s pin and other than this machine's own, and no other candidate proves the pin
- **THEN** the window SHALL be navigated to a blank page, every device cookie in the partition SHALL be removed, and the identity mismatch SHALL be reported

#### Scenario: Server briefly unreachable while the window is open
- **WHEN** a re-verification cannot reach `home-imac`
- **THEN** the window SHALL stay loaded and its title SHALL say "not reachable" until a later re-verification succeeds

### Requirement: Revoked or expired credentials offer re-pairing
The device-cookie exchange is the authority on whether this app's credential is still accepted: it SHALL be treated as refused when it answers `401`, or `403` with `error: "network_not_allowed"`; any other answer (a `403` with another body such as `insufficient_scope` or `host_not_allowed`, a timeout, a transport failure) is not a refusal and SHALL discard nothing. The app SHALL discard a stored credential only when the exchange is refused at a route whose identity challenge proved the entry's pinned fingerprint, never because of a device-check answer alone (including `unknown`). A refused exchange before load SHALL be followed by the device check for that server (when a device key exists), which SHALL be sent only to the address whose identity challenge proved the pin in that same selection (for an `http` host the proven address literal, as stated in "Proof and use are bound to the same address"; an `https` host keeps its name) and to no other address of the entry. When the check answers `revoked`, the entry SHALL be marked "Access removed" with the credential and device key kept, so an operator's undo needs no re-pairing, and the window SHALL NOT load. When the check answers `paired` (the server knows this device yet did not accept the credential: a contradiction that a stale bearer, a wrong route or a proxy can cause), the entry SHALL keep the bearer and device key and the window SHALL NOT load; when the exchange was refused with `403 network_not_allowed` the entry SHALL be marked "network not allowed" (shown in words in the Servers menu like the other states, and not stored in the keyring), and when it was refused with `401` the open SHALL fail like a failed exchange (the user is told the credential could not be confirmed and that nothing was changed) and the entry's stored state SHALL NOT change; the next open SHALL run the exchange and the check again. When the check answers `unknown`, the entry SHALL be marked "needs pairing" without loading the window (a keyed device the server no longer knows is conclusively unpaired). When the check answers `expired` (the server knows this device but its bearer can no longer authenticate), the refused exchange is equally conclusive, because neither an operator's undo nor a re-check can revive an expired bearer: the entry SHALL be marked "needs pairing", the reason SHALL be shown as "Access expired", and the window SHALL NOT load. When the entry has no device key, the refusal is conclusive only when the exchange answered `401`: the entry SHALL then be marked "needs pairing"; when it answered `403 network_not_allowed` (a dead credential and a refused network look the same to a keyless device), the entry SHALL keep the bearer, SHALL be marked "network not allowed" (display only, as above), SHALL offer "Pair again" as a user choice, and the window SHALL NOT load. When the check is inconclusive (`unverified`, or no answer) the open SHALL fail in the same way, nothing SHALL be discarded and the entry's stored state SHALL NOT change (the stored "needs pairing" mark is what discards the bearer, so it SHALL NOT be set), and the next open SHALL run the exchange and the check again. When an open server window receives a `401` or `403` from that server's `/api/` routes, the main process SHALL NOT discard anything on that signal alone; it SHALL re-run the device-cookie exchange, at most once per 5 minutes per window, and SHALL mark the entry "needs pairing" (or "Access removed" when the device check answers `revoked`, or, when it answers `paired`, the kept-credential outcome above; "Access expired" is shown as the reason when it answers `expired`) only when that exchange is refused. A successful re-check SHALL change nothing (no reload). Marking an entry "needs pairing" after a refused exchange and a conclusive outcome (check answered `unknown` or `expired`, or no device key and the exchange answered `401`) SHALL discard the stored bearer, the device key and the partition's device cookie and SHALL offer the user, once, to pair again (running the knock flow) or to forget the server. Marking an entry "Access removed" SHALL keep the bearer and device key, SHALL offer the same two choices, and "Pair again" SHALL create a new device key before knocking. A later device check that answers `paired` SHALL return an "Access removed" entry to Paired; one that answers `unknown` or `expired` SHALL change nothing by itself, and the next refused exchange at a proven route SHALL then mark the entry "needs pairing" and discard the dead credential. A server that admits the requester's network without a credential does not reveal a revoked credential to an open window; detection then happens at the next open.

#### Scenario: Operator revoked the device
- **GIVEN** the operator of `home-imac` revoked this app's device
- **WHEN** the user opens `home-imac`
- **THEN** the cookie exchange SHALL be refused (`401`, or `403 network_not_allowed`), the device check SHALL answer `revoked`, the entry SHALL show "Access removed" with its credential kept, and the user SHALL be offered "Pair again" and "Forget"

#### Scenario: Revocation while the window is open
- **WHEN** an open `home-imac` window receives a `403` from `home-imac`'s `/api/` and the re-run exchange answers `403 network_not_allowed`
- **THEN** the entry SHALL be marked "Access removed" when the device check answers `revoked`, otherwise "needs pairing", and the re-pair offer SHALL be shown once

#### Scenario: Tier refusal does not unpair
- **GIVEN** this app's device has tier `observe` on `home-imac`
- **WHEN** the `home-imac` window receives `403 insufficient_scope` from an operate-tier route and the re-run exchange succeeds
- **THEN** the bearer and cookie SHALL be kept, the entry SHALL stay "Paired", and the window SHALL NOT reload

#### Scenario: Re-check is rate-limited
- **WHEN** the `home-imac` window receives ten `401` responses within one minute
- **THEN** at most one device-cookie exchange SHALL be run for them

#### Scenario: Undo of a revoke needs no re-pairing
- **GIVEN** the entry for `home-imac` shows "Access removed" with its credential kept
- **WHEN** the operator of `home-imac` undoes the revoke and the app next checks the server
- **THEN** the check SHALL answer `paired`, the entry SHALL return to Paired, and no pairing SHALL be needed

#### Scenario: Expired device needs pairing
- **GIVEN** `home-imac` is a browser-declared device whose bearer passed its expiry, and the entry holds that bearer and a device key
- **WHEN** the user opens `home-imac`, the cookie exchange at the proven address answers `401`, and the device check at that address answers `expired`
- **THEN** the window SHALL NOT load, the entry SHALL be marked "needs pairing" with the reason "Access expired", the bearer, device key and the partition's device cookie SHALL be discarded, and the user SHALL be offered "Pair again" and "Forget" once
- **AND** "Pair again" SHALL create a new device key before knocking

#### Scenario: Check goes to the address that proved the pin
- **GIVEN** an `http` host name for `home-imac` that resolves to two address literals, and only `192.168.16.203` proves the pinned fingerprint
- **WHEN** the device check runs after a refused exchange
- **THEN** it SHALL be sent to `http://192.168.16.203:8000` only, and no device proof SHALL be sent to the other literal

#### Scenario: Unknown answer alone discards nothing
- **GIVEN** the entry shows "Access removed" and the revoked device was deleted for good
- **WHEN** a device check answers `unknown` and no exchange has been refused since
- **THEN** the bearer and device key SHALL still be kept

#### Scenario: Server knows the device but refuses the network
- **GIVEN** the cookie exchange at a proven route answers `403 network_not_allowed` and the device check at that route answers `paired`
- **WHEN** the user opens `home-imac`
- **THEN** the window SHALL NOT load, the entry SHALL show "network not allowed", and the bearer, the device key and the partition's device cookie SHALL be kept
- **AND** the next open SHALL run the exchange and the check again

#### Scenario: Other refusals are not credential refusals
- **WHEN** the cookie exchange answers `403` with `error: "insufficient_scope"` or `"host_not_allowed"`, or does not answer
- **THEN** nothing SHALL be discarded and the entry SHALL be reported unreachable

#### Scenario: Keyless device refused by the network keeps its credential
- **GIVEN** the entry for `home-imac` has a bearer and no device key (paired before device keys)
- **WHEN** the cookie exchange at a proven route answers `403 network_not_allowed`
- **THEN** the bearer SHALL be kept, the entry SHALL show "network not allowed" with a "Pair again" choice, and the window SHALL NOT load
- **AND** WHEN the exchange instead answers `401`, the entry SHALL be marked "needs pairing" and the bearer discarded

#### Scenario: Purged device needs pairing
- **GIVEN** the entry shows "Access removed" and the revoked device was deleted for good
- **WHEN** the user opens the server, the cookie exchange is refused at the proven route (`401`, or `403 network_not_allowed`) and the device check answers `unknown`
- **THEN** the entry SHALL show "needs pairing" and the stored bearer and device key SHALL be discarded

#### Scenario: Inconclusive check keeps the credential
- **WHEN** the cookie exchange is refused and the device check answers `unverified` or does not answer
- **THEN** the open SHALL fail with a message that the credential could not be confirmed and nothing was changed, the entry SHALL NOT be marked "needs pairing", the bearer and device key SHALL be kept, and the next open SHALL run the exchange and check again

### Requirement: Servers menu
The app menu and the tray menu SHALL each carry a "Servers" submenu listing every keyring entry by sanitised label with its state in words when not "Paired" (for example "home-imac — needs pairing"), followed by "Connect to another dashboard…" which opens the remote-connect window. Choosing an entry SHALL open (or focus) its server window, or start pairing when it needs pairing. The submenu SHALL be rebuilt when the keyring changes.

#### Scenario: Paired server in the menu
- **GIVEN** a keyring entry `home-imac`
- **WHEN** the user opens the app menu's Servers submenu and chooses `home-imac`
- **THEN** the `home-imac` server window SHALL open or be focused

#### Scenario: Menu follows the keyring
- **WHEN** the user forgets `home-imac`
- **THEN** `home-imac` SHALL no longer appear in either Servers submenu

### Requirement: Forgetting a paired server
The user SHALL be able to forget a paired server. Forgetting SHALL close its window, remove its keyring entry, remove its remembered window state, and clear its partition's cookies and storage. The user SHALL be told the device stays listed on that dashboard until its operator revokes it.

#### Scenario: Forget removes local traces
- **WHEN** the user forgets `home-imac`
- **THEN** its window SHALL close, its keyring entry SHALL be removed, its partition storage SHALL be cleared, and the message SHALL say the operator of `home-imac` can revoke the device there

### Requirement: Server window requests are validated in the main process
Every request to discover, connect, open or forget a server SHALL be handled in the main process and SHALL be accepted only when it comes from the top-level frame of a trusted window: the app's bundled remote-connect window, the app's bundled connecting window, or the main window while its top-level frame shows the local dashboard origin (the origin of the dashboard server this app launched or adopted; never the remote-mode origin). Requests from subframes (including same-origin iframes of the local dashboard) and from any other window SHALL be refused, and change notifications about servers SHALL be sent only to trusted windows. The main window SHALL be given the open-server-window bridge only while its top-level document is on the local dashboard origin; a remote-origin document in the main window (remote mode) SHALL NOT see it. A request SHALL identify the target only by fingerprint, or by host and port (treated as `http`) that match a currently discovered server or a host of a keyring entry, or — from the remote-connect window only — by a manually entered URL of which only scheme, host and port are used and whose host is not a loopback address; a host and port that match nothing known SHALL be refused; the main process SHALL resolve and verify the identity itself and SHALL NOT accept a credential, partition name or URL path from the renderer. These channels form their own family, separate from the loading page's server-control channels.

#### Scenario: Untrusted frame cannot open windows
- **WHEN** a frame on a remote dashboard origin asks to open a server window
- **THEN** the request SHALL be refused and no window SHALL open

#### Scenario: Same-origin iframe is refused
- **WHEN** an iframe on the local dashboard origin inside the main window asks to forget a server
- **THEN** the request SHALL be refused and the keyring SHALL be unchanged

#### Scenario: Remote mode main window has no bridge
- **GIVEN** the app runs in remote mode and the main window shows a remote dashboard origin
- **WHEN** script there reads the open-server-window bridge
- **THEN** it SHALL be undefined

#### Scenario: Renderer cannot choose the partition
- **WHEN** a trusted window asks to open host `192.168.16.204` port `8000`
- **THEN** the main process SHALL derive the partition from the fingerprint proven at that address, not from any renderer-supplied value

#### Scenario: Unknown host from the main window is refused
- **WHEN** the main window asks to open host `10.9.9.9` port `22` that matches no discovered server, no keyring host and no saved address of a paired server
- **THEN** the request SHALL be refused and no network request SHALL be sent to `10.9.9.9`

#### Scenario: Manual https URL keeps its scheme
- **WHEN** the remote-connect window opens `https://dash.example.lan:8443/some/path`
- **THEN** the main process SHALL use origin `https://dash.example.lan:8443` and SHALL ignore the path

### Requirement: Pairing and window events are observable without secrets
The Electron log SHALL record one line per pairing outcome (approved, rejected, expired, refused with its code, identity mismatch, identity unverifiable, stopped), per identity mismatch at open or re-verification, per credential refusal, per keyring heal and per keyring set-aside. Each line SHALL carry the short fingerprint and, where relevant, the target host. No line SHALL contain a bearer, a confirmation code, a device cookie or the requester name.

#### Scenario: Identity mismatch is logged
- **WHEN** an open is refused for an identity mismatch
- **THEN** one log line SHALL name the expected and proven short fingerprints and the host, and SHALL contain no bearer

### Requirement: Local dashboard window can read the servers list
The main window, while its top-level document is on the local dashboard origin, SHALL be given a read-only bridge that returns the servers state the main process already holds for trusted windows: the paired entries (fingerprint, label, short fingerprint, state, open, remembered, last host) and the discovered servers. The bridge SHALL be absent in a remote-origin document, SHALL return no bearer, cookie, partition name or confirmation code, and the request SHALL be accepted only from the top-level frame of the trusted main window. The dashboard page SHALL use it to show which listed servers are paired on this device.

#### Scenario: Local dashboard page reads the list
- **GIVEN** the keyring holds `home-imac` and the main window shows the local dashboard origin
- **WHEN** the page asks for the servers list
- **THEN** the answer SHALL contain `home-imac` as paired and the discovered servers, and no credential

#### Scenario: Remote-origin document has no list bridge
- **GIVEN** the app runs in remote mode and the main window shows a remote dashboard origin
- **WHEN** script there reads the servers-list bridge
- **THEN** it SHALL be undefined

#### Scenario: Subframe is refused
- **WHEN** an iframe inside the main window asks for the servers list
- **THEN** the request SHALL be refused and no server data SHALL be returned

### Requirement: Pairing with a pasted pairing code happens inside the app
The main window, on the same local-origin gate as the servers-list bridge, SHALL be given a bridge method that starts "Pair with code" for a server identified by its fingerprint. It SHALL open the app's own Connecting window in a code mode that asks for the pairing text (the deep link or the `pi:pair:v1.…` string). The text SHALL be entered only in that app-owned window and SHALL NOT pass through the dashboard page. The main process SHALL decode the text, refuse a payload whose fingerprint is not the server's pinned fingerprint before any request, prove the identity at the first of the payload's `https` URLs that proves it, redeem the code there, wait for the operator's approval with the same compare-code display as a knock, and store the credential in the keyring under the same rules as a knock-paired credential. Routes named by the payload and delivered with the approval SHALL be recorded only as stated for a delivered route: validated, and only after the challenge at the route proves the pinned fingerprint. The pairing text, the pairing code and the credential SHALL NOT be logged or returned to any renderer.

#### Scenario: Code pairing stores the credential in the keyring
- **GIVEN** the keyring has no credential for `build-box` and the operator shows a pairing code on `build-box`
- **WHEN** the user opens "Pair with code…" for `build-box`, pastes the text into the Connecting window and the operator approves
- **THEN** the keyring SHALL hold an encrypted bearer for `build-box` under the same rules as a knock, and the server window MAY be opened

#### Scenario: Payload for another server is refused before any request
- **WHEN** the pasted payload's fingerprint differs from the server's pinned fingerprint
- **THEN** the main process SHALL refuse it and SHALL contact no address named in the payload

#### Scenario: Payload URL that proves another identity is not redeemed
- **WHEN** none of the payload's `https` URLs proves the pinned fingerprint
- **THEN** the code SHALL NOT be redeemed and the window SHALL report an identity mismatch or unreachable server

#### Scenario: Secrets stay out of renderers and logs
- **WHEN** a code pairing runs
- **THEN** no log line and no message to the dashboard page SHALL contain the pairing text, the pairing code or the credential

#### Scenario: Remote-origin document has no code-pairing bridge
- **GIVEN** the main window shows a remote dashboard origin
- **WHEN** script there reads the code-pairing bridge
- **THEN** it SHALL be undefined

### Requirement: Foreign identity proofs are classified
A non-expected proof SHALL be `self` when it equals this machine's own dashboard fingerprint (proven locally, never from an advert), `unverified` while that fingerprint is still unknown, else `foreign` (incl. invalid signature). A `self` or `unverified` address SHALL be skipped without a mismatch report. A `foreign` proof SHALL keep the strict mismatch handling. An mDNS advert SHALL NOT change a proof's class.

#### Scenario: Address reaches this machine itself
- **GIVEN** a keyring entry pinned to F and this machine's proven local fingerprint L
- **WHEN** a candidate address proves L
- **THEN** the address SHALL be skipped, no credential SHALL be sent to it, and no identity mismatch SHALL be reported for it

#### Scenario: Own fingerprint not yet known
- **GIVEN** this machine's local dashboard has not yet proven its fingerprint
- **WHEN** a candidate address proves a fingerprint other than the pin
- **THEN** no identity mismatch SHALL be reported for it and the next trigger SHALL retry

#### Scenario: Advertised impostor is still foreign
- **GIVEN** an mDNS advert carrying fingerprint P ≠ F for some host
- **WHEN** a candidate address for the server pinned to F proves P and no candidate proves F
- **THEN** the identity mismatch SHALL be reported and no credential SHALL be sent

### Requirement: Proof and use are bound to the same address
For an `http` host the main process SHALL resolve a hostname candidate to its address literals (at most 8 per name) and SHALL prove each literal separately. The bearer exchange, the loaded origin and both re-verification paths SHALL use the literal that proved the pin. An `https` host SHALL keep its name. Address takeover between proof and use on plain `http` is not covered.

#### Scenario: mDNS name resolving to several addresses
- **GIVEN** an advert host `pi-dashboard-x-8000.local` resolving to `192.168.64.1` (this machine) and `192.168.16.203` (proves F)
- **WHEN** the user opens the server pinned to F
- **THEN** the bearer exchange and the window SHALL use `http://192.168.16.203:8000/` only

#### Scenario: Re-verification uses the proven literal
- **GIVEN** a server window loaded from the literal `192.168.16.203`
- **WHEN** a scheduled re-verification runs
- **THEN** the identity challenge SHALL be sent to `192.168.16.203`, not to any hostname

### Requirement: A failed re-verification re-selects the host
Both re-verification paths (60 s/focus/resume, and credential refusal) SHALL use one transition. A transport failure SHALL keep the page, show "not reachable" and rerun host selection. A non-pin proof SHALL blank the window and remove every device cookie in the partition (all cookies of the partition), awaited, first. A proving other host SHALL replace the window. Else a `foreign` proof SHALL be reported once; otherwise retry at the next trigger.

#### Scenario: Window moves to the proving address
- **GIVEN** the `home-imac` window is loaded from address A
- **WHEN** a scheduled re-verification at A proves this machine's own fingerprint and address B proves the pin
- **THEN** every device cookie in the partition SHALL be removed before B is loaded, the window SHALL be replaced by one loading B's origin authenticated, and no mismatch SHALL be reported

#### Scenario: Only this machine or nothing answers
- **WHEN** every candidate is unreachable or proves this machine's own fingerprint
- **THEN** the window SHALL be blank with "not reachable" in its title, no mismatch SHALL be reported, and the next trigger SHALL retry host selection

#### Scenario: Credential re-check uses the same transition
- **WHEN** an API 401 triggers the credential re-check and the identity proof at the window's origin is not the pin
- **THEN** the same transition SHALL run and no bearer SHALL be sent to that origin

#### Scenario: Moved server found after a transport failure
- **GIVEN** the `home-imac` window is loaded from address A
- **WHEN** a scheduled re-verification at A cannot connect and address B proves the pin
- **THEN** the window SHALL be replaced by one loading B's origin authenticated

#### Scenario: Cookies of former addresses are removed too
- **GIVEN** the partition holds device cookies for former addresses A and C
- **WHEN** a re-verification at A proves a fingerprint other than the pin
- **THEN** the device cookies for both A and C SHALL be removed before any origin is loaded

#### Scenario: Cookie removal failure loads nothing
- **WHEN** removing the partition's device cookies fails during the transition
- **THEN** no origin SHALL be loaded in that window and the failure SHALL be logged

### Requirement: Candidate addresses are ordered by locality without vetoes
Discovered literals SHALL be ordered with addresses inside a local interface's prefix (from its own netmask) first and this machine's own addresses last; none SHALL be dropped for being local. Candidates SHALL be ordered: the entry's last known hosts, then the addresses the local dashboard's saved server list holds for the same fingerprint, then discovered addresses. They SHALL be challenged in ordered batches until one proves the pin or the selection deadline passes. A pinned server's adverts SHALL be considered whatever their locality flag, except adverts carrying this machine's own fingerprint.

#### Scenario: Working address listed last is still probed
- **GIVEN** an advert for F listing four off-link addresses followed by its on-link address
- **WHEN** host selection runs and the first batch proves nothing
- **THEN** the on-link address SHALL be probed before the deadline and the server SHALL open there

#### Scenario: Locality flag never hides the pinned server
- **GIVEN** an advert carrying the pinned fingerprint F is flagged local because of an overlapping address
- **WHEN** host selection runs for F
- **THEN** that advert's addresses SHALL be candidates

#### Scenario: Own address is probed last
- **GIVEN** this machine has interface address `192.168.64.1` and an advert for F lists `192.168.64.1` first
- **WHEN** candidates are built
- **THEN** `192.168.64.1` SHALL be ordered after every other discovered address of that advert

#### Scenario: Saved addresses of another server are not probed
- **GIVEN** the dashboard's saved server list holds `192.168.16.208` for fingerprint G only
- **WHEN** host selection runs for F
- **THEN** no challenge SHALL be sent to `192.168.16.208`

#### Scenario: Nothing answers
- **WHEN** no candidate answers and none proves another identity
- **THEN** the user SHALL be told the server could not be reached, without a claim that its identity differs

### Requirement: Skipped and moved candidates are observable
Each candidate skipped as `self`, each `foreign` proof and each host move SHALL be logged with the host, the short form of the proven fingerprint and the reason. Log lines SHALL NOT contain a bearer, a cookie value or a pairing code.

#### Scenario: Self-loop is logged with its reason
- **WHEN** a candidate is skipped because it proved this machine's own fingerprint
- **THEN** one log line SHALL name the host and reason `self` and SHALL contain no credential

### Requirement: A failed main-frame load SHALL be retried with bounded backoff
A server window MUST retry its main-frame load when `did-fail-load` fires for the main frame with any error other than `ERR_ABORTED` (-3). Retries SHALL occur after 1.5s, 3s, 6s, 12s and 30s, then stop. A completed load SHALL reset the backoff, and a closed or replaced window SHALL cancel any pending retry.

#### Scenario: Server restarting while the window loads
- **WHEN** the main-frame load fails with a connection error
- **THEN** the window SHALL retry the load after the next backoff delay
- **AND** SHALL stop retrying after the fifth failed retry

#### Scenario: Navigation superseded
- **WHEN** `did-fail-load` reports `ERR_ABORTED` or a subframe failure
- **THEN** no retry SHALL be scheduled
