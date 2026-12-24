# agent-path-confinement Specification

## Purpose
Gates a pi agent's `read`, `write` and `edit` tool calls whose target lies outside the session's workspace roots behind an operator answer given in that session's own conversation, failing closed.

## Requirements

### Requirement: Out-of-root path tool calls are gated before execution

When the gate is enabled, the system SHALL evaluate every `read`, `write` and `edit` tool call of a pi session before the tool executes. The target path SHALL be resolved by the same rules the tool itself applies to its path argument (including home-directory expansion and resolution against the session working directory), and SHALL then be canonicalised to the location the tool would actually open or create before comparison: existing path components through their real path, and a symlink whose own target does not exist (a dangling symlink) followed to that target. The link text SHALL be resolved component by component from the link's real parent directory, as the operating system resolves it: absolute link text starts from its root, a `..` component takes the parent of the already-resolved prefix, and any existing component SHALL be resolved through its real path before the next component is applied. The hop bound SHALL count every link followed for one call. A chain of symlinks that cannot be resolved within a bounded number of hops SHALL count as the gate erroring. Containment SHALL be decided component-wise, never by string prefix, with case sensitivity taken from the filesystem. A call whose canonical target lies within the session's roots SHALL proceed without a prompt. A call whose canonical target lies outside them SHALL NOT execute unless the operator allows it, or a live YOLO session the operator activated answers it as defined by the YOLO requirement of this capability. No other tool SHALL be gated by this capability. Because pi changed these rules in 1.11.0 and a session may run an older pi, the target SHALL be resolved both ways: as pi 1.11.0 does (the path as written, keeping a leading `@` and Unicode spaces; for a tool that needs an existing entry, the first of pi's candidate spellings that names an entry, else the path as written) and as pi before 1.11.0 does (a leading `@` removed, Unicode spaces turned into plain ones, and for `read` the filename-variant fallback). When the two readings give different targets, each target SHALL be decided on its own, one after the other, with its own prompt, grant, suppression, YOLO decision and log record as if it were a separate call. The call SHALL run only when every target is allowed; the first refusal SHALL end it. The prompts of one call SHALL be asked without another call's prompt between them, and one configured timeout, starting when the first of them is asked, SHALL bound them together. A grant saved for the first target SHALL count for the second. Where this capability says that a call runs or proceeds because a target was allowed, that holds for the target; the call still waits for its other target. A lookup that fails for another reason than a missing entry SHALL select that spelling, as pi does.

#### Scenario: In-root read proceeds silently

- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `/w/repo/src/a.ts`
- **THEN** the tool SHALL run and no prompt SHALL be raised

#### Scenario: Out-of-root read asks first

- **GIVEN** a session whose working directory is `/w/repo` and no YOLO session is live
- **WHEN** the agent reads `/w/other/secret.txt`
- **THEN** the tool SHALL NOT run until the operator answers

#### Scenario: Relative traversal is resolved before comparison

- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `../other/x.txt`
- **THEN** the call SHALL be treated as a read of `/w/other/x.txt` and asked about

#### Scenario: Home-directory shorthand is resolved as the tool resolves it

- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `~/.ssh/id_rsa`
- **THEN** the call SHALL be treated as a read of the file in the user's home directory and asked about, not as a path inside `/w/repo`

#### Scenario: A leading @ marker is resolved as the tool resolves it

- **WHEN** the agent writes `@/etc/hosts`
- **THEN** the call SHALL be asked about, naming `/etc/hosts`, because an older pi would write there

#### Scenario: A string-prefix sibling is not inside the root

- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `/w/repo-old/a.txt`
- **THEN** the call SHALL be asked about

#### Scenario: A symlink inside the root pointing outside is asked about

- **GIVEN** `/w/repo/link` is a symlink to `/w/other`
- **WHEN** the agent writes `/w/repo/link/f.txt`
- **THEN** the call SHALL be treated as a write of `/w/other/f.txt` and asked about

#### Scenario: A dangling symlink inside the root pointing outside is asked about

- **GIVEN** `/w/repo/link` is a symlink to the not-yet-existing `/w/other/new.txt`
- **WHEN** the agent writes `/w/repo/link`
- **THEN** the call SHALL be treated as a write of `/w/other/new.txt` and asked about

#### Scenario: A relative dangling link under a symlinked directory is resolved from its real parent

- **GIVEN** `/w/repo/s` is a symlink to `/w/other/deep`, and `/w/other/deep/link` is a symlink to the not-yet-existing `../new.txt`
- **WHEN** the agent writes `/w/repo/s/link`
- **THEN** the call SHALL be treated as a write of `/w/other/new.txt` and asked about

#### Scenario: Other tools are not gated

- **WHEN** the agent runs `bash` with `cat /w/other/secret.txt`
- **THEN** this capability SHALL NOT raise a prompt or block the call

#### Scenario: A name that starts with @ is judged as written too
- **GIVEN** a session whose working directory is `/w/repo`, where `/w/repo/@link` is a symlink to `/w/other/secret.txt` and `/w/repo/link` is a regular file
- **WHEN** the agent reads `@link`
- **THEN** the call SHALL be asked about, naming `/w/other/secret.txt`

#### Scenario: An in-root path with a leading @ raises no prompt
- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `@types/global.d.ts`
- **THEN** the tool SHALL run and no prompt SHALL be raised

#### Scenario: A name with a Unicode space is judged as written too
- **GIVEN** `/w/repo/a<U+3000>b` is a symlink to `/w/other/x` and `/w/repo/a b` does not exist
- **WHEN** the agent edits `a<U+3000>b`
- **THEN** the call SHALL be asked about, naming `/w/other/x`

### Requirement: Session roots

A session's roots SHALL be: its working directory and that directory's checkout root, resolved by the same rules file-read containment uses (the working directory alone when the checkout root cannot be determined within the bounded probe); the operating system temporary directory, for reads and writes; the pi agent directory (except the paths named by the requirement "Some agent-directory paths are asked about even for reads"), the directories of skills loaded into the session, and context files pi loaded for the session, for reads only; and every persisted directory grant in the path-grant store. A write whose target lies only within a read-only root SHALL be treated as outside the roots.

#### Scenario: Git checkout root is a root

- **GIVEN** a session whose working directory is `/w/repo/packages/a` inside a checkout rooted at `/w/repo`
- **WHEN** the agent reads `/w/repo/README.md`
- **THEN** the tool SHALL run without a prompt

#### Scenario: Temporary directory is writable without a prompt

- **WHEN** the agent writes a file under the operating system temporary directory
- **THEN** the tool SHALL run without a prompt

#### Scenario: Loaded skill files are readable but not writable

- **GIVEN** a skill loaded into the session from `/h/.pi/agent/skills/x/`
- **WHEN** the agent reads `/h/.pi/agent/skills/x/SKILL.md`
- **THEN** the tool SHALL run without a prompt
- **WHEN** the agent edits that same file
- **THEN** the operator SHALL be asked first

#### Scenario: A persisted grant admits its subtree

- **GIVEN** the path-grant store holds `/w/other`
- **WHEN** the agent reads `/w/other/docs/a.md`
- **THEN** the tool SHALL run without a prompt

#### Scenario: A revoked grant stops admitting on the next call

- **GIVEN** the operator revokes the grant `/w/other` in Settings ▸ Access
- **WHEN** the agent next reads `/w/other/docs/a.md`
- **THEN** the operator SHALL be asked first

### Requirement: The operator is asked in the session's own conversation

An out-of-root call that is not answered by a live YOLO session SHALL raise a prompt in the same session's interactive prompt channel: a card in that session's chat view when a dashboard is attached, and the pi terminal UI otherwise. The prompt SHALL name the operation (read, write or edit), the canonical target path, the tool, and the session working directory. It SHALL NOT be raised as an application-wide modal. It SHALL offer `Allow once` and `Deny`, and SHALL offer `Always allow <directory>` only as defined by the always-allow requirement. No option SHALL be preselected as the default answer.

#### Scenario: Card renders in the session's chat

- **GIVEN** a dashboard attached to the session
- **WHEN** an out-of-root read is gated and no YOLO session answers it
- **THEN** a prompt card SHALL appear in that session's chat view naming the path and the operation

#### Scenario: Terminal fallback

- **GIVEN** a session with no dashboard attached and an interactive terminal UI
- **WHEN** an out-of-root read is gated
- **THEN** the prompt SHALL be shown in the terminal UI

#### Scenario: Allow once admits only this call

- **WHEN** the operator answers `Allow once` and the agent later reads the same path again
- **THEN** the first call SHALL run and the second call SHALL be asked about again

#### Scenario: First answer wins across surfaces

- **GIVEN** the prompt is shown in two dashboard tabs
- **WHEN** one tab answers
- **THEN** the other tab's card SHALL be dismissed and its later answer ignored

### Requirement: Always allow requires a second deliberate step

`Always allow <directory>` SHALL be offered only when the gated path's containing directory is grantable under the path-grant store's forbidden-subject rules and the attached dashboard has proven that it writes the same grant store the gate reads. That proof SHALL NOT be inferred from the dashboard URL's hostname; when it is absent (an older dashboard, no dashboard, or a different store), the prompt SHALL say the answer cannot be remembered. Choosing it SHALL raise a second confirmation naming the exact directory to be persisted and stating that it can be revoked in Settings ▸ Access. Only an explicit confirmation SHALL persist the grant. The directory SHALL be the gated file's containing directory (or the gated path itself when it is a directory); an ancestor of it SHALL NOT be offered. Cancelling the confirmation SHALL be treated as `Deny`. It SHALL NOT be offered for a path of the requirement "Some agent-directory paths are asked about even for reads", wherever its containing directory lies.

#### Scenario: Confirmed always-allow persists and runs

- **WHEN** the operator chooses `Always allow /w/other/docs` and confirms
- **THEN** `/w/other/docs` SHALL be recorded in the path-grant store and the call SHALL run

#### Scenario: Cancelled confirmation denies

- **WHEN** the operator chooses `Always allow /w/other/docs` and cancels the confirmation
- **THEN** the call SHALL be blocked and no grant SHALL be recorded

#### Scenario: No ancestor is offered

- **WHEN** a read of `/w/other/docs/a.md` is gated
- **THEN** no option SHALL name `/w/other` or any other ancestor of `/w/other/docs`

#### Scenario: Not offered through a forwarded remote dashboard

- **GIVEN** the session reaches a dashboard on another machine through a loopback port forward
- **WHEN** an out-of-root read is gated
- **THEN** the prompt SHALL offer only `Allow once` and `Deny`

#### Scenario: Offered for a same-machine dashboard reached by a public URL

- **GIVEN** the session and the dashboard share one machine and the session reaches it through a public tunnel URL
- **WHEN** a grantable out-of-root read is gated
- **THEN** the prompt SHALL offer `Always allow <directory>`

#### Scenario: Not offered by a dashboard that cannot prove its store

- **GIVEN** the attached dashboard does not announce which grant store it writes
- **WHEN** a grantable out-of-root read is gated
- **THEN** the prompt SHALL offer only `Allow once` and `Deny` and say the answer cannot be remembered

#### Scenario: Not offered without a local dashboard

- **GIVEN** the session is attached to a dashboard on a different machine, or to none
- **WHEN** an out-of-root read is gated
- **THEN** the prompt SHALL offer only `Allow once` and `Deny`

#### Scenario: Grant write failure still honours the approval once

- **GIVEN** the operator confirms `Always allow` and the grant cannot be recorded
- **WHEN** the gate settles
- **THEN** the call SHALL run once and the operator SHALL be told the grant was not saved

#### Scenario: Not offered for the agent-directory carve-out

- **GIVEN** `PI_CODING_AGENT_DIR` is `/srv/pi-agent`, whose containing directory is grantable
- **WHEN** the agent reads `/srv/pi-agent/mcp.json`
- **THEN** the prompt SHALL offer only `Allow once` and `Deny`

### Requirement: The gate fails closed

The call SHALL be blocked, with a reason returned to the agent, when: the operator denies or dismisses the prompt; the operator chooses always-allow and then declines or dismisses the confirmation; the prompts are not settled within the configured timeout (default 120 seconds), which SHALL bound the first prompt and the confirmation together; no interactive UI is available to ask; a live YOLO session reports that the subject carries a remembered refusal; or the gate itself errors. A block reason SHALL be distinguishable by cause (denied, recently denied, timed out, no UI, refused by a remembered refusal under YOLO, error). A failure to obtain a YOLO answer from the dashboard server (error, timeout, disconnect, unsupported server) SHALL NOT count as the gate erroring: the gate SHALL continue with the ordinary prompt.

After a call is blocked because the operator denied or dismissed it or it timed out, further gated calls in the same session whose target lies in the same containing directory (the direct parent of the canonical target, whether or not it exists yet) SHALL be blocked without a prompt for 120 seconds, with the reason `recently denied`. This suppression SHALL never allow a call, and SHALL take precedence over asking, including for targets in sensitive locations. It SHALL also take precedence over asking the server for a YOLO answer, except for a grantable, non-sensitive target when a live YOLO session answers it (see the YOLO requirement); a timed-out prompt is overridable that way, and so is a Deny that left no remembered refusal (see the Deny requirement), but an operator Deny the server remembered is not (it answers `refused`).

A target inside a sensitive location (a subject the path-grant store refuses together with its descendants, such as `~/.ssh`) SHALL still be asked about, SHALL be marked as sensitive in the prompt, and SHALL offer only `Allow once` and `Deny`.

#### Scenario: Deny blocks with a reason

- **WHEN** the operator denies an out-of-root write
- **THEN** the write SHALL NOT happen and the agent SHALL receive a reason stating the operator denied it

#### Scenario: Dismissing the prompt blocks

- **WHEN** the operator dismisses an out-of-root read prompt without choosing
- **THEN** the read SHALL be blocked as denied

#### Scenario: A denied directory is not re-asked immediately

- **GIVEN** the operator denied a read of `/w/other/a.txt` in session S
- **WHEN** session S reads `/w/other/b.txt` 30 seconds later
- **THEN** the read SHALL be blocked without a prompt with the reason `recently denied`

#### Scenario: Suppression does not spread to a shared ancestor

- **GIVEN** the operator denied a write of `/w/newproj1/a.txt` in session S, where `/w/newproj1` does not exist
- **WHEN** session S writes `/w/newproj2/b.txt`
- **THEN** session S SHALL be asked

#### Scenario: Suppression is per session

- **GIVEN** the operator denied a read of `/w/other/a.txt` in session S
- **WHEN** session T reads `/w/other/a.txt`
- **THEN** session T SHALL be asked

#### Scenario: One budget covers both prompts

- **GIVEN** a timeout of 120 seconds
- **WHEN** the operator chooses always-allow after 100 seconds and leaves the confirmation open
- **THEN** the call SHALL be blocked as timed out 20 seconds later and the confirmation withdrawn

#### Scenario: Timeout blocks

- **WHEN** an out-of-root read is not answered within the timeout
- **THEN** the read SHALL be blocked, the prompt withdrawn, and the reason SHALL state it timed out

#### Scenario: Headless session blocks without asking

- **GIVEN** a session with no interactive UI
- **WHEN** an out-of-root read is gated
- **THEN** it SHALL be blocked without a prompt

#### Scenario: Sensitive location is asked about without always-allow

- **WHEN** the agent reads a file under `~/.ssh`
- **THEN** the prompt SHALL mark the location as sensitive and offer only `Allow once` and `Deny`

#### Scenario: File directly in the home directory offers no always-allow

- **WHEN** the agent reads `~/notes.txt`
- **THEN** the prompt SHALL offer only `Allow once` and `Deny`, because the home directory is not grantable

#### Scenario: Internal error blocks

- **WHEN** the gate throws while evaluating a call
- **THEN** the call SHALL be blocked

#### Scenario: A remembered refusal under YOLO blocks with its own reason

- **GIVEN** a live YOLO session whose scope contains the call's target and a remembered agent-path refusal for the call's subject
- **WHEN** the call is gated
- **THEN** it SHALL be blocked without a prompt with a reason distinguishable as refused by a remembered refusal

#### Scenario: A YOLO answer failure is not a gate error

- **WHEN** obtaining the YOLO answer fails with an error
- **THEN** the call SHALL NOT be blocked as an error and the ordinary prompt SHALL be shown

#### Scenario: A recent timeout does not block a live YOLO session
- **GIVEN** a prompt for `/w/other/a.txt` in session S timed out 30 seconds ago and an unscoped YOLO session is then activated
- **WHEN** session S writes `/w/other/b.txt`
- **THEN** the call SHALL proceed with a `yolo-allowed` record and no prompt

#### Scenario: A recent Deny stays refused under YOLO
- **GIVEN** the operator answered `Deny` for `/w/other/a.txt` in session S (reported and remembered by the server) and an unscoped YOLO session is then activated
- **WHEN** session S writes `/w/other/b.txt` within 120 seconds
- **THEN** the call SHALL be blocked as `yolo-refused`, not auto-allowed

#### Scenario: A recent denial still blocks a sensitive target under YOLO
- **GIVEN** the operator denied or timed out a prompt for a sensitive target and an unscoped YOLO session is live
- **WHEN** the agent retries under the same directory within 120 seconds
- **THEN** the call SHALL be blocked as recently denied and the server SHALL NOT be asked

#### Scenario: A recent timeout still blocks an ungrantable subject under YOLO
- **GIVEN** a prompt for a file directly in the home directory timed out and an unscoped YOLO session is live
- **WHEN** the agent retries under the same directory within 120 seconds
- **THEN** the call SHALL be blocked as recently denied and the server SHALL NOT be asked

#### Scenario: A YOLO decline leaves the recent-denial suppression in force
- **GIVEN** the operator denied a read of `/w/other/a.txt` in session S and a YOLO session is live whose scope does not contain `/w/other`
- **WHEN** session S reads `/w/other/b.txt` within 120 seconds and the server answers neither auto-allow nor refused
- **THEN** the call SHALL be blocked without a prompt with the reason `recently denied`

### Requirement: The gate is on by default and can be turned off

The gate SHALL be enabled by default. A machine-level setting SHALL disable it, editable in Settings ▸ Security, and an environment variable SHALL override the setting for a process. When disabled, gated tools SHALL run exactly as without this capability. A setting change SHALL apply to running sessions from their next tool call.

#### Scenario: Disabled gate never prompts

- **GIVEN** the gate is disabled in settings
- **WHEN** the agent reads an out-of-root path
- **THEN** the tool SHALL run without a prompt

#### Scenario: Environment override

- **GIVEN** the setting enables the gate and the environment variable disables it for the process
- **WHEN** the agent reads an out-of-root path
- **THEN** the tool SHALL run without a prompt

### Requirement: In-root calls stay cheap and every outcome is observable

An in-root decision SHALL NOT require a round trip to the dashboard server, and once the session's checkout-root probe has settled its added latency SHALL stay under 1 ms at p95. Every gated call that is not in-root SHALL emit one log record naming the outcome (asked, allowed-once, allowed-always, yolo-allowed, yolo-refused, denied, recently-denied, timeout, no-ui, error) and whether the target was sensitive, the tool, the access kind, the canonical path, and the session. In-root outcomes SHALL be counted rather than logged. YOLO auto-allows SHALL additionally be counted.

#### Scenario: In-root decision makes no server round trip

- **GIVEN** the dashboard server is unreachable
- **WHEN** the agent reads an in-root path
- **THEN** the tool SHALL run without delay

#### Scenario: Denied outcome is logged

- **WHEN** an out-of-root write is denied
- **THEN** one log record SHALL name outcome `denied`, tool `write`, the canonical path and the session

#### Scenario: YOLO-allowed outcome is logged

- **WHEN** an out-of-root write is auto-allowed by a live YOLO session
- **THEN** one log record SHALL name outcome `yolo-allowed`, tool `write`, `sensitive=false`, the canonical path and the session

### Requirement: A live YOLO session answers the out-of-root prompt

When an out-of-root `read`, `write` or `edit` call would raise a prompt, the gate
SHALL first ask (before the recent-denial suppression, for a grantable, non-sensitive target) the dashboard server whether a live YOLO session answers it. When the server does not answer auto-allow or refused (any other answer, an error, no answer, or the question not being asked), the recent-denial suppression SHALL then apply before the ordinary prompt; for a sensitive or ungrantable target it applies directly because the server is never asked. If
the server answers auto-allow, the call SHALL proceed exactly once, with no
prompt shown and nothing granted. If the server answers that the subject carries
a remembered refusal, the call SHALL be blocked without a prompt and logged as
`yolo-refused`, because an automatic verdict SHALL NOT substitute for an answer
the operator already gave. Any other answer, an error while asking, no
answer within a short fixed budget, a connected server that has not announced
support for this question, a connected server not proven to share the agent's
host, or no connected dashboard SHALL leave the ordinary prompt flow unchanged.
Same-host proof SHALL be the same proof the always-allow requirement uses (the
connected server announces the grant store the gate itself reads), because the
server evaluates paths, the forbidden rule and scope against its own
filesystem. Asking SHALL never by itself cause the call to be blocked.

The gate SHALL NOT ask the server, and SHALL behave exactly as without YOLO,
when:

- the target is a sensitive location (credentials or the agent's own control
  plane) — the prompt with its sensitive warning SHALL still be raised;
- the subject is ungrantable — today's behaviour SHALL apply;
- no interactive UI is attached — the call SHALL be blocked as no-ui, since
  YOLO answers only what could have been asked.

The server SHALL independently re-derive the subject from the requested path,
SHALL refuse auto-allow for a forbidden or sensitive subject, a target inside a
platform system directory (as the YOLO capability defines it), or a subject with
a remembered agent-path refusal, SHALL accept the question only from the
authenticated bridge connection of the session it names, and SHALL apply its own
session liveness, expiry and scope rules.

The YOLO question SHALL NOT wait behind another prompt of the same session: an
in-scope call SHALL be answered even while an out-of-scope prompt of that
session is open.

When the YOLO session ends or expires, the very next out-of-root call SHALL be
prompted as usual.

#### Scenario: Unscoped YOLO allows an out-of-root write without a prompt

- **GIVEN** a session with UI and an unscoped YOLO session is live
- **WHEN** the agent writes a non-sensitive file outside the session roots
- **THEN** no prompt SHALL be shown and the call SHALL proceed
- **AND** a `yolo-allowed` record SHALL be logged
- **AND** the YOLO auto-allow total SHALL increase by one

#### Scenario: Scoped YOLO with the path outside every root still prompts

- **GIVEN** a YOLO session scoped to `/work/proj`
- **WHEN** the agent reads `/other/file.txt` outside the session roots
- **THEN** the ordinary prompt SHALL be shown

#### Scenario: A sensitive path still prompts while YOLO is live

- **GIVEN** an unscoped YOLO session is live
- **WHEN** the agent reads a file under a sensitive location
- **THEN** the prompt with the sensitive warning SHALL be shown

#### Scenario: A recent denial is not overridden

- **GIVEN** an unscoped YOLO session is live and the operator denied or timed out access under a sensitive or ungrantable subject moments ago
- **WHEN** the agent retries a call under that subject
- **THEN** the call SHALL be blocked as recently denied

#### Scenario: No UI keeps blocking

- **GIVEN** an unscoped YOLO session is live and the session has no interactive UI
- **WHEN** the agent makes an out-of-root call
- **THEN** the call SHALL be blocked as no-ui

#### Scenario: Ending YOLO resumes prompting immediately

- **GIVEN** a YOLO session auto-allowed an out-of-root call
- **WHEN** the session is ended or expires and the agent makes another out-of-root call
- **THEN** the ordinary prompt SHALL be shown

#### Scenario: An open prompt does not delay an in-scope call

- **GIVEN** a YOLO session scoped to `/work/proj` and a gate prompt for `/other/x` is open in the session
- **WHEN** the agent writes `/work/proj/out.txt`, outside the session roots but inside the YOLO root
- **THEN** the in-scope call SHALL be allowed without waiting for the open prompt

#### Scenario: Server unreachable or silent falls back to the prompt

- **GIVEN** YOLO is live but the dashboard does not answer within the budget, the connected server never announced support, or the connected server is not proven to share the agent's host
- **WHEN** the agent makes an out-of-root call
- **THEN** the ordinary prompt SHALL be shown
- **AND** when support was never announced or same-host is not proven, the prompt SHALL be shown without waiting for the budget

#### Scenario: An error while asking falls back to the prompt

- **WHEN** asking the server fails with an error
- **THEN** the ordinary prompt SHALL be shown rather than the call being blocked

#### Scenario: A question for another session is refused

- **WHEN** a bridge connection asks for a YOLO answer naming a different session id
- **THEN** the server SHALL refuse it and record no auto-allow

### Requirement: An operator Deny at the gate is remembered durably

When the operator explicitly answers `Deny` on the gate's access prompt, or
dismisses that prompt, the bridge SHALL report the denied subject — the
directory the always-allow requirement would name for that path — together with
the path and the identity of the prompt that was answered, to the dashboard
server — only when the connected server is proven to share the agent's host, as
for the YOLO question. The server SHALL record it as a remembered refusal for the agent path
gate under the YOLO refusal rules: durable across restarts, listed and clearable
on the Access surface, never self-expiring.

A timeout SHALL NOT be recorded, because nobody answered. Declining or
dismissing the always-allow confirmation SHALL NOT be recorded, because the
operator was choosing to allow.

The server SHALL accept a report only from the authenticated bridge connection
of the session it names, and only against an access prompt of that session that
the server itself observed being raised, used at most once. It SHALL re-derive
the subject from the path and refuse the report when the result differs from
the reported subject. A report that cannot be delivered or is refused SHALL NOT
change the outcome of the denied call. A Deny given while the session's bridge is
not connected to the dashboard is not remembered durably (the server never saw
the prompt); the recent-denial suppression still applies to a retry made while the
YOLO question cannot be asked (no connected, same-host, `path-yolo`-announcing
server), but once the bridge has reconnected a live YOLO session MAY auto-allow a
grantable, non-sensitive retry within the window, as for any unremembered Deny. Where the bridge is connected, a Deny that nevertheless left no
remembered refusal (the report was lost or not persisted by the server, or the
answer was a declined always-allow confirmation) is covered by the recent-denial
suppression only against an ordinary prompt: a live YOLO session MAY auto-allow
a later call under that directory within the suppression window.

Every path the bridge sends to the server for a YOLO question or a refusal
report SHALL be the gate's absolute canonical target; the server SHALL refuse a
non-absolute path.

#### Scenario: A gate Deny becomes a remembered refusal

- **GIVEN** the session's bridge is connected to the dashboard
- **WHEN** the operator denies an out-of-root write to `/other/dir/a.txt`
- **THEN** a remembered refusal for the agent path gate naming `/other/dir` SHALL be listed on the Access surface

#### Scenario: A remembered gate refusal blocks a later YOLO auto-allow

- **GIVEN** the session's bridge is connected to the dashboard, the operator denied `/other/dir/a.txt` at the gate, and the recent-denial window has elapsed
- **AND** a YOLO session is later activated whose scope contains `/other/dir`
- **WHEN** the agent writes `/other/dir/b.txt`
- **THEN** the call SHALL NOT be auto-allowed and SHALL be blocked without a prompt
- **AND** the gate SHALL log outcome `yolo-refused`
- **AND** the server SHALL record the YOLO outcome as refused-by-prior-refusal

#### Scenario: A remembered refusal does not change the gate without YOLO

- **GIVEN** a remembered agent-path refusal for `/other/dir`, no live YOLO session, and the recent-denial window has elapsed
- **WHEN** the agent writes `/other/dir/b.txt`
- **THEN** the ordinary prompt SHALL be shown

#### Scenario: A timeout is not remembered

- **WHEN** a gate prompt times out without an answer
- **THEN** no remembered refusal SHALL be recorded

#### Scenario: A declined always-allow confirmation is not remembered

- **WHEN** the operator chooses always-allow and then declines the confirmation
- **THEN** the call SHALL be blocked as denied and no remembered refusal SHALL be recorded
- **AND** a live YOLO session MAY auto-allow a later call under that directory within 120 seconds

#### Scenario: A report without an observed prompt is refused

- **WHEN** a bridge reports a refusal naming a prompt the server never observed for that session, or reuses one already reported
- **THEN** no remembered refusal SHALL be recorded

#### Scenario: Clearing the refusal restores YOLO

- **GIVEN** a remembered agent-path refusal for `/other/dir` and the recent-denial window has elapsed
- **WHEN** the operator clears it on the Access surface and YOLO is live with scope containing `/other/dir`
- **THEN** the next out-of-root call under `/other/dir` SHALL be auto-allowed

#### Scenario: A Deny whose report is lost is overridable under YOLO

- **GIVEN** the operator denied `/other/dir/a.txt` but the refusal report was lost or not persisted, and an unscoped YOLO session is live
- **WHEN** the agent writes `/other/dir/b.txt` within 120 seconds
- **THEN** the denied call SHALL have been blocked, and the later call MAY proceed as `yolo-allowed`

#### Scenario: A Deny while the bridge is disconnected is suppressed while YOLO cannot be asked

- **GIVEN** the session's bridge was not connected to the dashboard when the operator denied `/other/dir/a.txt`, and no live YOLO session can answer the retry (the YOLO link is still down)
- **WHEN** the agent writes `/other/dir/b.txt` within 120 seconds
- **THEN** the call SHALL be blocked without a prompt with the reason `recently denied`

#### Scenario: A Deny while the bridge was disconnected is overridable once YOLO is live

- **GIVEN** the session's bridge was not connected when the operator denied `/other/dir/a.txt`, and the bridge has since reconnected to a live, unscoped YOLO session
- **WHEN** the agent writes `/other/dir/b.txt` (grantable, non-sensitive) within 120 seconds
- **THEN** the call MAY proceed as `yolo-allowed`

### Requirement: Some agent-directory paths are asked about even for reads

A read of `<agentDir>/sessions` itself or `<agentDir>/sessions/**` (not the session's own session directory: the directory pi reports through `getSessionDir()` and the folder holding the session's transcript file, which differ on pi ≥ 1.8.0 for a session resumed from outside its default or custom directory), `<agentDir>/models.json`, `<agentDir>/mcp.json` or a `<name>.*` sibling of either SHALL NOT be admitted by any root or grant. `<agentDir>` is each of `~/.pi/agent`, `PI_CODING_AGENT_DIR` (when set) and pi's reported agent directory (`path-gate/index.ts:132`). Such a read SHALL be asked about, marked sensitive wherever it lies, offering only `Allow once` and `Deny`.

#### Scenario: Another project's session transcript is asked about
- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `~/.pi/agent/sessions/--w-other--/2026-10-30_abc.jsonl`
- **THEN** the operator SHALL be asked first, with the location marked sensitive and no always-allow offered

#### Scenario: The sessions directory itself is asked about
- **WHEN** the agent lists or reads the directory `~/.pi/agent/sessions`
- **THEN** the operator SHALL be asked first, with the location marked sensitive and no always-allow offered

#### Scenario: The session's own session directory stays readable
- **WHEN** the agent reads a file inside the session directory of its own session
- **THEN** the tool SHALL run without a prompt

#### Scenario: Provider and MCP configuration is asked about
- **WHEN** the agent reads `~/.pi/agent/models.json` or `~/.pi/agent/mcp.json`
- **THEN** the operator SHALL be asked first, and a denial SHALL block the read

#### Scenario: Other agent-directory reads stay silent
- **WHEN** the agent reads `~/.pi/agent/settings.json` or a loaded skill under `~/.pi/agent/skills/`
- **THEN** the tool SHALL run without a prompt

#### Scenario: Override directory is treated alike
- **GIVEN** `PI_CODING_AGENT_DIR` is `/srv/pi-agent`
- **WHEN** the agent reads `/srv/pi-agent/mcp.json`
- **THEN** the operator SHALL be asked first and the prompt SHALL mark it sensitive

#### Scenario: Both agent directories are covered when they differ
- **GIVEN** `PI_CODING_AGENT_DIR` is `/srv/pi-agent` and pi reports a third agent directory
- **WHEN** the agent reads `~/.pi/agent/mcp.json`, `/srv/pi-agent/mcp.json` or that third directory's `models.json`
- **THEN** the operator SHALL be asked first for each

#### Scenario: A workspace root above the agent directory does not admit it
- **GIVEN** the session's working directory, or its checkout root, is `$HOME` or a dotfiles repository containing `~/.pi/agent`
- **WHEN** the agent reads `~/.pi/agent/sessions/--w-other--/a.jsonl` or `~/.pi/agent/mcp.json`
- **THEN** the operator SHALL be asked first, with the location marked sensitive

#### Scenario: A persisted grant does not admit it
- **GIVEN** the path-grant store holds a directory that contains `/srv/pi-agent`
- **WHEN** the agent reads `/srv/pi-agent/models.json`
- **THEN** the operator SHALL be asked first

#### Scenario: No grant can be created for it
- **WHEN** the operator is asked about `/srv/pi-agent/mcp.json` and the gate computes the offer
- **THEN** the grant subject SHALL be treated as not grantable and no grant admission SHALL be attempted

#### Scenario: A resumed transcript's own folder stays readable
- **GIVEN** pi 1.8.0 resumed `~/.pi/agent/sessions/--w-old--/2026-10-30_abc.jsonl` in a session whose working directory is `/w/repo`, so pi reports `~/.pi/agent/sessions/--w-repo--/` as its session directory
- **WHEN** the agent reads `~/.pi/agent/sessions/--w-old--/2026-10-30_abc.jsonl`
- **THEN** the tool SHALL run without a prompt
