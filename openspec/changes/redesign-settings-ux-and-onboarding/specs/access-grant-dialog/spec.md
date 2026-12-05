## ADDED Requirements

### Requirement: A filesystem prompt names its project, the file and the session folder

A filesystem or working-directory prompt SHALL be titled "Let pi work in <project>?" when the denied path lies in a project root, else "Let pi work in <folder>?" naming the denied folder. It SHALL say what pi wants to do and to which file, and that it is outside the session's folder, naming that folder. Its verdict buttons SHALL be "Don't allow" and "Allow". Network and CORS prompts keep their existing form.

#### Scenario: Title and body name project, file and session folder

- **GIVEN** a session in `packages/server` reads `packages/shared/src/protocol.ts` in project `~/Projects/Pi-Packages/pi-agent-dashboard`
- **WHEN** the prompt opens
- **THEN** it SHALL be titled "Let pi work in pi-agent-dashboard?" and say that pi wants to read `packages/shared/src/protocol.ts`, outside the folder of this session, `packages/server`

#### Scenario: Answer without a capability is refused

- **WHEN** an answer arrives without the prompt capability issued to that browser
- **THEN** it SHALL be refused and no grant SHALL be recorded

### Requirement: A filesystem prompt offers its answers as plain choices

A filesystem prompt on a held denial SHALL offer three choice cards: "This project" (allow always for the selected rung, showing "<rung> and below."), "Just this once" ("Only this path, only now.", or "Only the N paths listed, only now." for several paths; allow once) and "Stop asking for a while" (see `access-grant-yolo`). On a deferred denial "Just this once" SHALL be absent. Choosing a card grants nothing; only "Allow" applies it. "Don't allow", Esc or closing the dialog SHALL deny.

#### Scenario: Remembered for the project

- **WHEN** the operator keeps "This project" and chooses Allow, and the session later reads another file in that project
- **THEN** no prompt SHALL be raised, because an allow-always grant for the project root was recorded

#### Scenario: Other folders still ask

- **GIVEN** "This project" was allowed for `pi-agent-dashboard`
- **WHEN** the session reads `~/dotfiles/.zshrc`
- **THEN** a prompt SHALL be raised

#### Scenario: Just this once records nothing

- **WHEN** the operator picks "Just this once" and chooses Allow
- **THEN** only the request in hand SHALL proceed and no grant SHALL be recorded

#### Scenario: Picking a card is not an answer

- **WHEN** the operator selects a different card and then closes the dialog
- **THEN** the request SHALL be denied and nothing SHALL be granted

### Requirement: A filesystem prompt says why it appears

A filesystem prompt SHALL offer a collapsed "Why am I seeing this?" disclosure reading: "pi only touches files you have let it use. Anything outside the session's own folder needs a yes. Choosing "This project" once means you won't be asked again for it." It SHALL contain no mechanism word or config key.

#### Scenario: Why opened

- **WHEN** the operator opens "Why am I seeing this?"
- **THEN** the text above SHALL appear and the control SHALL report `aria-expanded="true"`

### Requirement: Answering a joined prompt settles each denial
Answering SHALL settle each joined denial on its own, re-checked against the resulting grant. "Just this once" SHALL apply to the listed subjects only. A joined denial the chosen rung does not cover SHALL be re-prompted as its own prompt.

#### Scenario: Joined prompt lists every subject
- **GIVEN** 3 denials for `src/a.ts`, `src/b.ts` and `docs/c.md` under `pi-agent-dashboard` joined into one prompt
- **WHEN** the prompt renders
- **THEN** it SHALL list all 3 subjects

#### Scenario: Uncovered denial is re-prompted on its own
- **GIVEN** one prompt holding denials for `pi-agent-dashboard/src/a.ts` and `pi-agent-dashboard/docs/b.md`
- **WHEN** the operator selects the rung `pi-agent-dashboard/src` with "This project" and activates **Allow**
- **THEN** `src/a.ts` SHALL be released and `docs/b.md` SHALL open as its own prompt

### Requirement: One filesystem prompt per project root
This is a server change (`packages/server/src/access/pending-grant-registry.ts`, grouping key at :203): the server SHALL group pending FILESYSTEM denials only by (project root, action), so a denial joins the open prompt with the same root and action instead of raising a second dialog. Read and write SHALL be separate prompts; a different root gets its own. The joined prompt SHALL list every joined subject. Joining SHALL NOT widen what an answer grants.

#### Scenario: Denials in one project share one prompt
- **GIVEN** 3 denials for paths under `~/Projects/Pi-Packages/pi-agent-dashboard` arrive within 100 ms
- **WHEN** the prompts render
- **THEN** exactly one prompt SHALL be open, naming `pi-agent-dashboard`

#### Scenario: This project settles the joined denials
- **GIVEN** one prompt holding 3 joined denials under the same project root
- **WHEN** the operator picks "This project" and activates **Allow**
- **THEN** all 3 held requests SHALL be released and re-checked against the new grant
- **AND** no further prompt SHALL open for them

#### Scenario: Different roots get separate prompts
- **GIVEN** a prompt is open for `~/Projects/Pi-Packages/pi-agent-dashboard`
- **WHEN** a denial arrives for a path under `~/code/other-repo`
- **THEN** a separate prompt SHALL open for `other-repo`

#### Scenario: Read and write are separate prompts
- **GIVEN** a read prompt is open for `pi-agent-dashboard`
- **WHEN** a write denial arrives for a path under the same project root
- **THEN** a separate write prompt SHALL open for `pi-agent-dashboard`

#### Scenario: Just this once and deny-memory apply per denial
- **GIVEN** one prompt holding 3 joined read denials
- **WHEN** the operator picks "Just this once" and activates **Allow**
- **THEN** each of the 3 listed requests, and only those, SHALL be allowed once and no grant SHALL be recorded
- **AND** when the operator instead activates "Don't allow", each denial SHALL be denied and remembered on its own as today

#### Scenario: A joined denial outside the chosen rung stays pending
- **GIVEN** one prompt holding denials for `pi-agent-dashboard/src/a.ts` and `pi-agent-dashboard/docs/b.md`
- **WHEN** the operator selects the rung `pi-agent-dashboard/src` with "This project" and activates **Allow**
- **THEN** the `src/a.ts` request SHALL be released
- **AND** the `docs/b.md` denial SHALL stay pending and be re-prompted as its own prompt

## MODIFIED Requirements

### Requirement: The dialog asks for a verdict, and which verdicts exist depends on the settlement mode

When a pending access request raises a prompt, the dashboard SHALL display a
dialog offering:

- on a **held** denial, exactly three answers — allow this request only, allow
  always, and deny;
- on a **deferred** denial, exactly two — allow always and deny. The allow-once
  answer SHALL be absent rather than disabled, because no request is suspended
  for it to release.

The dialog SHALL name the plane, the exact subject, and — for the allow-always
answer — the grant store that answer will write.

On a filesystem or working-directory prompt the allow-always choice ("This
project") SHALL be the preselected card, marked "Recommended", at the default
rung set by the ladder requirement (user decision 2026-12-03). No verdict SHALL
be given by that preselection: the "Allow" button SHALL NOT take initial focus,
and pressing Enter on open SHALL NOT allow. Every other plane SHALL NOT
pre-select, focus-default or emphasise any answer. Dismissing the dialog without
choosing SHALL be equivalent to deny.

#### Scenario: A deferred dialog offers two answers

- **WHEN** a dialog is raised for a deferred-plane denial
- **THEN** it SHALL offer exactly allow-always and deny
- **AND** no allow-once control SHALL be present in the rendered output

#### Scenario: No answer is emphasised

- **WHEN** any dialog is raised
- **THEN** no verdict button SHALL have initial focus and Enter on open SHALL NOT allow
- **AND** on a network or CORS prompt no answer SHALL be pre-selected or visually emphasised over the others

#### Scenario: The subject and its consequence are shown

- **WHEN** a dialog is raised
- **THEN** it SHALL display the plane, the subject, and where an allow-always answer would be persisted

#### Scenario: Dismissal denies

- **WHEN** the operator dismisses the dialog without choosing
- **THEN** the pending request SHALL be denied

#### Scenario: Plane-appropriate copy

- **WHEN** a dialog is raised for a network, CORS, filesystem, or working-directory subject
- **THEN** the subject SHALL be rendered in the form natural to that plane rather than as an opaque string

#### Scenario: This project is preselected on a filesystem prompt

- **WHEN** a held filesystem prompt opens
- **THEN** "This project" SHALL be selected with a "Recommended" pill and nothing SHALL be granted until Allow is chosen

### Requirement: The dialog offers the denied directory's ancestor ladder

When a denial carries offered ancestors, the dialog SHALL let the operator choose
which of them the answer applies to. The default selection SHALL be the project
root when it is one of the offered rungs; with no project root among them, the
denied subject itself SHALL be the default, as today. No rung wider than that
default SHALL be selected for the operator.

The dialog SHALL state, for the currently selected rung, exactly what subtree the
answer admits ("<rung> and below."). Choosing a wider rung SHALL NOT require a
separate confirmation step, but the selected subject SHALL always be visible next
to the answer controls so a widened answer cannot be given without the subject
being on screen.

When a denial offers no ancestors, the dialog SHALL present the subject alone and
SHALL NOT render an empty or disabled ladder.

#### Scenario: The narrowest rung is preselected

- **GIVEN** a denial carrying offered ancestors, none of which is a project root
- **WHEN** the dialog is raised
- **THEN** the denied subject SHALL be the selected rung
- **AND** no wider rung SHALL be selected

#### Scenario: The admitted subtree tracks the selection

- **WHEN** the operator selects a wider rung
- **THEN** the dialog SHALL state that rung as the subject the answer will grant

#### Scenario: Only offered rungs are selectable

- **WHEN** a dialog renders the ladder
- **THEN** it SHALL offer exactly the rungs the denial carried
- **AND** it SHALL provide no way to enter an arbitrary directory

#### Scenario: No ancestors means no ladder

- **WHEN** a denial carries no offered ancestors
- **THEN** the dialog SHALL show the subject alone with no ladder control

#### Scenario: The project root is the default rung

- **GIVEN** a denial for `~/Projects/Pi-Packages/pi-agent-dashboard/packages/shared/src/protocol.ts` whose offered rungs include the project root `~/Projects/Pi-Packages/pi-agent-dashboard`
- **WHEN** the dialog is raised
- **THEN** the project root SHALL be selected and the card SHALL read `~/Projects/Pi-Packages/pi-agent-dashboard and below.`
