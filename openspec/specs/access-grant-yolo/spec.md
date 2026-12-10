# access-grant-yolo Specification

## Purpose
A time-boxed mode that answers filesystem and working-directory access prompts
automatically, for an operator who is deliberately trading containment for flow
during a focused session. It exists so that the alternative — clicking
`Allow always` repeatedly until the prompt loses meaning — is not the only way to
stop being interrupted.

## Requirements

### Requirement: YOLO applies to the filesystem and working-directory planes and the agent path gate only

While YOLO is active, a denial on the filesystem plane or the
working-directory plane that would have raised a prompt SHALL instead be
answered automatically with an allow-once verdict. While YOLO is active, an
out-of-root agent tool call that the agent path gate would have prompted for
SHALL likewise be answered automatically with an allow-once verdict, subject to
the carve-outs defined by the agent path confinement capability.

YOLO SHALL answer **the prompt**, and only the prompt. It SHALL therefore be
available only where a held prompt is available: YOLO SHALL be active only while
the Host-admission gate is in enforcing mode and the denial is prompt-eligible
and suspendable. For the agent path gate, "prompt-eligible" means the gate
would have raised a prompt in the session's own interactive channel; a call the
gate would block without asking SHALL NOT be auto-answered.

There SHALL be no degraded-plane YOLO. While Host admission is in reporting
mode, YOLO SHALL be unavailable: its controls SHALL render inert carrying the
same reason the Access surface states, an environment-activated session SHALL
NOT start, and no automatic verdict SHALL be produced on any plane or by the
agent path gate.

An automatic verdict SHALL NOT outlive the request that raised it. A verdict
that applied to a later attempt would be an unbound allow keyed on plane and
subject, which is precisely what the allow-once requirement forbids.

YOLO SHALL NOT resurrect a request the ladder already denied, and SHALL NOT be a
rung that produces an allow where the ladder produced none.

The server SHALL remain the sole authority for whether YOLO answers: session
liveness, expiry, scope, the forbidden rule and recording SHALL be evaluated by
the dashboard server at the moment of the request. A component that cannot
obtain the server's answer SHALL behave as if YOLO were inactive.

Every other plane SHALL be completely unaffected. A network, CORS, auth, or
pairing denial SHALL behave exactly as it does with YOLO inactive, because the
requester on those planes is untrusted by definition and auto-answering for it
would not skip a prompt — it would remove the guard.

This SHALL be structural rather than a matter of configuration: a plane SHALL
declare whether it is YOLO-eligible, and a plane whose settlement mode is
deferred SHALL NOT be capable of declaring itself eligible. The agent path gate
is eligible by this requirement, not by configuration.

The planes YOLO cannot reach are also the planes with no place to scope to: a
network source, an origin, and a paired device have no directory, so their
guards remain global and unscoped in exactly the way they are today. Directory
scope is meaningful only on the surfaces whose subject **is** a path: the two
path planes and the agent path gate.

#### Scenario: A filesystem denial is auto-allowed while suspension is available

- **GIVEN** YOLO is active and the denial would have suspended the request
- **WHEN** a containment miss occurs that would have raised a prompt
- **THEN** it SHALL be allowed without displaying a dialog
- **AND** the original request SHALL proceed

#### Scenario: An agent path-gate prompt is auto-allowed

- **GIVEN** YOLO is active and unscoped
- **WHEN** an agent `write` targets a non-sensitive path outside the session's roots
- **THEN** the call SHALL proceed without a prompt
- **AND** no grant SHALL be persisted

#### Scenario: YOLO is unavailable when Host admission is not enforced

- **GIVEN** Host admission is in its reporting mode
- **WHEN** the operator opens any YOLO control, or an environment-activated session is attempted at startup
- **THEN** no YOLO session SHALL become active
- **AND** the control SHALL state the reason rather than being hidden

#### Scenario: A degraded denial is never auto-answered

- **GIVEN** Host admission is in its reporting mode and YOLO was activated earlier under enforcing mode
- **WHEN** a containment miss occurs, or the agent path gate would prompt
- **THEN** no automatic verdict SHALL be produced
- **AND** the denied request SHALL remain denied, or the prompt SHALL be raised

#### Scenario: YOLO does not resurrect a denied request

- **GIVEN** YOLO is active and the degrade ladder denied a request outright
- **WHEN** the automatic verdict is applied
- **THEN** that request SHALL NOT be resumed or re-run on its behalf

#### Scenario: Server unreachable means no YOLO

- **GIVEN** YOLO is active on the server
- **WHEN** the agent path gate cannot obtain the server's answer within its budget
- **THEN** the gate SHALL behave as if YOLO were inactive and prompt as usual

#### Scenario: A network denial is unaffected

- **GIVEN** YOLO is active
- **WHEN** a network, CORS, auth, or pairing denial occurs
- **THEN** it SHALL be denied exactly as it would be with YOLO inactive

#### Scenario: A deferred plane cannot opt in

- **WHEN** a plane whose settlement mode is deferred declares itself YOLO-eligible
- **THEN** that combination SHALL be rejected rather than honoured

### Requirement: YOLO answers only requests that could have been prompted

An automatic allow SHALL be issued only for a denial that would have raised a
prompt, and SHALL require **exactly the proof that prompt would have required** —
no more and no less. A denial that could not have raised a dialog SHALL NOT be
auto-allowed.

Since the YOLO-eligible planes declare the held settlement mode, this means the
request itself SHALL carry a valid prompt capability, and Host admission SHALL
be enforcing. Nothing lowers the proof required to answer for a request.

For the agent path gate, the proof its prompt would have required is the
session's own authenticated bridge connection with an interactive prompt channel
attached: the question SHALL arrive on the bridge connection of the session it
names, and the gate SHALL NOT ask when no interactive UI is attached. This proof
is held only by a running pi session's bridge; it is not obtainable by a page, a
drive-by request, or a command-line client, which continue to gain nothing from
YOLO. Host admission SHALL be enforcing for this surface too.

This keeps YOLO from becoming a remote hole: a drive-by request, a request from
an unknown page, and a request carrying no prompt capability are each denied
while YOLO is active exactly as they are while it is inactive. The cost is
stated rather than hidden: a local non-browser client — `curl`, a script, the
CLI — holds no prompt capability and therefore gains nothing from YOLO.

#### Scenario: A drive-by request is still denied under YOLO

- **GIVEN** YOLO is active
- **WHEN** a request with no valid prompt capability is denied by containment
- **THEN** it SHALL remain denied

#### Scenario: A local non-browser client is still denied under YOLO

- **GIVEN** YOLO is active
- **WHEN** a local command-line client's request is denied by containment
- **THEN** it SHALL remain denied

#### Scenario: An agent path-gate question off its session's bridge connection is refused

- **GIVEN** YOLO is active and unscoped
- **WHEN** a YOLO question for session S arrives on a connection that is not S's bridge connection
- **THEN** no automatic verdict SHALL be produced

### Requirement: YOLO does not bypass path resolution or the forbidden-subject rule

An automatic allow SHALL be applied at the point a prompt would have been
raised, and SHALL NOT skip any layer that runs before that point. Path
resolution, symlink resolution, and the forbidden-subject rule SHALL all still
apply.

The forbidden subjects — the filesystem root, the user's home directory,
`~/.ssh`, `~/.pi`, and the platform system directories — SHALL remain refused
while YOLO is active. YOLO SHALL NOT be capable of admitting them.

The forbidden-subject rule SHALL be a **real-path subtree relation**, not an
equality test on a directory name, applied exactly as the grant model applies
it. Comparing real paths, a candidate SHALL be refused when it **is** a
forbidden directory, when it **contains** one, or when it lies **inside** a
sensitive directory (`~/.ssh`, `~/.pi`). The filesystem root, the home directory
and the platform system directories are refused as themselves and as anything
containing them, but not for every descendant — every ordinary project lives
under the home directory, so a descendant rule there would make YOLO unable to
admit anything. The agent path gate additionally refuses descendants of the
platform system directories, as its own requirement defines. Comparison SHALL use
the same case-, normalisation- and component-aware rules the grant model
defines; YOLO SHALL NOT carry a second, weaker notion of containment.

#### Scenario: A forbidden subject is refused under YOLO

- **GIVEN** YOLO is active
- **WHEN** a denial names `~/.ssh` or a platform system directory
- **THEN** it SHALL be refused, and no automatic allow SHALL be issued

#### Scenario: A descendant of a forbidden directory is refused

- **GIVEN** YOLO is active
- **WHEN** a denial names a directory **inside** `~/.ssh` or `~/.pi`
- **THEN** it SHALL be refused

#### Scenario: An ancestor containing a forbidden directory is refused

- **WHEN** a candidate subject **contains** a forbidden directory beneath it
- **THEN** it SHALL be refused rather than offered or admitted

#### Scenario: Symlink resolution still runs

- **GIVEN** YOLO is active
- **WHEN** an auto-allowed request resumes
- **THEN** the same symlink resolution the containment check performs today SHALL still be performed

### Requirement: YOLO is time-boxed and creates no persisted grant

An automatic allow SHALL be an allow-once verdict: it SHALL permit the request
that triggered it and SHALL NOT create a persisted grant. When YOLO ends, the
admitted set SHALL be exactly what it was before YOLO began, with nothing left
to revoke.

A UI-activated session SHALL carry an explicit expiry chosen at activation and
SHALL end automatically when it elapses. Activity SHALL NOT extend it; a longer
window SHALL require a fresh, explicit activation.

#### Scenario: Nothing is persisted

- **GIVEN** YOLO auto-allowed several paths
- **WHEN** YOLO ends
- **THEN** no grant SHALL exist for any of them
- **AND** the next request for each SHALL be denied again

#### Scenario: Expiry is not extended by use

- **GIVEN** a YOLO session with a chosen expiry
- **WHEN** requests are auto-allowed throughout the window
- **THEN** the session SHALL still end at the originally chosen time

#### Scenario: Ending YOLO takes effect immediately

- **WHEN** an operator ends an active YOLO session
- **THEN** the next denial SHALL be prompted or refused as though YOLO had never been active

### Requirement: A YOLO session is bounded by a set of directory roots

A YOLO session SHALL hold either a set of one or more root directories, or the
distinct unscoped state.

An automatic allow SHALL be issued only when the real path of the denied subject
lies within **at least one** root in the set. A denial outside every root SHALL
be prompted, or refused, exactly as though YOLO were inactive.

The default SHALL be the requesting session's working directory, **subject to the
same forbidden-subject rule as any other root**. Where that directory is refused
by the rule — a session started from the home directory, for example — the
default SHALL fall back to the narrowest offered root that is not refused, and
where no such root exists YOLO SHALL NOT be activatable from that surface. The
default SHALL NOT be exempt from a filter every other root must pass.

An activation that expresses no preference SHALL produce a session scoped to that
default — not an unscoped one. The unscoped state SHALL be reachable only by explicitly
choosing it, SHALL NOT be pre-selected, and SHALL be presented as distinct from
any root.

Accumulating roots SHALL NOT widen a session to unscoped. A session holding many
roots SHALL remain the union of exactly those roots, however many there are.
There SHALL be no threshold, count, or breadth at which a scoped session becomes
unscoped.

The selectable roots SHALL be the same bounded ancestor ladder a denial offers —
derived from a real path, truncated at the nearest boundary, with the
forbidden-subject filter applied to every rung. The ladder SHALL be computed by
the existing ladder rule and consumed, never recomputed with different bounds. A
root SHALL NOT be enterable as free text. When the choice follows a denial, the
ladder SHALL be that denial's; otherwise it SHALL be computed from the session's
working directory by the same rule.

A session SHALL display its roots, or that it is unscoped, wherever it displays
that it is active.

#### Scenario: A denial inside any root is auto-allowed

- **GIVEN** an active YOLO session holding several roots
- **WHEN** a YOLO-eligible denial names a path within any one of them
- **THEN** it SHALL be auto-allowed

#### Scenario: A denial outside every root is not

- **GIVEN** an active YOLO session holding several roots
- **WHEN** a YOLO-eligible denial names a path outside all of them
- **THEN** it SHALL be prompted or refused exactly as though YOLO were inactive

#### Scenario: Containment is judged on the real path

- **GIVEN** an active scoped YOLO session
- **WHEN** a denied path lies inside a root only before symlink resolution
- **THEN** it SHALL NOT be auto-allowed

#### Scenario: The default is the working directory

- **WHEN** YOLO is activated without an explicit scope choice
- **THEN** the session SHALL be scoped to the requesting session's working directory
- **AND** it SHALL NOT be unscoped

#### Scenario: A forbidden working directory is not silently accepted as the default

- **GIVEN** a session whose working directory is the home directory
- **WHEN** YOLO activation is offered
- **THEN** the home directory SHALL NOT be offered or selected as the default root

### Requirement: YOLO never reverses an explicit refusal

A subject the operator has explicitly denied SHALL NOT be auto-allowed by a later
YOLO session while that refusal is still remembered, even when the subject falls
inside a root in scope. This applies equally to a denial given on a
YOLO-eligible plane and to a `Deny` given at the agent path gate; a refusal is
remembered for the surface it was given on. At the agent path gate, declining
the always-allow confirmation is not a refusal, since the operator was choosing
to allow.

A remembered refusal SHALL be **durable**: it SHALL survive a server restart,
and it SHALL be listed and clearable on the Access surface like any other
recorded decision. It is the one piece of persisted state this capability owns;
it grants nothing on its own, so leaving it in place across a rollback is
fail-safe.

Clearing a refusal SHALL be an explicit operator action on that surface. A
refusal SHALL NOT expire on its own, because an expiry the operator did not
choose would silently restore the auto-allow their refusal existed to prevent.

Such a denial SHALL continue to be refused without prompting, and SHALL be
recorded as refused-by-prior-refusal rather than silently auto-allowed.

An automatic verdict is a substitute for asking. It SHALL NOT be a substitute for
an answer the operator already gave.

#### Scenario: A remembered deny survives a later YOLO session

- **GIVEN** the operator explicitly denied a subject
- **AND** a YOLO session is later activated scoped to a root containing it
- **WHEN** that subject is denied again
- **THEN** it SHALL NOT be auto-allowed

#### Scenario: A remembered agent path-gate deny survives a later YOLO session

- **GIVEN** the operator answered `Deny` at the agent path gate for a subject
- **AND** a YOLO session is later activated scoped to a root containing it
- **WHEN** the agent calls a tool on that subject again
- **THEN** it SHALL NOT be auto-allowed

#### Scenario: The refusal is visible

- **WHEN** an auto-allow is withheld because of a prior refusal
- **THEN** it SHALL be recorded and distinguishable from an ordinary auto-allow

#### Scenario: The refusal survives a restart

- **GIVEN** the operator explicitly denied a subject
- **WHEN** the server restarts and a YOLO session is activated scoped to a root containing it
- **THEN** that subject SHALL still be refused rather than auto-allowed

#### Scenario: The refusal is clearable

- **WHEN** the operator clears a remembered refusal on the Access surface
- **THEN** the subject SHALL be prompted for again on its next denial

#### Scenario: Roots are offered, not invented

- **WHEN** the scope control is displayed
- **THEN** the selectable roots SHALL be exactly the offered ancestor ladder
- **AND** no free-text directory entry SHALL be available

#### Scenario: Unscoped is never the default

- **WHEN** the scope control is displayed
- **THEN** the unscoped choice SHALL be available but SHALL NOT be pre-selected

#### Scenario: Many roots never become unscoped

- **GIVEN** an active YOLO session to which many roots have been added
- **WHEN** a denial names a path outside all of them
- **THEN** it SHALL still be prompted or refused

### Requirement: A root may be added to a live session without extending it

An operator SHALL be able to add a root to an already-active YOLO session, so
that encountering a second working area does not require tearing the session down
and re-activating it.

Adding a root SHALL NOT extend the session's expiry. The session SHALL still end
at the time fixed by its original activation.

An added root SHALL be drawn from the same offered ladder and SHALL be subject to
the same forbidden-subject rule as a root chosen at activation. Adding a root
SHALL NOT be a path to the unscoped state.

Each added root SHALL be recorded with the time it was added, and SHALL appear in
the session's displayed roots.

#### Scenario: Adding a root does not extend the timer

- **GIVEN** an active YOLO session with a remaining duration
- **WHEN** a root is added
- **THEN** the session SHALL still end at the originally fixed time

#### Scenario: An added root takes effect immediately

- **GIVEN** an active YOLO session
- **WHEN** a root is added
- **THEN** a subsequent denial within that root SHALL be auto-allowed

#### Scenario: Adding cannot reach the unscoped state

- **GIVEN** an active scoped YOLO session
- **WHEN** roots are added
- **THEN** the session SHALL remain scoped
- **AND** becoming unscoped SHALL require a fresh, explicit activation

### Requirement: YOLO is activated explicitly, by environment or by the operator

YOLO SHALL be inactive unless explicitly activated. Two activation paths SHALL
exist:

1. An environment variable, for deployments where an operator's browser connects
   but no one should be interrupted — a kiosk or an all-in-one container image —
   active for the life of the process and **without** an expiry, because such a
   deployment has no operator to re-activate it.

   The variable's name and the syntax for supplying one root, several roots, and
   the explicit unscoped value SHALL be specified, including how a value is
   separated on platforms where a path may itself contain the separator. An
   unparseable value SHALL leave YOLO inactive rather than partially applied.
   Resolved: the variable is `PI_DASHBOARD_GRANT_YOLO`. One root is a plain
   absolute path; several roots are a JSON array of absolute paths
   (`["/a","/b"]`), because a path may itself contain any single separator; the
   literal `unscoped` is the explicit opt-out. Every root SHALL be absolute.
   Any other value, including `1`, `true`, a relative path, an empty array, or
   malformed JSON, SHALL be treated as unparseable.

   This SHALL NOT be read as granting access to headless automation. Automation
   holds no prompt capability, so it raises no prompt and therefore has no prompt
   for YOLO to answer. The environment variable removes interruption; it does not
   widen what a non-browser client may reach. It SHALL accept a root
   directory to scope the session, and SHALL treat an explicit unscoped value as
   the deliberate opt-out of scoping.
2. An operator control in the dashboard, which SHALL require choosing a duration
   from **15 minutes, 30 minutes, or 1 hour**. No unbounded or
   "until I stop it" option SHALL be offered to an operator: a session an
   operator can forget indefinitely is the failure mode the fixed timer exists
   to prevent. (Environment activation remains the deliberate exception and
   lasts the process lifetime, because a container has no operator to re-arm
   it.) The control SHALL require choosing a duration,
   SHALL default its scope to the session's working directory, and SHALL
   auto-expire.

The environment variable SHALL accept more than one root.

A root supplied by environment SHALL be subjected to the same forbidden-subject
rule as any other subject. If any supplied root is refused, or does not resolve,
YOLO SHALL remain **inactive** — it SHALL NOT silently fall back to unscoped, and
SHALL NOT silently activate with the surviving subset.

YOLO SHALL be independent of the prompt-suppression switch: suppressing prompts
means no dialog is raised, while YOLO means the answer is automatic. When both
are in effect, denials on YOLO-eligible planes SHALL be auto-allowed and no
dialog SHALL be raised.

#### Scenario: Default state

- **WHEN** neither activation path has been used
- **THEN** YOLO SHALL be inactive and every guard SHALL behave as today

#### Scenario: Environment activation has no expiry

- **GIVEN** the environment variable is set
- **WHEN** the process runs for an extended period
- **THEN** YOLO SHALL remain active until the process ends

#### Scenario: Environment activation does not help headless automation

- **GIVEN** the environment variable is set and no browser is connected
- **WHEN** a non-browser client's request is denied by containment
- **THEN** it SHALL remain denied

#### Scenario: Operator activation requires a duration

- **WHEN** an operator activates YOLO from the dashboard
- **THEN** a duration SHALL be required
- **AND** the scope SHALL default to the session's working directory
- **AND** the session SHALL end when the duration elapses

#### Scenario: An unusable environment root fails closed

- **GIVEN** the environment variable names several roots and one is forbidden or does not resolve
- **WHEN** the server starts
- **THEN** YOLO SHALL be inactive
- **AND** it SHALL NOT fall back to an unscoped session
- **AND** it SHALL NOT activate with the roots that did resolve

### Requirement: YOLO is activatable from each surface where it is wanted

YOLO SHALL be activatable from three surfaces, each pre-supplying what it already
knows, so that reaching for it never requires navigating away from the situation
that prompted it:

1. **Security & access › Folder access › Stop asking** — the full control: a
   "For how long" select (15 min, 30 min, 1 hour), a "Where" folder picker
   button of the offered roots, and the explicit unscoped choice labelled
   "Every folder", which SHALL NOT be pre-selected and SHALL show a warning when
   chosen.
2. **The grant dialog itself** — the "Stop asking for a while" card. Its scope
   SHALL come from the ladder that denial already carries: the project root when
   it is a rung, else the narrowest rung. Choosing the card SHALL NOT answer the
   denial in hand: Allow answers it allow-once and starts YOLO; Don't allow
   denies it and starts nothing.
3. **Folder settings › Folder access** — an action scoped to that folder, with
   the folder pre-selected as the root.

Every surface SHALL write to the same single YOLO session state. Activating from
one surface SHALL be visible from the others. There SHALL NOT be per-directory
YOLO state stored separately from the global session.

Where a surface offers activation while a session is already active, it SHALL
offer adding its root to that session rather than starting a second one, and
SHALL state that doing so does not extend the timer.

#### Scenario: Activating from a prompt uses that denial's ladder

- **GIVEN** a grant dialog for a filesystem denial
- **WHEN** the operator activates YOLO from it
- **THEN** the root SHALL be drawn from that denial's ancestor ladder (the project root when it is a rung, else the narrowest rung)
- **AND** the denial in hand SHALL still require an explicit verdict

#### Scenario: Activating from a directory page pre-selects that directory

- **WHEN** the operator activates YOLO from Folder settings › Folder access
- **THEN** that folder SHALL be the pre-selected root

#### Scenario: All surfaces share one session

- **GIVEN** YOLO was activated from Folder settings › Folder access
- **WHEN** Security & access › Folder access is opened
- **THEN** it SHALL show that same active session, not a separate one

#### Scenario: A second surface adds rather than restarts

- **GIVEN** an active YOLO session
- **WHEN** the operator activates YOLO from another folder or from a prompt
- **THEN** that root SHALL be added to the existing session
- **AND** the end time SHALL stay unchanged

#### Scenario: Global is never pre-selected

- **WHEN** Security & access › Folder access › Stop asking is shown
- **THEN** "Where" SHALL NOT start on "Every folder", and choosing "Every folder" SHALL show "Every folder pi can reach stops asking until the time ends."

### Requirement: An active YOLO session is unmissable and fully recorded

While YOLO is active, the dashboard SHALL signal it, without requiring
navigation to a settings surface, on:

- the sidebar header's app-level control row, which SHALL be visibly tinted for
  as long as YOLO is active, on every route where that row is visible. The tint
  SHALL NOT add a visible control to the row, SHALL NOT change the row's height
  (with or without keyboard focus inside the row), and SHALL NOT name the
  remaining time. The row SHALL carry the full description as its pointer
  tooltip (controls in the row that have their own tooltip keep it); SHALL contain, as its first focusable element, a link to the surface
  where the session can be ended, visually hidden until it receives keyboard
  focus, whose accessible name is the full description. The row itself SHALL
  NOT navigate on click;
- every dashboard prompt composer — on a session surface or on a folder home —
  whose working directory lies within a root in scope, and every such composer
  when the session is unscoped, by a strip placed directly above the composer
  that names the remaining time and shows the full description as visible text
  inside a link to the surface where the session can be ended; the remaining
  time SHALL NOT be part of that link's accessible name; and
- the Access settings page, which SHALL additionally name the affected planes,
  the agent path gate, and every root in scope, and SHALL carry the control to
  end the session immediately.

The session header SHALL NOT carry a YOLO indicator. Session surfaces without
a prompt composer (an archived session opened read-only) carry no in-content
YOLO signal; the sidebar row and the Access page remain.

No signal SHALL be dismissible while YOLO is active.

The description of what YOLO actually covers (agent and dashboard file access)
SHALL be carried by every signal; it SHALL NOT claim coverage of anything YOLO
does not answer. The composer strip MAY clip its visible description with an
ellipsis when width runs out, provided its link's pointer tooltip carries the
full description and the full description remains its link's accessible name. For
an operator using touch, or a keyboard without assistive technology, a single
tap on the strip's description, or Enter on the strip's link or on the sidebar
row's link, SHALL
lead to the Access settings page, which carries the full description.

The verified set for the layout clauses below is: viewport widths of 375 px,
768 px and 1500 px, each at a viewport height of at least 600 px, with the
interface language set to `en` and to `hu` (the shipped locale with the longest
strings; its rendered strip description SHALL be at least as wide as the
`zh-CN` one), for both a scoped and an unscoped session.

Within the verified set the composer strip SHALL NOT wrap its text onto a
second line: its height SHALL equal one line box of its own text plus its
vertical padding and border, and it SHALL NOT extend past the composer
column's bounds. The sidebar header's app-level row SHALL have the same height
with YOLO active as with no YOLO session active. When the strip's available
width is smaller than its preferred width but at least the width of its
active-YOLO marker plus the remaining time plus its horizontal padding and
border, the description SHALL degrade first (clipped with an ellipsis) while
the marker and the remaining time stay legible. Below that width the
no-overflow clause takes precedence: the strip SHALL still neither wrap nor
extend past the column's bounds, the marker and the remaining time MAY be
clipped, and that band is outside the verified set.

These clauses constrain the YOLO signals only: they do not constrain where, or
on which line, other controls sharing a row render, nor how they behave when
that row runs out of width.

Where the remaining time is unbounded because the session was activated by the
environment and never expires, the strip SHALL render a legible value standing
for "does not expire" in its time slot, with an equivalent text alternative for
assistive technology, and the full description SHALL state that the session
lasts until the server stops.

No YOLO signal, and none of its ancestors, SHALL carry a live-region role
(`status`, `alert`, `log`, `timer`, `marquee`) or an `aria-live` value other
than `off`. The full description, every pointer tooltip and the sidebar row
link's accessible name SHALL be identical before and after the countdown
advances, and so SHALL the composer strip link's accessible name.

Where the sidebar header is not visible, the composer strip SHALL remain the
operator's signal on every prompt composer in scope; YOLO SHALL NOT be
signalled only in the sidebar.

An unscoped session SHALL be visually distinguished from a scoped one on the
composer strip, since the difference between "this folder" and "this disk" is
the entire point of the choice. That distinction SHALL NOT depend on a symbol
already used by these signals for another meaning.

Every automatic allow SHALL be recorded with its plane (or the agent path gate)
and subject and SHALL be listed in the Access surface, so the set of paths
reached during a YOLO session is reviewable after it ends. Agent path-gate
auto-allows SHALL count toward the same cumulative auto-allow total reported by
the health endpoint.

#### Scenario: The indicator is always visible

- **GIVEN** YOLO is active
- **WHEN** the dashboard is displayed
- **THEN** the sidebar header's app-level row SHALL be tinted and SHALL contain no additional visible control
- **AND** every dashboard prompt composer within a root in scope SHALL show a strip with the full description and the remaining time
- **AND** the session header SHALL show no YOLO indicator
- **AND** the Access page SHALL name the affected planes, the agent path gate, and every root in scope
- **AND** an unscoped session SHALL be distinguishable from a scoped one on the strip
- **AND** no signal SHALL be dismissible

#### Scenario: The indicator survives a collapsed sidebar

- **GIVEN** YOLO is active and the sidebar header is not visible
- **WHEN** a session surface with a prompt composer within a root in scope is displayed
- **THEN** its composer strip SHALL still show that YOLO is active and the remaining time

#### Scenario: The sidebar tint explains itself and leads to Access

- **GIVEN** YOLO is active
- **WHEN** the operator hovers the sidebar header's app-level row outside any control that has its own tooltip
- **THEN** the pointer tooltip SHALL be the full description
- **WHEN** the operator moves keyboard focus into the row
- **THEN** the first focus stop SHALL be a now-visible link whose accessible name is the full description, the row's height SHALL be unchanged, and Enter SHALL open the Access settings page
- **WHEN** the operator clicks the row anywhere outside that link
- **THEN** the click SHALL behave exactly as with no YOLO session active

#### Scenario: The sidebar tint does not change row 1's height

- **GIVEN** a scoped or unscoped YOLO session is active and the interface language is `en` or `hu`
- **WHEN** the sidebar header's app-level row is displayed at a viewport width of 375 px (sidebar drawer opened), 768 px and 1500 px
- **THEN** at each width the row's height SHALL equal its height when no YOLO session is active

#### Scenario: The composer strip stays on one line

- **GIVEN** a scoped or an unscoped YOLO session is active and the interface language is `en` or `hu`
- **WHEN** a session surface with a prompt composer, and a folder home with a prompt composer, both within a root in scope, are displayed at 375 px, 768 px and 1500 px with a viewport height of at least 600 px
- **THEN** at each width the strip's height SHALL equal one line box of its text plus its vertical padding and border
- **AND** the strip's right edge SHALL NOT exceed the composer column's right edge
- **AND** the remaining time SHALL be fully legible

#### Scenario: A width too small for the description keeps the marker and the time

- **GIVEN** an active YOLO session
- **WHEN** the composer strip is rendered narrower than its preferred width but at least as wide as its marker plus its remaining time plus its horizontal padding and border
- **THEN** the description SHALL be clipped with an ellipsis
- **AND** the active-YOLO marker and the remaining time SHALL remain fully legible
- **AND** the strip SHALL neither wrap nor extend past the column's bounds

#### Scenario: The full description is available everywhere

- **GIVEN** an active YOLO session
- **WHEN** the operator hovers the sidebar row (outside controls with their own tooltip) or the composer strip, or reaches the sidebar row's link or the strip while using assistive technology
- **THEN** the full description — agent and dashboard file access, and whether every folder is covered — SHALL be available without navigating away

#### Scenario: A touch or keyboard operator without assistive technology can still obtain the coverage

- **GIVEN** an active YOLO session
- **WHEN** an operator without assistive technology taps the composer strip's description, or presses Enter on the strip's link or on the sidebar row's focused link
- **THEN** the Access settings page SHALL be shown
- **AND** it SHALL name the affected planes, the agent path gate and every root in scope

#### Scenario: A session that never expires still shows a legible time slot

- **GIVEN** an active YOLO session activated by the environment, which does not expire
- **WHEN** the composer strip is displayed
- **THEN** its time slot SHALL render a legible value standing for "does not expire", with a text alternative for assistive technology
- **AND** the full description SHALL state that the session lasts until the server stops
- **AND** the strip SHALL still occupy a single line

#### Scenario: The countdown does not re-announce every tick

- **GIVEN** an active YOLO session whose remaining time advances once per second
- **WHEN** the remaining time advances by one second
- **THEN** neither the sidebar row, its link, the composer strip, nor any of their ancestors SHALL carry a live-region role or an `aria-live` value other than `off`
- **AND** every pointer tooltip, the sidebar row link's accessible name and the composer strip link's accessible name SHALL be identical before and after the tick
- **AND** the composer strip link's accessible name SHALL NOT contain the remaining time

#### Scenario: Auto-allows are reviewable afterwards

- **GIVEN** a YOLO session auto-allowed several subjects, including agent tool calls
- **WHEN** the session has ended
- **THEN** the Access surface SHALL list what was auto-allowed, distinguished from operator-answered verdicts
- **AND** agent path-gate entries SHALL be labelled as such

#### Scenario: Every auto-allow is logged

- **WHEN** a denial or an agent path-gate prompt is auto-allowed
- **THEN** it SHALL be recorded with the plane (or agent path gate), the subject, and the fact that no human answered
- **AND** the health endpoint's cumulative auto-allow count SHALL increase by one

### Requirement: Scope matching resolves subjects that do not exist yet

When YOLO decides whether a subject lies within a root — on every surface it
covers — a subject that does not
yet exist on disk (for example, the target of a write that creates a new file)
SHALL be resolved through its nearest existing ancestor: the ancestor's real
path joined with the remaining, not-yet-existing segments. Symbolic links in the
existing portion SHALL be resolved before the containment test, so a link that
points outside a root SHALL NOT be in scope. The forbidden rule SHALL be applied
to the resolved subject.

#### Scenario: A new file under a root is in scope

- **GIVEN** YOLO is active with root `/work/proj`
- **WHEN** a request targets `/work/proj/data/new.json`, which does not exist yet
- **THEN** the subject SHALL be in scope and auto-allowed

#### Scenario: A new file anywhere is in scope when unscoped

- **GIVEN** YOLO is active and unscoped
- **WHEN** a request targets a non-existent, non-forbidden file
- **THEN** it SHALL be auto-allowed

#### Scenario: A symlinked ancestor pointing outside the root is not in scope

- **GIVEN** YOLO is active with root `/work/proj` and `/work/proj/link` is a symlink to `/etc`
- **WHEN** a request targets `/work/proj/link/new.conf`
- **THEN** the subject SHALL NOT be in scope

### Requirement: Agent path-gate auto-allow excludes platform system directories

In addition to the forbidden-subject rule, YOLO SHALL NOT auto-allow an agent
path-gate call whose resolved target lies inside a platform system directory
(on POSIX `/etc`, `/usr`, `/var`, `/opt`, `/bin`, `/sbin`, `/Library`, `/System`;
on Windows the system root, program-files and program-data directories),
compared by real path, component-wise. The filesystem root and the user's home
directory SHALL NOT be treated as system directories for this rule. The
operating system's temporary directory (its real path) and everything inside it
SHALL be exempt, even when it lies inside a system directory. Such a call SHALL
receive the ordinary prompt, not a block.

#### Scenario: A write inside /etc is prompted under unscoped YOLO

- **GIVEN** YOLO is active and unscoped
- **WHEN** the agent writes `/etc/cron.d/job`
- **THEN** no automatic allow SHALL be issued and the ordinary prompt SHALL be shown

#### Scenario: The OS temporary directory is exempt from the system-directory rule

- **GIVEN** YOLO is active and unscoped and the OS temporary directory resolves inside `/var`
- **WHEN** the server is asked for a YOLO answer for a new file inside the OS temporary directory
- **THEN** it SHALL answer auto-allow

#### Scenario: A home-directory project is not a system directory

- **GIVEN** YOLO is active and unscoped
- **WHEN** the agent writes a non-sensitive file under the user's home directory outside its roots
- **THEN** it SHALL be auto-allowed

### Requirement: A filesystem write hold is answered like a filesystem read hold

A held filesystem denial raised by a text-document write (`action: "write"`) SHALL be treated exactly as a read denial: under YOLO, when prompt-eligible, suspendable and within a YOLO root, it SHALL be auto-answered allow-once, admitting only that write and persisting no grant. Otherwise (ineligible, outside every root, or after an explicit refusal) it SHALL NOT be auto-answered.

#### Scenario: YOLO auto-allows an outside text-document save once
- **GIVEN** YOLO is active with a root covering `/Users/u/Downloads` and a prompt-eligible save targets `/Users/u/Downloads/x.md` outside the session cwd with no write grant
- **WHEN** the write hold is raised
- **THEN** it SHALL be answered allow-once, that one write SHALL proceed, no grant SHALL be recorded and the verdict SHALL NOT apply to a later write

#### Scenario: A default-scoped YOLO session does not auto-allow an outside write
- **GIVEN** YOLO is active with only its default root (the session cwd) and a save targets a file outside the cwd
- **WHEN** the write hold is raised
- **THEN** it SHALL be prompted or refused exactly as though YOLO were inactive

#### Scenario: Ineligible write is not auto-answered
- **GIVEN** YOLO is active and the write caller is a bare loopback request without proof
- **WHEN** the write is refused
- **THEN** no automatic verdict SHALL be produced and the response SHALL be `403`

### Requirement: YOLO never auto-allows a credential or browser-profile directory

An agent path-gate call whose resolved real path equals, or lies inside, a directory of the requirement "Credential and browser-profile directories are sensitive grant subjects" of `path-anchor-grants` SHALL NOT be auto-allowed by any YOLO session, scoped or unscoped, and SHALL receive the ordinary prompt, not a block. A symlink inside a YOLO root that resolves into one SHALL NOT be admitted.

#### Scenario: Unscoped YOLO still prompts for cloud credentials
- **GIVEN** YOLO is active and unscoped
- **WHEN** the agent reads `~/.aws/credentials`
- **THEN** no automatic allow SHALL be issued and the sensitive prompt SHALL be shown

#### Scenario: A symlink inside a YOLO root does not reach a credential directory
- **GIVEN** YOLO is active with root `/w/repo` and `/w/repo/aws` is a symlink to `~/.aws`
- **WHEN** the agent reads `/w/repo/aws/credentials`
- **THEN** no automatic allow SHALL be issued

#### Scenario: Non-credential files stay auto-allowed
- **GIVEN** YOLO is active and unscoped
- **WHEN** the agent reads `/w/other/readme.md`, outside its roots and not sensitive
- **THEN** it SHALL be auto-allowed

### Requirement: Stop asking from a prompt is a fresh, bounded activation

Choosing "Stop asking for a while" in a filesystem prompt SHALL show a "Stop asking for" select with exactly 15 minutes and 1 hour, and the warning note "Ends at <time>. A countdown shows at the top of the session; Stop now ends it early." Its help SHALL say it applies to the chosen folder only and that sudo and other folders still ask. Allow SHALL count as a fresh, explicit activation with that scope and length; no longer option SHALL be offered.

#### Scenario: Timer shown before Allow

- **WHEN** the operator selects "Stop asking for a while" with "1 hour" at 3:12 PM
- **THEN** the note SHALL read "Ends at 4:12 PM. A countdown shows at the top of the session; Stop now ends it early."

#### Scenario: No window beyond one hour

- **WHEN** the "Stop asking for" select is opened
- **THEN** it SHALL offer only 15 minutes and 1 hour

#### Scenario: Scope is the project root

- **GIVEN** the denial's ladder holds the project root `~/Projects/Pi-Packages/pi-agent-dashboard`
- **WHEN** the operator allows with "Stop asking for a while"
- **THEN** the session's root SHALL be that project root, and a later denial in `~/dotfiles` SHALL still prompt

#### Scenario: Don't allow starts nothing

- **WHEN** the operator selects "Stop asking for a while" and chooses Don't allow
- **THEN** the request SHALL be denied and no YOLO session SHALL start

### Requirement: A running Stop asking shows a countdown in the session

While a YOLO session covers a session's folder, that session's header SHALL show a warning pill "Not asking · <mm:ss>" with the screen-reader text "left before pi asks again", and a "Stop now" button that ends YOLO at once. No surface SHALL offer to add time to a running session ("Add 15 minutes" or similar). The end time SHALL NOT change while the session runs; a new Stop asking activation while it is live SHALL add its root to that session and leave the end time unchanged.

#### Scenario: Countdown pill in the session

- **GIVEN** Stop asking is running with 59:48 left
- **WHEN** the session is shown
- **THEN** its header SHALL show "Not asking · 59:48" and "Stop now", and screen readers SHALL hear "left before pi asks again"

#### Scenario: Stop now

- **WHEN** the operator chooses "Stop now"
- **THEN** Stop asking SHALL end and the next access outside the session folder SHALL prompt again

#### Scenario: No extend action

- **WHEN** a YOLO session is running
- **THEN** no add-time control SHALL exist on any surface, and a new Stop asking activation SHALL NOT change the end time

### Requirement: Stop asking Where is a folder picker button
On Folder access › Stop asking, "Where" SHALL be a button (`yolo-where`) showing the chosen folder, only the visual form of today's choices. Its menu SHALL list today's offered roots (rows `yolo-where-option`, path in `data-path`, check on the chosen), then "Every folder" (today's "Global", unscoped; `yolo-where-every`) last, never preselected. It SHALL offer no other folder and no directory picker. As today it SHALL start on the first root, or read "Choose where" with none.

#### Scenario: Rows and check
- **GIVEN** the selected session's working directory is `~/Projects/pi-agent-dashboard/packages/client`, the roots request offers `~/Projects/pi-agent-dashboard/packages/client` and `~/Projects/pi-agent-dashboard`, and `pi-agent-dashboard` is chosen
- **WHEN** the Where menu opens
- **THEN** it SHALL list `client` and `pi-agent-dashboard` in the order the request answers them, then "Every folder" last
- **AND** only `pi-agent-dashboard` SHALL carry a check

#### Scenario: No session selected
- **GIVEN** no session is selected, so no root is offered
- **WHEN** Stop asking renders
- **THEN** "Where" SHALL read "Choose where", its menu SHALL offer only "Every folder", and Start SHALL stay disabled until a choice is made

### Requirement: Where choices are today's roots ladder
The offered roots SHALL come from today's single unchanged `GET /api/access/yolo/roots?base=<folder>` request for the selected session's working directory (or the fixed folder). Start SHALL send today's activation: `base` = that folder and `root` = the chosen root, or `unscoped: true` for "Every folder". The server's existing check decides; a refusal SHALL show as the Stop asking error. No endpoint, mode or request is added.

#### Scenario: Starting on a rung
- **GIVEN** the selected session's working directory is `~/Projects/pi-agent-dashboard/packages/client`
- **WHEN** the operator chooses `pi-agent-dashboard` and activates Start
- **THEN** the activation SHALL send `base` `~/Projects/pi-agent-dashboard/packages/client` and `root` `~/Projects/pi-agent-dashboard`

#### Scenario: Starting on Every folder
- **WHEN** the operator chooses "Every folder" and activates Start
- **THEN** the activation SHALL send `unscoped: true`, as today's "Global" does
