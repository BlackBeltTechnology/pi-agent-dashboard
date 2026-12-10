# path-anchor-grants Specification

## Purpose
TBD - created by archiving change add-access-grants-and-review. Update Purpose after archive.

## Requirements

### Requirement: Persisted path-anchor grant store

The system SHALL persist granted filesystem directories at `~/.pi/dashboard/access-grants.json`. Each entry SHALL record the granted directory subject, its scope, the time it was granted, the origin that requested it and, optionally, an access `mode` of `"write"` (absent = read). A missing or malformed store SHALL be treated as empty.

This store is deliberately richer than `worktree-init-trust.json`, which is a flat map of key to `true` carrying no subject, time, or origin — those three fields are required here because the Access tab must display them. Scope SHALL follow the existing `"session" | "project"` convention, where a session-scoped grant lives only in memory and does not survive a restart.

#### Scenario: First grant creates the store

- **GIVEN** no grant store file exists
- **WHEN** a user grants a directory
- **THEN** the store SHALL be created containing that subject

#### Scenario: Malformed store degrades to empty

- **WHEN** the store file is unreadable or not valid JSON
- **THEN** it SHALL be treated as holding no grants
- **AND** containment SHALL fall back to derived anchors only

#### Scenario: Project-scoped grants survive restart

- **GIVEN** a subject was granted at project scope
- **WHEN** the server restarts
- **THEN** the grant SHALL still be in effect

#### Scenario: Session-scoped grants do not survive restart

- **GIVEN** a subject was granted at session scope
- **WHEN** the server restarts
- **THEN** the grant SHALL no longer be in effect

#### Scenario: A pre-change store loads as read-only grants

- **GIVEN** a store written before write mode existed (no `mode` on any entry, `version: 1`)
- **WHEN** it is loaded
- **THEN** every grant SHALL be a read grant and the file SHALL NOT be rewritten

#### Scenario: An unknown mode value loads as read

- **GIVEN** a store entry whose `mode` is anything other than `"write"`
- **WHEN** it is loaded
- **THEN** it SHALL be treated as a read grant

### Requirement: Grant subject is a directory, stored as a real path

A grant subject SHALL be a directory, not an individual file path. When a denial concerns a file, the subject offered for grant SHALL be that file's containing directory.

The subject SHALL be resolved through `realpath` at the moment the grant is recorded, and the resolved value SHALL be what is persisted and what any review surface displays. The stored subject SHALL NOT be re-resolved at check time: it is already a real path, and re-resolving it would let a symlink later swapped in over the subject — or over any ancestor of it — silently move the grant, which is the exact failure this requirement exists to prevent. Persisting the lexical path instead would let the admitted set follow a symlink's later retargeting: a grant of a symlinked directory would silently admit whatever that symlink is repointed at, without the user ever approving the new target. Storing the real path binds the grant to the directory the user actually saw when granting.

#### Scenario: File denial offers its directory

- **WHEN** a read of `/a/b/c.txt` is refused by containment
- **THEN** the grant subject SHALL be `/a/b`

#### Scenario: A symlinked subject is stored as its target

- **GIVEN** `/wt/current` is a symlink to `/wt/v1`
- **WHEN** `/wt/current` is granted
- **THEN** the persisted subject SHALL be `/wt/v1`

#### Scenario: Retargeting a symlinked subject does not move the grant

- **GIVEN** `/wt/current` was granted while pointing at `/wt/v1`
- **WHEN** `/wt/current` is later repointed at `/wt/v2`
- **THEN** reads under `/wt/v2` SHALL be refused, because the grant is bound to `/wt/v1`

#### Scenario: Granted directory covers later reads within it

- **GIVEN** `/a/b` has been granted
- **WHEN** `/a/b/d.txt` is later read
- **THEN** it SHALL be allowed without any further user action

### Requirement: A grant admits its own subtree and nothing more

A persisted grant SHALL be evaluated by a dedicated subtree check — the resolved path is the granted directory or lies under it — applied only after the existing containment layers have already refused.

A grant SHALL NOT be supplied to `isAllowed` as an additional anchor. That function performs a bound-checkout-root widening pass over every anchor it receives (`thisCheckout` and `mainCheckout`, per `git-checkout-root-resolution`), so supplying a granted subdirectory as an anchor would silently admit the entire checkout containing it. The grant check SHALL perform no checkout-root resolution and no widening of any kind.

The grant check SHALL resolve symlinks on the **requested path** before comparing, and SHALL compare against the stored subject verbatim. A lexical-only comparison of the requested path would allow a symlink inside a granted directory to reach a target outside it.

A path refused by the credential-and-state refusal of `trust-and-credential-boundaries` (the dashboard state directory and the pi-agent credential files) SHALL NOT be admitted by a grant: that refusal runs before the grant layer, a grant covering a refused file's directory (or any ancestor) never admits it, and bytes served through a grant are re-checked against the opened handle.

The check SHALL be evaluated **after** every pre-existing admission at the site, including the image-only artifact-root admission at `file-routes.ts:746` (`isImageUnderArtifactRoot`, labelled "Layer ③" in source). This capability refers to its own check as the **grant layer** rather than a layer number, so it does not collide with that existing numbering.

The check SHALL read the grant set from memory, never with a synchronous file read on the containment path, and SHALL short-circuit when the grant set is empty without performing any filesystem syscall. The containment module is asynchronous by deliberate design; a synchronous read would stall unrelated requests. The empty-store short-circuit matters because `grep-routes.ts:60` evaluates containment once per grep match, so any per-check cost is multiplied by the match count.

#### Scenario: Empty store preserves current behaviour

- **GIVEN** the grant store holds no entries
- **WHEN** any path is checked for containment
- **THEN** the outcome SHALL be identical to containment without the grant check

#### Scenario: Granted directory admits its subtree

- **GIVEN** `/a/b` is granted
- **WHEN** a path under `/a/b` is checked
- **THEN** it SHALL be allowed

#### Scenario: A granted subdirectory does NOT admit its repository

- **GIVEN** `/repo/sub` is granted and `/repo` is a git repository whose checkout root is `/repo`
- **WHEN** `/repo/other/secret.txt` is checked, outside every derived anchor
- **THEN** it SHALL be refused — the grant SHALL NOT widen to the checkout root

#### Scenario: A granted directory does not admit its parent

- **GIVEN** `/a/b` is granted
- **WHEN** `/a/sibling` is checked
- **THEN** it SHALL be refused

#### Scenario: Retargeting the granted directory does not move the grant

- **GIVEN** `/a/b` was granted and its stored subject is `/a/b`
- **WHEN** `/a/b` is replaced by a symlink to `/etc` and a read of `/a/b/passwd` is checked
- **THEN** it SHALL be refused — the check SHALL NOT re-resolve the stored subject

#### Scenario: An empty grant set costs nothing

- **GIVEN** no grant is in effect
- **WHEN** a containment check misses every pre-existing layer
- **THEN** the grant layer SHALL perform no filesystem syscall before refusing

#### Scenario: A symlink escaping a granted directory is refused

- **GIVEN** `/a/b` is granted and contains a symlink whose real target is `/elsewhere/secret`
- **WHEN** a read resolves through that symlink
- **THEN** it SHALL be refused — the grant check SHALL compare real paths, not lexical ones

#### Scenario: A symlink within a granted directory is allowed

- **GIVEN** `/a/b` is granted and contains a symlink whose real target is also under `/a/b`
- **WHEN** a read resolves through that symlink
- **THEN** it SHALL be allowed

#### Scenario: The existing containment predicate is unchanged

- **WHEN** the grant feature is present but the store is empty
- **THEN** every pre-existing file-read-containment behaviour SHALL be unchanged, including the bound-checkout-root widening of derived anchors

#### Scenario: A grant never admits a credential or state file
- **GIVEN** an operator grant covers `~/.pi/agent` (or `$HOME`)
- **WHEN** `~/.pi/agent/auth.json` or `~/.pi/dashboard/local/token` is checked
- **THEN** it SHALL be refused, because the credential-and-state refusal runs before the grant layer

#### Scenario: A grant read of a swapped-in credential file is refused after open
- **GIVEN** a grant admits a directory
- **WHEN** a path inside it is replaced by a link to `~/.pi/agent/auth.json` after the check and read through a grant-admitted site
- **THEN** the read SHALL be refused because the opened handle matches the credential file

### Requirement: The grant store is bounded at 200 entries

The grant store SHALL hold at most 200 entries **per scope**. When recording a grant would exceed that bound, the oldest entry by grant time **within the same scope** SHALL be evicted first. The bound exists because every containment miss scans the store linearly with a `realpath` per entry, so an unbounded store is an unbounded cold-path cost.

Eviction SHALL NOT cross scopes: an in-memory session grant SHALL NOT cause a persisted project grant to be removed from disk. A grant written from an approved provisioning line SHALL NOT evict: when the bound would be exceeded, that write SHALL be refused instead and no existing grant SHALL be removed. A provisioned grant SHALL NOT be chosen for eviction: another write at the bound SHALL evict the oldest non-provisioned grant, or be refused when every grant is provisioned. Every eviction SHALL be logged.

Eviction SHALL narrow what is admitted, never widen it: an evicted subject SHALL be refused on its next read exactly as an ungranted subject is, and MAY be granted again from the resulting denial.

#### Scenario: Recording past the bound evicts the oldest grant

- **GIVEN** the store holds 200 grants
- **WHEN** a further grant is recorded
- **THEN** the store SHALL still hold 200 entries
- **AND** the entry with the oldest grant time SHALL no longer be present

#### Scenario: A session grant never evicts a project grant

- **GIVEN** 200 project-scoped grants are persisted
- **WHEN** session-scoped grants are recorded past the session bound
- **THEN** every persisted project grant SHALL remain in the store

#### Scenario: An evicted subject is refused again

- **GIVEN** a grant for `/a/b` was evicted by the bound
- **WHEN** a path under `/a/b` is read and no other layer admits it
- **THEN** it SHALL be refused with HTTP 403

#### Scenario: A provisioning write at the bound is refused, not evicting

- **GIVEN** the store holds 200 grants
- **WHEN** a grant from an approved provisioning line is recorded
- **THEN** it SHALL be refused
- **AND** all 200 existing grants SHALL remain

#### Scenario: A provisioned grant is never evicted

- **GIVEN** the store holds 200 grants and the oldest was provisioned
- **WHEN** a grant from a denial verdict is recorded
- **THEN** the oldest non-provisioned grant SHALL be evicted and the provisioned grant SHALL remain

#### Scenario: A store full of provisioned grants refuses a denial-path grant

- **GIVEN** the store holds 200 provisioned grants
- **WHEN** a grant from a denial verdict is recorded
- **THEN** it SHALL be refused and all 200 grants SHALL remain

### Requirement: A failed grant write does not record a grant

When persisting a grant fails, the system SHALL NOT treat the subject as granted. The denial SHALL be raised again on the next matching request, following the existing trust-on-first-use precedent. The failure SHALL be logged server-side **and** reported in the grant endpoint's own response, so the surface that requested the grant can state that it did not take effect — a server-side log alone is invisible to an operator working over a tunnel. The read request that triggered the denial SHALL NOT be failed differently because of the write error, and the admitted set SHALL NOT widen.

The store write SHALL be atomic (write to a temporary file, then rename). A partially written store would be read back as malformed and, per the degrade-to-empty rule above, would silently discard every persisted grant.

#### Scenario: Write failure leaves the subject ungranted

- **GIVEN** the grant store cannot be written (for example `EACCES`)
- **WHEN** an operator grants `/a/b`
- **THEN** a subsequent read under `/a/b` SHALL be refused
- **AND** the failure SHALL be recorded in the server log
- **AND** the grant response SHALL report that the grant was not persisted
- **AND** no unhandled rejection or HTTP 500 SHALL result

#### Scenario: An interrupted write does not corrupt the store

- **GIVEN** a store holding persisted grants
- **WHEN** the process is interrupted during a grant write
- **THEN** the store SHALL read back as either its previous contents or the fully written new contents, never as a truncated file

### Requirement: The grant check verifies the opened handle

A read admitted by the grant layer at a **byte-serving site** (`GET /api/file` read, `raw`, `render`, and the office/EML gates) SHALL be verified against the **opened file handle**, not against a path resolved a second time after the check.

This requirement SHALL NOT apply to sites that never open a file: the tree listing (which admits a directory and enumerates it), the existence probe, the file-mention resolver, and the grep filter. Those sites keep path-based grant checking and carry the same window layer 2 carries today. Applying the rule to them would break directory admission outright. This closes the window in which a symlink is swapped between the containment check and the open.

Verification SHALL be by file identity, not by recovering a path from the handle — no portable API maps a descriptor back to a path. The sequence SHALL be:

1. `lstat` the verified real path and refuse anything that is not a regular file **before** opening it. Opening a FIFO blocks, which would hold the request open — forbidden by this change's non-goals.
2. Open the file.
3. `fstat` the descriptor and compare device and inode against the pre-open `lstat`; on mismatch, close the handle and refuse.
4. Serve from the verified descriptor, never by re-opening the path.

This requirement applies to the grant layer only. The pre-existing derived-anchor layers carry the same window today; closing it there is out of scope for this change, which SHALL NOT widen that window. On platforms where device/inode identity is weaker, the check SHALL degrade to the pre-existing window and SHALL NOT be worse than current behaviour.

#### Scenario: A path swapped between check and open is refused

- **GIVEN** `/a/b` is granted
- **WHEN** a read under `/a/b` passes the grant check and the path is replaced with a symlink to `/etc` before the open completes
- **THEN** the read SHALL be refused rather than returning the substituted target's contents

#### Scenario: A non-regular file is refused before it is opened

- **GIVEN** `/a/b` is granted and contains a FIFO
- **WHEN** a read of that FIFO is admitted by the grant layer
- **THEN** it SHALL be refused without opening it, and the request SHALL NOT block

#### Scenario: An unswapped read is unaffected

- **GIVEN** `/a/b` is granted and nothing changes during the request
- **WHEN** a path under `/a/b` is read
- **THEN** it SHALL be allowed, and the handle verification SHALL NOT alter the response

### Requirement: A grant names the subject a recorded denial named, or one of its offered ancestors

A grant request SHALL reference a recorded denial by its identifier, and the granted subject SHALL be either the subject that denial named or one of the **offered ancestors** of that subject as defined by the requirement below. An arbitrary directory SHALL NOT be grantable by supplying it directly to the grant endpoint. An expired or unrecognised denial identifier SHALL be refused.

This binding applies to grant requests made through the dashboard's HTTP grant surfaces and dialog verdicts. A grant created from an agent path-gate verdict is instead bound as defined by the requirement "An agent path-gate verdict may create a grant bound to the gated path and its confirmation", because the gated call is observed by the session itself and produces no recorded HTTP denial. A grant created from an approved provisioning line is instead bound as defined by the requirement "A path grant may originate from an approved provisioning line", because it is created ahead of any denial. The forbidden-subject rules below apply to all three.

The following SHALL be refused as grant subjects regardless of the denial that named them: the filesystem root, the user's home directory, `~/.ssh`, `~/.pi`, the platform system directories (`/etc`, `/usr`, `/var`, `/Library` and their platform equivalents), and the credential directories of the requirement "Credential and browser-profile directories are sensitive grant subjects". Comparison SHALL be against **real paths**, because a system directory may be reached through a symlink (`/etc` resolves to `/private/etc` on macOS) and a home directory may itself be a symlink. The platform system directories SHALL be those of the running platform only: a system-directory literal of another platform SHALL NOT be resolved into a local path, and on Windows they SHALL be taken from the environment where set, so a system drive other than `C:` is covered. No entry outside this list and that requirement's list SHALL be compared against.

The grant endpoint SHALL require authentication and SHALL NOT be invocable cross-origin.

This constrains callers that cannot observe the denial body. It SHALL NOT be claimed to establish operator presence: a local process can read the denial, learn the subject and the identifier, and satisfy the binding itself, because a genuinely local request bypasses authentication in the auth hook itself. Distinguishing the operator from a local process is out of scope for this capability.

#### Scenario: A subject with no matching denial is refused

- **WHEN** a grant is requested for a directory that is neither the subject of a recorded denial nor one of its offered ancestors
- **THEN** the request SHALL be refused and no grant SHALL be recorded

#### Scenario: A directory that is not an ancestor of the denied subject is refused

- **GIVEN** a denial naming `/a/b/c`
- **WHEN** a grant is requested for `/a/b/d`, a sibling rather than an ancestor
- **THEN** the request SHALL be refused and no grant SHALL be recorded

#### Scenario: An expired denial identifier is refused

- **GIVEN** a denial whose registry entry has expired or been evicted
- **WHEN** a grant is requested referencing it
- **THEN** the request SHALL be refused and no grant SHALL be recorded

#### Scenario: A forbidden subject reached through a symlink is refused

- **GIVEN** a denial naming a path that resolves to a system directory (for example `/etc` via `/private/etc`)
- **WHEN** a grant is requested for it
- **THEN** it SHALL be refused — the comparison SHALL be against real paths

#### Scenario: A forbidden subject is refused even when denied

- **GIVEN** a denial named the user's home directory as its containing directory
- **WHEN** a grant is requested for it
- **THEN** the request SHALL be refused and no grant SHALL be recorded

#### Scenario: Cross-origin grant creation is refused

- **WHEN** a grant request arrives from a disallowed origin, or without authentication
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: No Windows literals on POSIX

- **GIVEN** a POSIX host
- **WHEN** the forbidden entries are built
- **THEN** they SHALL contain no entry derived from a Windows system-directory literal

#### Scenario: No POSIX literals on Windows

- **GIVEN** a Windows host
- **WHEN** the forbidden entries are built
- **THEN** they SHALL contain no entry derived from a POSIX system-directory literal

#### Scenario: A non-C system drive is covered

- **GIVEN** a Windows host whose system directory is on a drive other than `C:`
- **WHEN** the forbidden entries are built
- **THEN** they SHALL include that system directory

#### Scenario: The server's working directory is not refused by a foreign entry

- **GIVEN** a POSIX host whose server working directory lies below the home directory and contains no listed forbidden subject
- **WHEN** a grant is considered for that working directory or an ancestor of it below the home directory
- **THEN** it SHALL NOT be refused by the forbidden-subject rule

#### Scenario: An ancestor containing a listed subject is still refused

- **GIVEN** a POSIX host
- **WHEN** a grant is considered for the directory that contains the home directory
- **THEN** it SHALL be refused by the forbidden-subject rule

#### Scenario: An agent path-gate grant needs no recorded denial identifier

- **GIVEN** an agent path-gate grant request that satisfies its own session and confirmation binding
- **WHEN** no recorded denial names its subject
- **THEN** the request SHALL NOT be refused for lacking a denial identifier

#### Scenario: A provisioned grant needs no recorded denial identifier

- **GIVEN** a provisioning line approved on a capability-holding connection
- **WHEN** no recorded denial names its subject
- **THEN** the grant SHALL NOT be refused for lacking a denial identifier

#### Scenario: A provisioned forbidden subject is still refused

- **GIVEN** a provisioning line whose real path is a platform system directory
- **WHEN** it is approved
- **THEN** no grant SHALL be recorded

### Requirement: Multiply-linked content is a stated limitation, not a silent one

Resolving a real path does not resolve a hard link: a second link to a file has
its own path and that path is where resolution stops. A containment rule
expressed over paths therefore cannot, by itself, prevent content that also lives
under a forbidden directory from being reachable through a link inside an
admitted subtree.

This SHALL be recorded as a limitation of the path model rather than left to be
discovered. The system SHALL NOT claim that path containment alone proves the
content was never reachable from a forbidden location.

The limitation is bounded by what creating such a link requires: permission to
traverse the forbidden directory, which for the directories on the list means
acting as the owning user. An actor that can already act as that user does not
need this system to read those files. The case this does **not** cover — a
constrained or sandboxed process running as the same user — is the same residual
recorded against capability issuance, and SHALL be assessed with it rather than
separately.

#### Scenario: The limitation is documented, not implied

- **WHEN** the containment model is described to operators or implementers
- **THEN** it SHALL state that a hard link to content under a forbidden directory is not detected by path containment

### Requirement: A denial offers a bounded ladder of ancestor subjects

Without this, an operator working across a directory tree is denied — and asked —
once per sibling directory. That volume is itself a hazard: repeated prompting
habituates the persistent answer, which is the outcome the grant model exists to
make deliberate.

For each recorded denial, the system SHALL compute an **offered-ancestor set**
and carry it in the denial body alongside the named subject, so a remedy surface
can offer a wider grant without inventing one.

The set SHALL be derived as follows:

1. Start from the **real path** of the named subject. Candidates are that
   subject and its proper ancestors. Candidates SHALL NOT be derived from the
   lexical path: a lexical ancestor of a symlinked path names a directory the
   operator never saw.
2. Truncate the ladder at the nearest enclosing **boundary**: the git checkout
   root containing the subject when there is one — **inclusive**, that root may
   be offered — otherwise the user's home directory or the filesystem mount
   point, **exclusive**, neither may be offered.
3. Remove every candidate refused by the forbidden-subject rule above.

The forbidden-subject rule SHALL apply to an ancestor exactly as to a named
subject: no ladder SHALL ever offer the filesystem root, the home directory,
`~/.ssh`, `~/.pi`, or a platform system directory, regardless of how the ladder
was computed.

**The boundary SHALL be defined in every case, not only the common one.** An
ambiguous boundary makes the offered set non-deterministic, and the offered set
is the only thing standing between a verdict and an arbitrary directory:

- **Nested checkouts and submodules** — the boundary SHALL be the **nearest**
  enclosing checkout root, not the outermost. A submodule is a narrower blast
  radius than its superproject, and the ladder's purpose is the narrowest
  sufficient widening.
- **Linked worktrees** — a checkout root SHALL be recognised whether its marker
  is a directory or a file.
- **Symlinked checkouts** — the checkout root SHALL be detected on the **real**
  path, the same path the candidates are derived from. Detecting it on the
  lexical path can yield a root that is not an ancestor of any candidate.
- **Mount points, bind mounts, and firmlinks** — where a platform presents a
  user's data on a different device from the filesystem root, the device boundary
  SHALL NOT be used to justify offering a directory the home-directory rule would
  refuse. Where the two disagree, the **more restrictive** boundary SHALL win.
- **No home directory** — where no home directory is resolvable, the absence
  SHALL NOT remove the boundary. The ladder SHALL truncate at the mount point,
  and the forbidden-subject rule SHALL still apply to every rung.
- **The subject is itself the boundary** — where the subject **is** the checkout
  root, the ladder SHALL contain exactly that subject. Where the subject is an
  exclusive boundary, the ladder SHALL be empty.

**The forbidden-subject rule SHALL be a real-path subtree relation in both
directions.** A candidate SHALL be refused when, comparing real paths, it **is**
a forbidden directory, lies **inside** one, or **contains** one. An equality test
is insufficient in both directions: a candidate inside a forbidden directory
admits that directory's contents, and a candidate containing one admits the
forbidden directory itself. This SHALL hold for named subjects and ladder rungs
alike.

**Path comparison SHALL be performed on a form the filesystem itself would treat
as identical**, not on the byte string the caller supplied. Resolving a real path
preserves the spelling it was given, so a byte comparison is not a containment
decision:

- On a **case-insensitive** filesystem, comparison SHALL be case-insensitive.
  `~/.SSH` and `~/.ssh` name one directory there, and a byte comparison admits
  one while refusing the other.
- Where the filesystem normalises **Unicode**, comparison SHALL apply the same
  normalisation before comparing.
- Comparison SHALL be **component-wise**, never string-prefix. A string prefix
  test treats `/repo-secrets` as inside `/repo`.
- Case- and normalisation-sensitivity SHALL be determined from the filesystem
  being compared on, not assumed from the host platform — a case-sensitive volume
  can be mounted on a case-insensitive system and the reverse.

**Where a path alone is ambiguous, the decision SHALL be made on identity.** A
resolved path is a name for content, not the content itself; two names may denote
one file. Where the implementation can compare the identity of the object it
actually opened against the identity of the subtree it admitted, it SHALL do so
rather than re-deriving a decision from the path string a second time.

#### Scenario: Case-insensitive spelling does not evade the rule

- **GIVEN** a case-insensitive filesystem
- **WHEN** a candidate names a forbidden directory in a different case
- **THEN** it SHALL be refused

#### Scenario: A sibling sharing a name prefix is not treated as contained

- **GIVEN** a granted subtree
- **WHEN** a path shares its leading characters but not its path components
- **THEN** it SHALL NOT be treated as inside that subtree

#### Scenario: A subject that cannot be resolved is refused

- **WHEN** the real path of a candidate cannot be resolved
- **THEN** it SHALL be refused rather than compared on its unresolved form

#### Scenario: A descendant of a forbidden directory is refused

- **GIVEN** a denial whose containing directory lies inside a forbidden directory
- **WHEN** the forbidden-subject rule is applied
- **THEN** it SHALL be refused, and SHALL NOT be offered as a subject or a rung

#### Scenario: An ancestor containing a forbidden directory is not offered

- **GIVEN** a candidate rung that contains a forbidden directory beneath it
- **WHEN** the ladder is computed
- **THEN** that rung SHALL NOT be offered

#### Scenario: The nearest checkout root bounds a nested checkout

- **GIVEN** a subject inside a checkout that is itself inside another checkout
- **WHEN** the ladder is computed
- **THEN** it SHALL truncate at the nearer root

#### Scenario: A symlinked checkout is bounded on its real path

- **GIVEN** a subject reached through a symlinked checkout directory
- **WHEN** the ladder is computed
- **THEN** the checkout root SHALL be detected on the real path

#### Scenario: A missing home directory does not remove the boundary

- **GIVEN** an environment with no resolvable home directory
- **WHEN** the ladder is computed for a subject outside any checkout
- **THEN** it SHALL still be bounded, and every rung SHALL still pass the forbidden-subject rule

#### Scenario: A subject that is the checkout root offers only itself

- **GIVEN** a denial naming a directory that is itself a checkout root
- **WHEN** the ladder is computed
- **THEN** it SHALL contain exactly that subject

A grant for an offered ancestor SHALL be recorded exactly like any other grant —
same subtree semantics, same `realpath` storage, same scope, same revocation —
and SHALL record that the granted subject was widened from the denied one.

#### Scenario: A ladder stops below the home directory

- **GIVEN** a denial naming `/Users/u/Documents/contracts/2026-q1` outside any git checkout
- **WHEN** the offered-ancestor set is computed
- **THEN** it SHALL contain `/Users/u/Documents/contracts` and `/Users/u/Documents`
- **AND** it SHALL NOT contain `/Users/u` or `/`

#### Scenario: A ladder stops at the checkout root

- **GIVEN** a denial naming `/Users/u/Project/repo/packages/x` inside a checkout rooted at `/Users/u/Project/repo`
- **WHEN** the offered-ancestor set is computed
- **THEN** its highest entry SHALL be `/Users/u/Project/repo`
- **AND** it SHALL NOT contain `/Users/u/Project`

#### Scenario: Ancestors are derived from the real path

- **GIVEN** a denial whose named subject `/link/sub` resolves to `/real/target/sub`
- **WHEN** the offered-ancestor set is computed
- **THEN** its entries SHALL be ancestors of `/real/target/sub`
- **AND** `/link` SHALL NOT be offered

#### Scenario: A forbidden directory is never offered as an ancestor

- **GIVEN** a denial whose ladder would otherwise reach `/etc` or the home directory
- **WHEN** the offered-ancestor set is computed
- **THEN** those entries SHALL be absent
- **AND** a grant request naming one SHALL be refused even if the caller supplies it

#### Scenario: An ancestor grant admits the whole ancestor subtree

- **GIVEN** a denial naming `/a/b/c` and an operator granting the offered ancestor `/a/b`
- **WHEN** a path under `/a/b` is later read
- **THEN** it SHALL be admitted
- **AND** the Access surface SHALL show the granted subject as `/a/b`, recorded as widened from `/a/b/c`

#### Scenario: A denial with no eligible ancestors offers none

- **GIVEN** a denial whose named subject's parent is the home directory
- **WHEN** the offered-ancestor set is computed
- **THEN** it SHALL be empty
- **AND** only the named subject SHALL be grantable

### Requirement: Filesystem denials are recorded in a bounded path-denial registry

The system SHALL record every containment denial that names a grantable subject in a registry keyed by that subject. Each entry SHALL carry an opaque identifier, the subject, the refusing site, the originating session, and a timestamp. The denial response SHALL carry the identifier and the subject so a remedy surface can reference them.

This registry is distinct from the IP-keyed network denial ledger, which carries no path. Entries SHALL expire after a bounded interval and the registry SHALL be capped with oldest-first eviction. The registry SHALL be written only by the denial path; no inbound request SHALL be able to create an entry.

#### Scenario: A containment denial is recorded with its subject

- **WHEN** a read is refused by containment at a site that emits a response body
- **THEN** a registry entry SHALL exist carrying the grantable subject and an identifier
- **AND** the denial body SHALL carry that identifier and subject alongside its unchanged `error` string

#### Scenario: Entries expire and are capped

- **GIVEN** the registry is at its cap
- **WHEN** a further denial is recorded
- **THEN** the oldest entry SHALL be evicted and the registry SHALL stay at its cap

#### Scenario: No inbound path creates a registry entry

- **WHEN** the full route inventory is scanned
- **THEN** no endpoint SHALL exist that creates a denial-registry entry

### Requirement: Session-scoped grants are process-scoped and fully described

`"session"` scope SHALL mean the lifetime of the server process, not the lifetime of the pi session whose denial produced the grant. Every grant SHALL be process-global: it admits paths for every session and every connected client until revoked or until the process restarts.

A session-scoped grant SHALL carry the same four fields as a persisted one — subject, scope, grant time, and origin — and SHALL be listable and revocable exactly like a persisted grant. It SHALL differ only in never being written to disk. The origin field SHALL record which session's denial produced the grant, since the grant itself is not scoped to it.

#### Scenario: A session grant is visible to another session

- **GIVEN** a session-scoped grant created from one session's denial
- **WHEN** a different session requests a path under that subject
- **THEN** it SHALL be admitted

#### Scenario: A session grant is fully described in the review surface

- **WHEN** a session-scoped grant is listed
- **THEN** it SHALL show subject, scope, grant time, and origin, and SHALL offer revoke

### Requirement: Grants are revocable and revocation takes effect immediately

The system SHALL support removing a grant, optionally by mode. After revocation, paths that were allowed only by that grant SHALL be refused again without requiring a restart. Revoking a subject without a mode SHALL remove every entry for it; revoking with `mode: "write"` SHALL remove only the write entry and leave a read entry for the same subject.

#### Scenario: Revoked anchor stops admitting

- **GIVEN** `/a/b` was granted and a read under it succeeds
- **WHEN** the grant is revoked
- **THEN** a subsequent read under `/a/b` SHALL be refused

#### Scenario: Revoking only the write mode keeps the read grant

- **GIVEN** `/a/b` has both a read grant and a write grant
- **WHEN** the write grant is revoked with `mode: "write"`
- **THEN** a write under `/a/b` SHALL prompt again and a read under `/a/b` SHALL still succeed

### Requirement: A path grant may originate from a verdict

A path-anchor grant SHALL be creatable from an operator verdict on a denial, in
addition to the Access surface. A grant created this way SHALL be
indistinguishable in effect from one created in the Access surface — same
subtree semantics, same canonical subject, same revocation — and SHALL record
that its origin was a verdict.

#### Scenario: A verdict-created grant admits only its subtree

- **WHEN** a grant is created from an allow-always verdict
- **THEN** it SHALL admit exactly the subtree the Access-surface equivalent would admit

#### Scenario: The grant's origin is recorded

- **WHEN** a grant is created from a verdict
- **THEN** the Access surface SHALL show that it originated from a prompt

#### Scenario: A verdict-created grant is revocable

- **WHEN** a verdict-created grant is revoked
- **THEN** it SHALL stop admitting its subtree, exactly as any other grant does

#### Scenario: No grant is created without an explicit answer

- **WHEN** a prompt expires, is dismissed, or is denied
- **THEN** no path grant SHALL be created

### Requirement: A filesystem denial body names what a grant would store and, to a trusted caller, its prompt outcome

A filesystem denial body SHALL name its subject in exactly the canonical form a
grant for it would be stored in, except when the subject is an existing
non-directory, where the body SHALL name that resource's canonical path and a
grant would store its directory. To a caller that is authenticated or genuinely
local, the body SHALL also carry a prompt outcome from a closed set
(`cannot-ask`, `off`, `not-enforced`, `ineligible`, `busy`, `throttled`,
`recently-answered`, `allowed-elsewhere`, `declined`, `unanswered`,
`ungrantable`, `grant-failed`, `allowed-but-refused`, `allowed-but-missing`, `unavailable`), carried
identically at sites that suspend requests and at sites that cannot, stating why
the request was not admitted through a dialog. An ungrantable subject SHALL be
reported as `ungrantable` at any site where the access-grant coordinator is
installed; otherwise a site that cannot suspend a request SHALL report
`cannot-ask`. The predicate deciding disclosure SHALL be the
one that governs the access block of the health endpoint, and it SHALL be
evaluated at every site that returns a denial body carrying remedy fields,
including sites that cannot suspend a request. An allowing answer whose re-evaluation still refuses the read SHALL be reported as
`allowed-but-missing` when the requested path does not exist and lies within the
subject the operator allowed (compared in canonical form), and as
`allowed-but-refused` otherwise. A reason outside the known mapping SHALL be reported as
`unavailable`. Existing body fields SHALL keep their names.

#### Scenario: A symlinked directory is named by its canonical path

- **GIVEN** a denied path under a directory that resolves through a symlink (for example `/tmp` to `/private/tmp`)
- **WHEN** the denial body is returned
- **THEN** its subject SHALL be the resolved directory

#### Scenario: The body and the dialog name the same subject

- **GIVEN** an eligible filesystem denial that raises a dialog
- **WHEN** the denial body and the dialog request are compared
- **THEN** they SHALL name the same subject

#### Scenario: A canonical body still binds a grant

- **GIVEN** a denial body naming a canonical subject
- **WHEN** a grant is requested for that subject with the denial's identifier
- **THEN** the grant SHALL be accepted

#### Scenario: The outcome is withheld from an untrusted caller

- **GIVEN** a caller admitted to the file route that is neither authenticated nor genuinely local
- **WHEN** a filesystem read is denied
- **THEN** the body SHALL NOT carry a prompt outcome

#### Scenario: Prompting disabled is reported to a local caller

- **GIVEN** prompting is disabled and a genuinely local caller
- **WHEN** a filesystem read is denied at a site that can suspend requests
- **THEN** the body's prompt outcome SHALL be `off`

#### Scenario: Report mode is reported distinctly

- **GIVEN** prompting is enabled, the host gate is in report mode, and a genuinely local caller
- **WHEN** a filesystem read is denied at a site that can suspend requests
- **THEN** the body's prompt outcome SHALL be `not-enforced`

#### Scenario: A recently answered subject is reported

- **GIVEN** a subject whose dialog was answered moments ago and a genuinely local caller
- **WHEN** an eligible read of that subject is denied again
- **THEN** the body's prompt outcome SHALL be `recently-answered`

#### Scenario: A site that cannot suspend reports it

- **GIVEN** a genuinely local caller and a grantable subject
- **WHEN** a read is denied at a site that cannot suspend a request
- **THEN** the body's prompt outcome SHALL be `cannot-ask`

#### Scenario: Ungrantable wins over a site that cannot suspend

- **GIVEN** a genuinely local caller and an ungrantable subject
- **WHEN** a read is denied at a site that cannot suspend a request
- **THEN** the body's prompt outcome SHALL be `ungrantable`

#### Scenario: A request joining an existing entry reports its own eligibility

- **GIVEN** a genuinely local caller, prompting enabled, the host gate enforcing, and a pending entry for a directory
- **WHEN** a declared-ineligible read of another file in that directory is denied
- **THEN** the body's prompt outcome SHALL be `ineligible`

#### Scenario: Every denial body site applies the disclosure predicate

- **GIVEN** a caller that is neither authenticated nor genuinely local
- **WHEN** a read is denied at any site that returns a denial body carrying remedy fields, including the session-file read
- **THEN** the body SHALL NOT carry a prompt outcome

#### Scenario: An allowed read of a missing file names its absence

- **GIVEN** a genuinely local caller, an eligible read of a file that does not exist, and an operator who allows its directory
- **WHEN** the re-evaluated read is still refused
- **THEN** the body's prompt outcome SHALL be `allowed-but-missing`

#### Scenario: An allowed read refused for another reason stays allowed-but-refused

- **GIVEN** an eligible read whose subject is swapped for a symlink to an unallowed directory before the answer
- **WHEN** the operator allows and the re-evaluated read is still refused
- **THEN** the body's prompt outcome SHALL be `allowed-but-refused`

### Requirement: An agent path-gate verdict may create a grant bound to the gated path and its confirmation

A path-anchor grant SHALL be creatable from an operator's confirmed always-allow answer to an agent path-gate prompt. Such a request SHALL be accepted only when all of the following hold: it arrives over the connection of the pi session whose call was gated; it names the confirmation prompt that session raised for that path; the dashboard observed that confirmation prompt being raised for the same session and path; that confirmation has not already been used for a grant, has not expired, and was not cancelled or withdrawn; and the subject the request names is the subject that confirmation named. A replay of the same confirmation SHALL NOT extend its lifetime. If the subject derived at grant time differs from the subject the confirmation named (the directory was created, renamed or retargeted in between), the request SHALL be refused. The dashboard cannot observe how a confirmation was answered (an answer given in the terminal UI never reaches it); that the operator confirmed is the session's assertion. The request SHALL carry the gated path rather than a chosen directory; the store SHALL derive the subject itself as that path's containing directory (or the path, when it is a directory), realpath'd at grant time. It SHALL NOT be possible to name an ancestor or any other directory through this request. The forbidden-subject rules SHALL apply unchanged. The grant SHALL be project-scoped, SHALL record the gated session as its origin, and SHALL be distinguishable in the Access surface as agent-prompted.

This binding guards against cross-session, misrouted, replayed and path-substituted requests. Like the denial-identifier binding, it SHALL NOT be claimed to establish operator presence against a local process running as the same user.

#### Scenario: Grant subject is derived from the gated path

- **WHEN** a session's confirmed always-allow for a gated read of `/w/other/docs/a.md` is recorded
- **THEN** the stored subject SHALL be the real path of `/w/other/docs`

#### Scenario: A request from another session is refused

- **WHEN** an agent path-gate grant request names a session other than the one bound to the connection it arrives on, or arrives on no session connection
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: A request without an observed confirmation is refused

- **WHEN** an agent path-gate grant request names a confirmation the dashboard never saw raised for that session and path
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: A cancelled confirmation cannot be redeemed

- **GIVEN** a confirmation withdrawn because the gate timed out
- **WHEN** a grant request names it
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: A subject that changed after confirmation is refused

- **GIVEN** a confirmation that named `/w/other/docs`
- **WHEN** `/w/other/docs` is replaced by a symlink to `/w/secret` before the grant request is processed
- **THEN** the request SHALL be refused and no grant SHALL be recorded

#### Scenario: A confirmation is single use

- **GIVEN** a confirmation already used to record a grant
- **WHEN** a second grant request names the same confirmation
- **THEN** it SHALL be refused and no further grant SHALL be recorded

#### Scenario: A path differing from the confirmed path is refused

- **GIVEN** a confirmation raised for `/w/other/docs/a.md`
- **WHEN** a grant request names that confirmation with the path `/w/secret/a.md`
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: Forbidden subject is refused

- **WHEN** an agent path-gate grant request carries a path whose containing directory is the user's home directory
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: Access surface labels the origin

- **WHEN** an agent path-gate grant is listed in Settings ▸ Access
- **THEN** it SHALL be shown as originating from an agent prompt, with the session that requested it

#### Scenario: Revocation applies to the agent gate

- **GIVEN** an agent path-gate grant `/w/other/docs`
- **WHEN** it is revoked
- **THEN** it SHALL stop admitting `/w/other/docs` for both dashboard file routes and the agent path gate

### Requirement: A path grant may originate from an approved provisioning line

A persisted path grant SHALL be creatable from a provisioning line the operator approved on a capability-holding connection. Its subject SHALL be the line's real path re-resolved at approval time. It SHALL be persisted (`scope: "project"`, machine-wide by folder), record the project root as origin, and be shown as provisioned; in effect and revocation it SHALL equal any other grant.

#### Scenario: A provisioned grant admits its subtree

- **WHEN** a provisioning line for `/w/lib` is approved
- **THEN** the grant SHALL admit `/w/lib` and everything below it, and nothing outside it

#### Scenario: A provisioned grant is revocable

- **WHEN** a provisioned grant is revoked on the Access page
- **THEN** it SHALL stop admitting its subtree on the next request

#### Scenario: An unapproved line creates no grant

- **WHEN** a provisioning line is rejected, its request expires, or its dialog is dismissed
- **THEN** no grant SHALL be created for it

### Requirement: A grant has an access mode and only a write grant admits writes

A grant SHALL be a read grant unless it carries `mode: "write"`. A write grant SHALL admit reads and allowlisted text-document writes under its subtree; a read grant, provisioning and agent-prompt grants, and bound-checkout-root widening SHALL NOT admit a write outside the session cwd. The mode of a new grant SHALL be taken from the server-held denial that produced it, never from a client field.

#### Scenario: Write grant also admits reads

- **GIVEN** a write grant for `/a/b`
- **WHEN** a read under `/a/b` is checked
- **THEN** it SHALL be allowed

#### Scenario: Read grant never admits a write

- **GIVEN** a read grant for `/a/b`
- **WHEN** an out-of-cwd text-document write under `/a/b` is checked
- **THEN** it SHALL not be admitted by that grant

#### Scenario: Client-supplied mode is ignored

- **GIVEN** a grant request carrying `mode: "write"` bound to a read denial
- **WHEN** the grant is recorded
- **THEN** it SHALL be a read grant

#### Scenario: A pre-change build reads a write grant as read

- **GIVEN** a store with a write grant opened by a build that predates write mode
- **WHEN** that build loads it
- **THEN** it SHALL treat the entry as a read grant and preserve its `mode` field when it rewrites the store

### Requirement: Credential and browser-profile directories are sensitive grant subjects

`~/.aws`, `~/.config/gh`, `~/.gnupg`, `~/.kube`, `~/.docker`, the file `~/.netrc` and the user-data roots of Chrome, Chromium, Edge, Brave and Firefox on the running platform (list: design D7) SHALL be sensitive like `~/.ssh`: refused as grant, ladder-rung and YOLO subjects when equal to, inside or containing one, and marked sensitive at the agent path gate. One shared constant SHALL serve all consumers.

#### Scenario: A grant for a cloud credential directory is refused
- **WHEN** a grant is requested for `~/.aws` or any directory inside it
- **THEN** the request SHALL be refused and no grant SHALL be recorded

#### Scenario: A directory containing a credential directory is refused
- **WHEN** a grant or YOLO root is requested for `~/.config`
- **THEN** it SHALL be refused and nothing SHALL be recorded

#### Scenario: A rung containing a credential directory is not offered
- **GIVEN** a denial naming `~/.config/app/x`
- **WHEN** the ancestor ladder is computed
- **THEN** no rung SHALL equal, lie inside or contain `~/.config/gh`, and `~/.config/app` SHALL stay offerable

#### Scenario: A browser profile is sensitive
- **WHEN** the agent path gate asks about a file under the Chrome user-data directory of the platform
- **THEN** the prompt SHALL mark the location sensitive and offer only `Allow once` and `Deny`

#### Scenario: The netrc file is sensitive
- **WHEN** the agent path gate asks about `~/.netrc`
- **THEN** the prompt SHALL mark the location sensitive and offer no always-allow

#### Scenario: Netrc siblings are not covered
- **WHEN** the agent path gate asks about `~/.netrc.bak` or, on Windows, `_netrc`
- **THEN** the prompt SHALL NOT mark the location sensitive

### Requirement: A grant store write never discards an entry it does not admit

A persisted grant that is now forbidden SHALL stop admitting, and any write to the grant store file SHALL preserve every entry the load did not admit verbatim, so reverting the build restores them. An unreadable store (invalid JSON, no `grants` array, `version` other than 1) SHALL be moved aside to `<file>.corrupt-<UTC timestamp>` before a record writes a fresh store; a file over 1 MiB SHALL NOT be loaded or rewritten.

#### Scenario: A persisted grant that now matches is neither admitted nor lost
- **GIVEN** the grant store file holds a grant for `~/.aws` written by an older build and one for `/w/other`
- **WHEN** the store is loaded, a new grant is recorded and a grant is revoked
- **THEN** `~/.aws` SHALL NOT admit any path, and the file SHALL still contain the `~/.aws` entry byte-for-byte after each write

#### Scenario: Unrecognised entries survive a write
- **GIVEN** the grant store file holds an entry this build does not accept
- **WHEN** any grant is recorded or revoked
- **THEN** that entry SHALL be preserved in the file verbatim

#### Scenario: An unreadable store is moved aside, not overwritten
- **GIVEN** the grant store file is invalid JSON or has `version: 2`
- **WHEN** a grant is recorded
- **THEN** the old file SHALL exist byte-for-byte as `<file>.corrupt-<timestamp>` and the store SHALL hold the new grant only

#### Scenario: A revoke never rewrites an unreadable store
- **GIVEN** the grant store file is invalid JSON
- **WHEN** a grant is revoked
- **THEN** nothing SHALL be written and the file SHALL be unchanged

#### Scenario: An oversized store is not rewritten
- **GIVEN** the grant store file is larger than 1 MiB
- **WHEN** a grant is recorded
- **THEN** the write SHALL fail, the file SHALL be unchanged and one line SHALL be logged
