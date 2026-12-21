# ui-plan — add-ticket-boardui

Surfaces → tokens → states for the ticket board (design D13). Tokens only; recipes from root `ui-contract.md`.
Mock code: `_board/` (proposed app, runs inside the real `<EmbeddedApp>`; alias `@ticket-board`).
Data: `_board/jng-cards.json` + `jng-details.json`, converted from the public JNG Jira snapshot
(`~/projects/jira-ticket-blob`, 2026-12-03) by `_board/build-jng-fixture.py` — stand-in for the judo-ng dry-run import.
Mocks: `2026-12-03-ticket-board`, `2026-12-03-ticket-detail`, `2026-12-03-ticket-board-states`.

## Surfaces

| Surface | Host part / recipe | Tokens |
|---|---|---|
| Sidebar entry | `SlotPill` (runtime), glyph `mdiTicketOutline`, accent `purple`, label "Tickets", count + "open" | slot-pill roles (`--tint-purple-bg`, `--accent-purple-text`) |
| Board route | real `<EmbeddedApp projectScope={{type:"tix-tickets"}}>` top bar (Back, folder › Tickets, actions) | host |
| Top-bar context (`HeaderContext`) | pills `rounded-full border px-2 min-h-[32px] max-sm:min-h-[44px] text-[12px]` | branch/uncommitted: `--bg-tertiary`, `--border-secondary`, `--text-primary`; newer: `--severity-info-*`; live off + read errors: `--severity-warning-*` |
| Filter bar | input recipe; facet + Show closed = filter-chip recipe (`aria-pressed`, on = `--severity-info-*` + Check icon) | `--bg-secondary`, `--border-primary` |
| Columns | shared `board-columns` / `board-column` CSS (wrap ≤ 900 px, stack ≤ 540 px); header = category glyph + label + state key + count | `--bg-secondary`, `--border-primary`, `--text-secondary` counts |
| Card | `<a>` (wouter `Link`), OpenSpec-card shape `rounded-[10px] border px-2.5 py-2`; open = selected-card recipe | `--bg-tertiary`, `--border-subtle`, hover `--bg-hover`, open `--accent` + `--accent-soft` |
| Chips | chip recipe `rounded-full px-1.5 py-0.5 text-[11px]` + icon per kind (module puzzle, label tag), max 3 + "+N" | `--bg-secondary`, `--border-subtle`, `--text-secondary` |
| Detail panel | `<aside>` 480 px, `≤ 900 px` covers the board; fields `<dl>` (settings-facts shape); sections = section-heading recipe | `--bg-secondary`, `--border-primary` |
| Commands | `<code>` row + copy button (`aria-label="Copy command: <full command>"`), placeholders italic `--text-secondary` | inset `--bg-tertiary` |
| Markdown | `ui:markdown-content` only | host |
| Notices | `SettingsNotice` (error / warning / info) with remedies + retry | `--severity-*` |
| Status | `SettingsStatusPill` (done = success, in-progress category = info, todo = neutral) | `--severity-*` |
| Empty / no match / not a repo | empty-state recipe (inset panel, title + one sentence) | `--bg-tertiary`, `--border-subtle` |
| Loading | skeleton columns, `aria-busy`, sr-only status | `--bg-tertiary` `animate-pulse motion-reduce:animate-none` |

## States (spec → mock ref)

| Spec scenario | Mock |
|---|---|
| Columns, labels, done window, card content, rank order | `#2026-12-03-ticket-board/1` |
| Shared filter link, several values, case-insensitive text | `#2026-12-03-ticket-board/2` |
| Unknown value kept | `#2026-12-03-ticket-board/3` |
| Show closed (older done + Wont fix last) | `#2026-12-03-ticket-board/4` |
| Long column (939 real To Do cards, ≤ 60 mounted) | `#2026-12-03-ticket-board/5` |
| Wrap ≤ 900 / stack ≤ 540, no page h-scroll | `#2026-12-03-ticket-board/6`, `/7` |
| Deep link, detail sections, Commands | `#2026-12-03-ticket-detail/1` |
| Keyboard open, focus to title | `#2026-12-03-ticket-detail/2` |
| SUPERSEDED 2026-12-16/18 — Commands block pending re-mock (task 1.3): claim for any unassigned ticket (`--backward` + `↩` after `workflow.start`), every other state offered, `↩`, `--reason`/`--of <KEY>`, chips above 4 targets | `#2026-12-03-ticket-detail/3` (and `/1`) |
| Sanitized markdown; LFS path copyable; unsafe scheme plain | `#2026-12-03-ticket-detail/4` |
| Partial show result | `#2026-12-03-ticket-detail/5` |
| Busy + retry; tix_failed + code; tix_missing; timeout; too large | `#2026-12-03-ticket-detail/6`–`/10` |
| Deep link to an unreadable ticket | `#2026-12-03-ticket-detail/11` |
| Phone detail | `#2026-12-03-ticket-detail/12` |
| Count appears after first open; folder without tickets | `#2026-12-03-ticket-board-states/1`–`/3` |
| tickets/ without config.yaml; Not available for this folder | `#2026-12-03-ticket-board-states/4`, `/5` |
| Broken config | `#2026-12-03-ticket-board-states/6` (former frame `/7` "newer format" removed 2026-12-17: no schema versioning, no `formatTooNew`; later frames shifted down by one) |
| Read errors (500 → 200 + "and 300 more"; singular) | `#2026-12-03-ticket-board-states/7`, `/8` |
| Uncommitted keys; live updates off; outside git | `#2026-12-03-ticket-board-states/9`, `/10` |
| First build loading | `#2026-12-03-ticket-board-states/11` |

Not mocked: folder-menu item "Open ticket board" (host `useFolderMenuItem` row, no new UI); live-update arrival
(`ticket_board_changed` over the dashboard socket; covered by e2e F-tasks).

## Findings for implementation

- `SettingsCopyButton` has no accessible-name prop; the spec needs the full command in the name → the mock uses a local
  `CopyCommand`. Implementation: add an `ariaLabel` prop to the runtime button, or keep the local one.
- Pre-existing debt: `<EmbeddedApp>` Back link `text-blue-400` fails 4.5:1 in light (axe `color-contrast`), every embedded app.
- Card fields carry priority as a word only: the board payload has no priority order, so no tint by importance (no project-specific names, D5/D6).
  ACCEPTED 2026-12-08 (`#2026-12-08-ticket-tag-colours`): colour by meaning, still no names in code.
  - Priority: band = position in the active `config.yaml` `priorities` (highest first) split into 4 → `--severity-{error,warning,info,neutral}-*`
    triple + chevron (double-up, up, equal, down) + word. Needs `/board` to return `priorities` (ticket-board-api delta).
  - Status: column header = `SettingsStatusPill` (tone + category glyph + label) + 3 px top rule `--severity-<tone>-border`;
    detail status pill same tone. Tone = `workflow.tones[state]` when the repo opts in (declares it in `tickets/.schema/config.json`;
    decided 2026-12-18, no cross-change request), else category tone (todo neutral, in-progress info, done success).
- ACCEPTED 2026-12-08 (`#2026-12-08-ticket-too-large-partial`): `detail_too_large` shows what it can. Server falls back to
  the format-core files (ticket.md body, relations.md, comments.md; never events.jsonl), capped: description 16,000 characters
  cut at a line break (open ``` fence closed), latest 20 comments of 4,000 characters each; response adds `partial`
  `{description?: {shown,total}, comments: {shown,total}, omitted[]}`. Client: warning `SettingsNotice` FIRST ("too large to show
  everything here", shown / not shown, `tix show <KEY>` copy row), dashed "Description shortened here" marker, "Latest N of M
  comments", "Comment shortened here". Folded into ticket-board-api "Too-large detail is partial", ticket-board-ui "Partial detail", design D2, tasks 3.6, 4.5, 6.51, 7.8.
- ACCEPTED 2026-12-08 (`#2026-12-08-ticket-board-off`): per-folder off switch = the existing Directory Settings › Session
  cards row `pill-ticket-boardui` ("Tickets pill", Global / Show / Hide; plugin display name "Tickets"). Hide → host skips the
  claim → no pill and no "Open ticket board" folder-menu item (registered inside the claim via `useFolderMenuItem`, group
  `open`); deep link → info `SettingsNotice` "The ticket board is off for this folder" + "Open Session cards settings".
  Needs a host seam: plugins cannot read their pill visibility (`usePluginSectionFilter` is client-internal) → export a
  read-only hook from `dashboard-plugin-runtime`. Decided (design D7): keep the generic row text "Pill contributed by Tickets on the directory
  card."; the off notice explains it. Focus mode hides the pill and menu item only; a deep link still renders the board (decided 2026-12-18;
  ACCEPTED 2026-12-18 `#2026-12-18-ticket-board-focus`).
- ACCEPTED 2026-12-08 (`#2026-12-08-ticket-status-filter`): Status facet, first in the filter bar. Options = every
  `workflow.states` entry in configured order (not card values), rendered as the accepted status pills + state key when
  relabelled. Choosing states narrows the board to those columns (configured order); choosing a later `done`-category state
  sets `closed=1` (Show closed visibly on). URL `status=<state>` repeatable; active chip `status: <label>`; unknown value kept
  (zero results). Folded into ticket-board-ui "Filters in the URL" + new "Status filter", design D6, tasks 4.4, 7.4, proposal.

## Decisions

- 2026-12-08, user: **Locate + Locate (phone) accepted.** Shared composition `_board/page.tsx` `TicketDashboardPage`:
  desktop = `@locate/full-site.tsx` `FullSite` (real `SessionList`, every bundled plugin tile, Tickets as a
  `sidebar-folder-section` claim among them; click → board `shell-overlay-route`); phone = `DashboardPage phone`.
  Applies to the Locate frames of `2026-12-03-ticket-board`, `-ticket-detail`, `-ticket-board-states`.
  The numbered frames are still under review, so all three mocks stay `open` (`mock-decide` records whole mocks only).
- 2026-12-08, user: **colour for priority and status accepted** (`#2026-12-08-ticket-tag-colours`, as proposed: 4 priority bands, moderate
  stays info). The board app now renders it by default, so the 2026-12-03 mocks show it too. Follow-ups for the change artifacts:
  `/board` returns `priorities` (ticket-board-api); optional `workflow.tones` as a repo opt-in (superseded 2026-12-18: no request to `add-ticket-common-format`).
- 2026-12-08, user: **too-large partial accepted** (`#2026-12-08-ticket-too-large-partial`, as proposed: caps 16,000 / 20 / 4,000).
- 2026-12-08, user: **`2026-12-03-ticket-detail` accepted** (sections, commands, errors; all 12 frames + Locate).
- 2026-12-08, user: **`2026-12-03-ticket-board-states` accepted** (entry, gates, errors, header states; all 12 frames + Locate).
- 2026-12-08, user: **per-folder off switch accepted** (`#2026-12-08-ticket-board-off`; generic row text kept). Folded into ticket-board-ui "Off per folder", delta session-card-section-visibility, design D7, tasks 2.4, 4.1, 4.8, 7.16, proposal.
- 2026-12-08, user: **`2026-12-03-ticket-board` and the status filter accepted.** All 9 ticket mocks accepted.
