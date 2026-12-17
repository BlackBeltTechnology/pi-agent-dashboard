# Design — add-ticket-boardui-two-way-sync (two-way sync layer for `add-ticket-boardui`)

> Companion of [`add-ticket-boardui`](../add-ticket-boardui/design.md) — implemented after it is complete; adds the two-way sync layer only.

## Context

This companion has a design and a [`proposal.md`](proposal.md); no specs or tasks yet. It is not a standalone change: [`add-ticket-boardui`](../add-ticket-boardui/design.md) (specs `session-card-section-visibility`, `ticket-board-api`, `ticket-board-ui`; source design [`docs/ticket-boardui.md`](../../../docs/ticket-boardui.md)) owns the complete local board, including the free GitHub-status workflow (its D1/D5, "Decided 2026-12-16"). This companion is implemented after that change is complete and shipped, as an additive layer on top of it. It lists only what the board needs because tickets are two-way synced with GitHub Issues. The base change is not edited; where sync needs base behaviour to differ, the rule is stated here as a sync-layer rule and listed under "Base interaction points".

Scenario (shared decisions S1–S10, see the sibling companions): `tickets/` in git stays the system of record (S1); a sync tool connects it hub-and-spoke to GitHub Issues (push + pull) and imports Jira JNG once, frozen at the import (S2). Hub keys follow GitHub numbers (S3). The hub workflow carries the GitHub statuses (S4); comments can be deleted via tombstones (S5); sync settings live outside `tickets/` (S6); version handling uses `requires` + feature classes (S7); there is no sync runner: users run `tix pull` (GitHub → any branch, user-resolved conflicts) and `tix push` (default branch → GitHub, run by whoever merges); the merge base per field is the newest pulled `src: github` event in `events.jsonl`, echoes of pushes included, so there is no sync ref or trailer (S8); attachments stay on Gitea (S9); the sync actor has a standing exemption (S10).

The board is a **reader of the hub**. Almost everything in the two-way design reaches it as different file content (pulled events, shrunk comment lists) or as a new header datum. The sync layer's own additions are small: the outdated-tool banner (S7), remote links and a "last synced" indicator.

Siblings: `add-ticket-common-format-two-way-sync` (format: tombstone op, features, `requires`), `ticket-handler-cli-two-way-sync` (`tix pull`/`tix push`, `claim`, `move`, rename), `add-ticket-handling-tool-two-way-sync` (search), judo-ng `sync-github-issues`.

## Goals / Non-Goals

**Goals:**
- Board stays read-only and never starts, requests or simulates a sync.
- Pulled moves and closures land in the base workflow's columns with no board change.
- The user can see how fresh the hub is relative to the remote ("last synced") and jump to the GitHub issue.
- An outdated dashboard says so (S7 wording) and still shows every ticket it can.
- Sync bursts (pulled commits, renames) keep the base live-update behaviour.

**Non-Goals:**
- A "sync now" button, running `tix pull`/`tix push` from the UI, or any call to the GitHub/Jira API from the plugin.
- Reading GitHub repository boards or Projects v2 (G5, G6) through the API; embedding them.
- Per-repo format-core versions inside the dashboard (S7 open question 2: warn only).
- Writing anything on the user's behalf; changes to `tix` (owned by `ticket-handler-cli-two-way-sync`).
- Any change to the base's local cycle (columns, tones, offered commands, filters).

## Decisions

### D1 — Board never triggers or hosts sync
No sync button and no auto-sync. The server still spawns only `tix show` and `tix --version`, holds no `tickets/.lock`, and makes no network call to GitHub or Jira. The "Commands" block may show copyable `tix pull` / `tix push` lines (text only, like the other commands), never run them; they are folder-level, so they sit under the ticket commands, not per target.
Rationale: pull and push are user actions that can end in a merge the user must resolve (S8); a UI trigger would make the dashboard a writer to the remote and to the working tree. Remote changes reach the board only as git commits (pull merges), never as writes by the plugin.
Applies: S1, S2, S8. Facts: G7 (rate limits are the sync's budget, not the board's).

### D2 — Pulled moves and closures in the base workflow
Columns, tones and offered commands are the base's (free GitHub-status workflow); sync adds no board change to them. What the sync layer adds:
- Sync maps only to hub states (it matches GitHub names through `workflow.labels`), so a remote edit cannot create a card-less ticket. A status outside `workflow.states` (a hub config edited behind history, a retired `tested`/`blocked` still on a ticket) stays a diagnostic, as in the base.
- Closed window: `resolved` is the date of the move into a done state. Pulled closures must carry the GitHub event time as the event `at`, not sync time (G14: clients cannot backdate GitHub's timeline, but the hub event can carry it). That rule belongs to `ticket-handler-cli-two-way-sync`; the board only requires `resolved` to be populated for pulled done tickets, otherwise they count as older and hide behind `closed=1`.
- The Commands block describes what a *local* `tix move`/`tix claim` accepts. Remote status changes bypass the hub (G5) and arrive as pulled moves, which may be backward; a backward move is only a `tix` warning (`move-backward`), never a rejection, so pulled moves always land and the board just shows the new column.
- GitHub's auto-moves (assign → Todo) mean a claimed `backlog` ticket can land in `todo` remotely while `tix claim` moves it to `workflow.start` locally; the next pull merge decides the column (Risks "Auto-moves flip columns").
Applies: S4. Facts: G5, G14.

### D3 — GitHub issue link in the detail panel
The detail shows "GitHub #N" linking to the issue and, when configured, the Jira key linking to the frozen JNG issue for imported tickets. N is derived from the key (S3: `JNG-<N>` ↔ `#N`); no per-ticket external-id field exists, and `config.yaml` has no sync section (S6), so the board needs the repository. Source, in order: (1) the clone-local `git config tix.github.repo` written by `tix init --sync-repo` (read-only, no fetch); (2) a dashboard-side folder setting "issue URL template" (not in `tickets/`); (3) neither → no link. The URL is built only from an `https://` base with a validated host/path, then rendered under the base safe-link rule (`http:`/`https:` only). Jira link: a plain https text of the frozen JNG URL, only for tickets with `src: jira` events (JNG is publicly readable, J5; the freeze keeps it up).
A provisional key (D8) has no link. Gitea attachment paths stay copyable text; GitHub shows only links for them (S9, G11), so nothing changes in the board's attachment handling.
The API gains `links: {github?: string, jira?: string}` on `/ticket` (and optionally a boolean on cards for a chip, not needed in v1).
Applies: S3, S6, S9. Facts: G11, J5.

### D4 — "Last synced" header datum
`/header` returns `lastSync?: {at, repo?, changedSince: N}` read from the tree only, no git history walk, no fetch: `at` = the newest remote `ts` among `src: github` events of the checked-out tree (**changes a base invariant**: the base never reads or folds `events.jsonl` — base D2, "Events are not read" — so this layer must add an event read to the index and its own performance budget for ~6,300 logs; open, see Open Question 10); `repo` from the clone-local `git config tix.github.repo` (D3); `changedSince` = tickets whose folded mapped value differs from their sync base (format core helper over the same events, `ticket-handler-cli-two-way-sync` D4): a proxy for "hub changes not yet pushed", reported as "N tickets changed since the last sync". No `src: github` event → field omitted (folder never synced). Without git, `lastSync` is omitted with the other git fields.
The datum is a contract with the format (pulled events carry `src` and remote `ts`), not with a commit trailer, so it survives squash and rebase merges. The board cannot tell whether GitHub has newer changes (no remote call); `tix status` does.
Header per-branch caveat: hub state is per branch while GitHub's is global and instant (G14); pulls may be merged into any branch, pushes only go from develop (S8). The header shows last-sync of the checked-out `HEAD`, and the base "default branch has newer ticket commits" flag already covers a branch that lacks newer sync commits.
Applies: S6, S8. Facts: G14.

### D5 — Live updates with sync bursts
Pulled changes land in other clones as commits through `git pull`/merge; in the clone that ran `tix pull` they are `tix` writes under the lock, followed by the user's merge commit. The base live-update rules (≤ 200 dirty keys → partial refetch; more → `keys:"*"` rebuild; flushes at most every 750 ms) handle them; first sync catch-up, a long-idle clone and the initial 6.3k import take the rebuild path. Decisions:
- Keep the base 200-key threshold and 750 ms flush; a burst gives several broadcasts, accepted.
- `tix pull` writes through the normal `tix` lock and atomic-write conventions, which the board already respects; a large pull in the local clone is a burst like any other.
- Variant B (D8): a rename is a removed key plus a new key within one burst; `removedKeys` already covers it. Open detail panel on the removed key shows a "renamed to JNG-N" hint when the broadcast contains both (best effort: the board cannot link old→new, so the hint is "this ticket was removed or renamed; reload the board").
- Latency between a GitHub edit and the card is "until someone runs `tix pull` and the merge reaches this clone", not 1 s. The 1 s budget is unchanged but starts at the file change. The "last synced" indicator (D4) is how the user sees the cadence.
- Echo: the board sees both a local `tix move` and its later sync push result as the same status; nothing flickers because the push changes GitHub, not the hub. The push's echo comes back on the next pull as a no-op `src: github` event: the card does not move and the history collapses it (CLI open question 6). G5's auto-moves (assign → Todo, linked PR → In progress/In review) do come back as pulled `src: github` moves and the card jumps column after the next pull merge: expected, documented in the risks.
Applies: S8. Facts: G5.

### D6 — Deleted comments and sync-origin history (S5)
`comments.md` is the derived rendering of non-tombstoned comments, so list and detail panel need no change: the `count` in the card shrinks, the comment section hides at 0, and the partial-detail fallback (reads `comments.md`) never sees deleted text. What the sync layer adds is in history, which comes from `tix show`: it will include the tombstone event (new op, `ticket-handler-cli-two-way-sync` / format companion). The panel's recogniser renders a deleted comment as one line "comment removed" with the actor and time, never the content, and any event op it does not recognise as a generic escaped line (op name + actor) so a new op cannot break rendering. Events with `src` show a small "via GitHub"/"via Jira" tag (optional if `show@1` returns `src`).
Comment edits remain an open question in S5: if edits are allowed, the panel would render the edited text only; no board change beyond that.
Applies: S5, S10. Facts: G14 (comments editable/deletable on GitHub).

### D7 — Outdated tools: levels, banner, supported tickets still shown (S7)
The base reads no schema version and has no newer-format banner (`formatTooNew` removed 2026-12-17; base design "Decided 2026-12-17"); its only no-cards rule is a `config.yaml` failing the repo config schema (base "Config errors"). When the sync layer is in use, the board adds the D4 behaviour matrix of Round 5, using `requires.ticket-cycle` against the bundled format core version and `features:` classes in `config.yaml`. The board is a reader, so the "writer" columns never apply to it. `/board` adds `outdated?: {required: ">=X", level: "notice"|"warn"|"error", unknownFeatures: [name…], leftOut: N}`, a new optional field. `requires` and `features` must be declared by the repo config schema (template from `add-ticket-common-format-two-way-sync`); undeclared, the base strict-schema rule makes them a `configError`.

| Situation (reader) | Level | Banner / behaviour |
|---|---|---|
| bundled ≥ `requires`, or no unknown features | none | normal |
| bundled < `requires`, unknown features all `compat` | notice | one-line "newer ticket-cycle required (X); update the dashboard"; all tickets shown |
| any unknown `ro` feature | warn | "tools outdated, some tickets may not show correctly; update to ≥ X"; all supported tickets shown |
| any unknown `incompat` feature | error | "tools outdated, tickets cannot be shown correctly; update to ≥ X"; supported tickets still listed (see below) |
| a ticket file at a schema version the core lacks | per D3 of S7: that ticket left out | banner names the count (`leftOut`) |
| `config.yaml` at a schema version the core lacks (tree-wide bump; last resort, S7) | error | no cards: the workflow cannot be trusted |

Config precedence under the sync layer (the base reads no schema version, base design "Decided 2026-12-17"): unparseable YAML → `configError`; repo config schema missing/invalid or `config.yaml` failing it → `configError`, no cards (`requires` and `features` are valid only when the repo config schema declares them; no sync key exists, S6); unknown features → banner level by class, cards shown; unknown ticket schema → ticket left out.
The deliberate choice for `incompat`: the Round 5 matrix says an old reader reports the Round 4 error. The board shows that error banner (red, top of the board) **and** still lists every ticket whose files validate at a known schema and does not use the unknown feature, instead of an empty board (task decision). Reason: `config@1` stays valid under `features:` (S7), the board only shows validated frontmatter, and an empty board hides tickets that are fine; a feature that changes how a *supported* ticket reads cannot be excluded by the board, so the banner says "cannot be shown correctly" and the UI marks the card list as possibly incomplete. This diverges from the matrix and is an open question.
The banner always names the required version and the update action ("update dashboard", the dashboard's existing update path; no per-repo core, S7 open question 2). Announced once per change of state, like the base banner. `ticket_search` shows the matching message as a non-error result (owned by `add-ticket-handling-tool-two-way-sync`). `diagnostics` stay separate: they list unreadable tickets, not outdated-tool omissions. The bundled `tix` must support the S7 reader behaviour so the banner and `tix show` agree.
Applies: S7. Facts: none from GitHub; this is hub-internal (schema versions never reach GitHub).

### D8 — Provisional keys (only if S3 variant B is chosen)
Under variant B, folders with a provisional key exist until the first push renames them to `JNG-<N>`. This is an `incompat` feature (`provisional-keys`, S7), so an outdated dashboard shows the D7 error; an up-to-date one:
- accepts the provisional pattern in the key regex of `/ticket` and in the index scan;
- flags the card `provisional` and shows a "not pushed yet" chip instead of a GitHub link (D3);
- treats a rename as removed + new key (D5).
Under variant A nothing is added (the key exists once GitHub returns it). Task impact exists only for B.
Applies: S3, S7.

### D9 — Relation to GitHub repository boards and Projects
GitHub's repository boards (G5, preview) and Projects v2 (G6) are views of the *remote* issue set. The hub board is a view of the *hub*: it works offline, shows tickets before they are pushed (and provisional ones), keeps hub-only fields (`rank`, `referenced_modules`, modules/labels chips) and states imported from Jira, and reads from local files in about 1 s. The two are alternative views, not integrated:
- With S4 the hub columns equal GitHub's status set 1:1 (G5), so a repository board and the hub board show comparable columns; their order and WIP are independent.
- `rank` ordering has no issue-level equivalent (only Projects item position, G6) and Projects has no Actions trigger for item changes (G6), so ordering is never synced; hub order stays hub-only.
- No Projects v2 integration in the plugin: it would need a token with `project` scope and a poll, i.e. the rejected "GitHub as record" design.
- The detail panel's GitHub link (D3) is the bridge for editing natively on GitHub.
Applies: S1. Facts: G5, G6.

### D10 — Mockup loop
Mock the sync-layer UI with the `frontend-mockup-loop-dashboard` skill on top of the base mocks: the three-level outdated banner (D7) in light/dark and 375/768/1440; the header "last synced / N changed since" (D4); the detail GitHub link, "comment removed" history line and `src` tag (D3, D6); the provisional chip under variant B (D8).

## Base interaction points

Base requirements (by title, in `add-ticket-boardui`) the sync layer builds on or overrides while it is in use. The base text is not edited. Status feeds the shipping Open Question: **additive** = new fields/behaviour, base behaviour unchanged; **override** = base behaviour differs under the sync layer.

| Base spec | Base requirement | Sync-layer rule | Status |
|---|---|---|---|
| ticket-board-api | The server never changes tickets | Also never spawns `tix pull`/`tix push`, no network call to GitHub/Jira (D1). | additive |
| ticket-board-api | Board list from frontmatter | Statuses outside `workflow.states` stay diagnostics (D2); variant B: index scan accepts provisional keys (D8). | additive (B: override, widens key pattern) |
| ticket-board-api | Card fields | Optional `provisional` flag, variant B only; remote link stays detail-only (D3, D8). | additive |
| ticket-board-api | Partial refetch by key | `removedKeys` also carries sync renames, variant B (D5). | additive |
| ticket-board-api | Config errors | `requires`/`features` admitted when the repo config schema declares them; unknown features → banner level, cards shown; a config failing the repo schema stays the only "no cards" case (D7). | override |
| ticket-board-api | Ticket detail through `tix show` | `links` on `/ticket` (D3); tombstone recogniser, `src` tag, generic line for unknown ops (D6); variant B: key regex admits provisional keys (D8). | additive (B: override, widens key regex) |
| ticket-board-api | Live updates | Sync arrives as pulled commits; renames as removed + new keys; latency = until a `tix pull` merge reaches the clone (D5). | additive |
| ticket-board-api | Full rebuild on broad changes | Catch-up pulls above 200 keys take the rebuild path; several broadcasts per burst accepted (D5). | additive |
| ticket-board-api | Outdated format is announced (new) | `outdated {required, level, unknownFeatures, leftOut}`, new optional field (base has no `formatTooNew`); three levels; supported tickets still shown (D7). | additive (new requirement) |
| ticket-board-api | Git header state | `lastSync` + `changedSince` from pulled `src: github` events; repo from clone-local git config (D4). | override (base never reads `events.jsonl`; adds an event read + budget, OQ 10) |
| ticket-board-api | Git header without git | `lastSync` omitted with the other git fields (D4). | additive |
| ticket-board-ui | Closed tickets window | Relies on `resolved` = GitHub event time for pulled closures, set by `tix pull` (D2). | additive (CLI dependency) |
| ticket-board-ui | Read-only interaction | No sync button; `tix pull`/`tix push` only as copyable text (D1). | additive |
| ticket-board-ui | Offered commands follow the workflow | Base rules unchanged; optional folder-level `tix pull`/`tix push` lines under the ticket commands (D1, D2). | additive |
| ticket-board-ui | Detail panel | GitHub (and frozen-JNG) link, "comment removed" line, `src` tag, provisional note (D3, D6, D8). | additive |
| ticket-board-ui | Safe links | Remote links render through it; base must be `https` (D3). | additive |
| ticket-board-ui | Outdated format banner (new) | Three levels with the S7 wording; names required version; update-dashboard action; supported tickets still listed (D7). | additive (new requirement) |
| ticket-board-ui | Git header | "Last synced <time> · N tickets changed since" indicator (D4). | additive |

Design-level points (base `design.md`): D5 config precedence (replaced under the sync layer by D7's list); D10 bundled `tix` (must carry the S7 reader behaviour, D7); D11 security (link base and variant-B key regex, D3/D8). Columns, tones, offered commands and claim rules are base content and unchanged.

## Remote losses

What the hub board shows but GitHub cannot round-trip (nothing the board does is lost; this is what a GitHub user will not see):
- `rank` ordering within a column: no issue-level equivalent (G6 Projects position only). Hub-only.
- Hub states beyond GitHub's seven (a retained hub-only `tested`/`blocked`): pushed as Done/In progress plus label (S4); the hub board shows more granularity than GitHub boards.
- Six hub priorities vs GitHub's Priority field options (G4): granularity may degrade on the remote; the board uses hub priorities.
- `referenced_modules`, module and label chips: labels sync partly (G17); modules are hub conventions.
- Attachments: GitHub receives Gitea links only; login-protected images do not render inline (G11, S9).
- Imported Jira data: Jira ADF content was flattened to markdown by the one-time import (J8); statuses `To Be Revised`/`TESTED`/`Blocked` fold to hub states plus labels (D2 map in `sync-github-issues`). The board displays the folded result; the original Jira status is not shown.
- Deleted comments: removed on GitHub → removed in hub (S5); the board shows a "comment removed" history line only if the hub keeps the tombstone event; GitHub keeps no trace of hub-side history.

## Risks / Trade-offs

- **[Stale view]** → The board shows the hub, which lags GitHub until someone runs `tix pull` and the merge reaches this clone. Mitigation: "last synced" (D4), `tix`'s `pull-stale` warning, base "default branch newer" flag.
- **[Pulled-event dependency]** → `lastSync` depends on pulled `src: github` events (format contract) and the link base on the clone-local `git config tix.github.repo`; without them the datum or link is silently absent.
- **[Auto-moves flip columns]** → GitHub moves issues itself (assign → Todo, linked PR → In progress / In review, G5); the card jumps after the next pull merge with no local action. Documented, not mitigated.
- **[Offered commands do not bind the remote]** → `↩` marks and `--reason`/`--of` placeholders reflect local `tix` warnings only (G5); remote edits bypass them and arrive as pulled moves.
- **[Incompat shows partial cards]** → D7 shows supported tickets under the red banner; a feature altering how supported tickets read could mislead. The banner says "cannot be shown correctly" and the list is marked incomplete.
- **[Sync burst cost]** → Catch-up pulls rebuild the index (≤ 750 ms flush per broadcast); initial 6.3k-ticket pull is one rebuild, within the base budget.
- **[Link base from git config]** → A mistaken clone-local setting could point the link elsewhere; the base must be `https` and renders as an ordinary external link. Residual risk accepted; setting-only alternative is an open question.

## Migration Plan

Order: (1) `add-ticket-boardui` complete and shipped; (2) `add-ticket-common-format-two-way-sync` and `ticket-handler-cli-two-way-sync` land (tombstone op, features/`requires`, pulled-event sync base, `show@1` additions); (3) this change, as an additive layer on the shipped board; (4) judo-ng `sync-github-issues` migrates the data and creates the sync repo after a dashboard release that contains the new banner is installed; from then on users pull and push. No data migration in the board; rollback = base board behaviour with the base banner. How the override points ship (compatibility, versioning) is Open Question 9.

## Open Questions

1. Source of the GitHub link base: clone-local git config only, dashboard folder setting only, or both (D3/D4)?
2. `incompat` unknown feature: show supported tickets under the error banner (this design) or no cards (strict Round 5 matrix) (D7)?
3. ~~Transitions: fully connected, or local-strict with pulled moves exempt (S4)?~~ Decided 2026-12-16 in the base: free workflow, no transition graph, backward moves warned and marked `↩`.
4. S3 variant A vs B: decides whether D8 and the `provisional` card flag exist.
5. ~~Trailer name and format~~ **Obsolete:** no sync trailer; `lastSync` comes from pulled events (D4).
6. Does "N tickets changed since the last sync" (D4) suffice, or must unsynced mean "differs from the remote", which the board cannot know offline?
7. Comment edits (S5 open): shown as the edited text only, or with an "edited" marker?
8. S7 Q2: should the dashboard load the repo's required format core instead of only warning?
9. Shipping: how does the layer ship on top of the shipped base — compatibility and versioning of the new `outdated` field and banner and of the override points ("Config errors" precedence, variant-B key regex)? E.g. a versioned route/plugin release. Undecided.
10. Event reading: `lastSync`/`changedSince` need `src: github` events, but the base board never reads `events.jsonl` (base D2, Risks "Derived state trusted"). Options: committed derived keys from `tix pull` (no event read), a capped tail read per folder, or a full fold with a new budget. Undecided.
