# access-grant-yolo

## MODIFIED Requirements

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

A folder a `bash` command requests with `access` before it starts (`agent-bash-sandbox`) SHALL count as an agent path gate prompt for this capability; no other shell sandbox question SHALL.

In this capability, "YOLO" and "YOLO session" mean the operator's "Stop asking" mode and its environment form. Session YOLO (`agent-session-yolo`) is a separate per-session mode: this capability's duration, root, refusal, sensitive-path and activation rules SHALL NOT restrict it, and session YOLO SHALL NOT start, extend or end a "Stop asking" session or answer a filesystem or working-directory plane denial of the dashboard.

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

#### Scenario: Session YOLO does not widen the dashboard's file access

- **GIVEN** session YOLO is on and "Stop asking" is not running
- **WHEN** a dashboard file request outside the allowed folders is denied
- **THEN** it SHALL be prompted or refused as it is today
