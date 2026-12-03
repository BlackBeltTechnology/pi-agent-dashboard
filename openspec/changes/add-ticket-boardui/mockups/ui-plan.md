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
| Claim only from initial + unassigned; terminal move `--reason` | `#2026-12-03-ticket-detail/3` (and `/1`) |
| Sanitized markdown; LFS path copyable; unsafe scheme plain | `#2026-12-03-ticket-detail/4` |
| Partial show result | `#2026-12-03-ticket-detail/5` |
| Busy + retry; tix_failed + code; tix_missing; timeout; too large | `#2026-12-03-ticket-detail/6`–`/10` |
| Deep link to an unreadable ticket | `#2026-12-03-ticket-detail/11` |
| Phone detail | `#2026-12-03-ticket-detail/12` |
| Count appears after first open; folder without tickets | `#2026-12-03-ticket-board-states/1`–`/3` |
| tickets/ without config.yaml; Not available for this folder | `#2026-12-03-ticket-board-states/4`, `/5` |
| Broken config; newer format banner | `#2026-12-03-ticket-board-states/6`, `/7` |
| Read errors (500 → 200 + "and 300 more"; singular) | `#2026-12-03-ticket-board-states/8`, `/9` |
| Uncommitted keys; live updates off; outside git | `#2026-12-03-ticket-board-states/10`, `/11` |
| First build loading | `#2026-12-03-ticket-board-states/12` |

Not mocked: folder-menu item "Open ticket board" (host `useFolderMenuItem` row, no new UI); live-update arrival
(`ticket_board_changed` over the dashboard socket; covered by e2e F-tasks).

## Findings for implementation

- `SettingsCopyButton` has no accessible-name prop; the spec needs the full command in the name → the mock uses a local
  `CopyCommand`. Implementation: add an `ariaLabel` prop to the runtime button, or keep the local one.
- Pre-existing debt: `<EmbeddedApp>` Back link `text-blue-400` fails 4.5:1 in light (axe `color-contrast`), every embedded app.
- Card fields carry priority as a word only: the board payload has no priority order, so no tint by importance (no project-specific names, D5/D6).
