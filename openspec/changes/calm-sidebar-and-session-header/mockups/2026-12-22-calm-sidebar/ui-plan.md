# UI plan: the Focus mode sidebar, and the chat header

Design Read: product-ui · one developer running many agent sessions · calm, exact · VARIANCE 2 / MOTION 1 / DENSITY 8.
Redesign mode: preserve. Every control keeps its action and `data-testid`; what moves is listed below.

Decided 2026-12-22 (user): version A, "Waiting on you" on top, one-row chat header. Version B (icons, one line) dropped.
Feedback on round 1: "text are not fragmented well". Round 2 groups every fact (rules 6 and 7).
Feedback on round 2: selected-card details are fine, "icons and colors can help to fragment better". Round 3 adds rule 8
and three strengths; picked: coloured icon. Round 4: "the proposal name is not shown" gives rule 9, plus the missing
parts (workspaces, lanes, folder notices, session warnings, phone). Round 5: checkout setup, failed resume, Focus mode,
search with ended and archived sessions, plugin lines.

Changed 2026-12-22 (user): "this new card design be the focus mode design". The whole sidebar below shows only while
Focus mode is on, with every part visible (frame 1). Focus off keeps today's sidebar. The chat header applies in both
modes. "Current" in the frames is Focus off. A saved Focus profile keeps its sparse view (frame 12).

Accepted 2026-12-22, as two changes: `calm-sidebar-and-session-header` (this one) and `declarative-plugin-card-lines`
(plugin and tool lines, frames 3, 4 and 14). Decided while writing them, not drawn in the mock:

- Both card effects are off in the built-in Focus profile and stay on with Focus off.
- How a session was started: tooltip of the status shape, plus a word on the facts line when it is not a plain terminal.
- Two folders with the same name each show the parent folder that differs.
- A known pull request gets a second branch line; the branch line also shows commits behind.
- The folder actions menu stays as it is. A pinned folder keeps its small pin mark, in the secondary text colour.
- The first header row keeps its order, so the Focus button stays under the pointer when the mode switches.
- The branch icon of a folder opens the branch dialog; the name links to the branch page when there is one.
- A change a session works on without being attached to it is named on the row too.
- Phone rows keep the stop control of a running tool.

## Rules

1. One fact, one place. Status, branch and change name each appear once per card.
2. Colour has fixed meanings: status glyphs, one hue per kind of fact (rule 8), link blue for actions, orange text for warnings.
   Text values stay neutral.
3. A box marks the selected session only. Folders are separated by one hairline.
4. Healthy and empty stay quiet. "None yet" and "31,902 symbols" show under More, "37 stale docs" shows always.
5. Detail follows selection. Only the selected session shows its branch, change, tasks, tools, process and tags.
6. Every session row reads in the same order: title, what is happening (one sentence), facts (model, context, cost).
7. Details are lines of icon, value, action in fixed columns (`Line`), the same in folders and cards.
8. One icon and hue per kind: branch blue, OpenSpec purple, tasks green, process yellow, tools and tags neutral. The icon
   always has a tooltip and a screen-reader word, so colour is never the only carrier (WCAG 1.4.1).
9. A session with an attached change always names it: on every row, when selected, under "Waiting on you" and in the chat
   header. The branch is a different fact: the full name when selected, an icon with a tooltip otherwise.
10. A tinted box means the folder cannot go on until you act, or is being set up. Nothing else in the sidebar is one.
11. A plugin brings an icon, words and at most one action per line; the host places them. Plugin icons stay neutral, orange
    marks only what waits for you.

Sources: Nielsen 8 (minimalist design), Nielsen 6 (recognition over recall), Gestalt proximity and alignment,
WCAG 1.4.1 (status = shape and colour), WCAG 2.5.8 (24 px targets).

## Measured, 340 px sidebar, same data (dark)

| | Today | Proposed |
|---|---|---|
| Selected session card | 436 px | 253 px |
| Folder name to its first session | 342 px | 146 px |
| Sidebar top to third folder | 1526 px | 1025 px, "Waiting on you" included |

## Where each control goes

| Today | Proposed |
|---|---|
| Tags row, scope toggle, funnel | one filter panel |
| Add Folder (full-width button) | icon beside the filter |
| Question pill (questions + to review) | "Waiting on you" section: questions, failures, finished but unread. Hidden at zero, five rows then "Show all" |
| Folder path prefix, pin icon | path in the tooltip of the folder name; a small grey pin mark beside it |
| Dirty pill + Commit (both open one dialog) | one `Commit N` button |
| OpenSpec tile | `OpenSpec` line |
| Five plugin tiles | `Tools` line: warnings in words, all five with their actions under More |
| New Session + agent/model chevron, New Worktree | same controls, colour only on the icon |
| CREATE / SESSIONS dividers, folder tab, tint, rails | removed (decoration) |
| Idle count | on collapsed folders (rows show it otherwise) |
| Archive, Exit, actions menu, drag handle | on pointer over, on keyboard focus, always on touch |
| Context bar | small ring and percent on the chat header ring's scale (`ringTier`: orange above 70, red above 90); today the card bar uses 50/80 |
| Attached change (link), OpenSpec badge line | change name and tasks on every row; name (opens the proposal), phase, documents, tasks when selected |
| Worktree pill, git row | icon with the branch in a tooltip; own line with Commit when selected |
| Chat header: Reveal button, tag chips | title menu (Reveal and Edit tags exist there today) |
| Chat header: phase, pi version | change name in the header, phase in its tooltip; pi version in the tooltip of the clock |
| New Workspace button, Add Folder per workspace | header add menu; icon on the workspace heading |
| Workspace box, name, count, menu | one heading line; folded, it shows the counts of its sessions |
| Lane rail, glyph, count, fold | plain heading per lane, same words and glyphs |
| Group-by chip | Folder settings, as today; the lanes themselves show that grouping is on |
| Setup, trust, start-failed banners | one notice recipe: icon, sentence, action; words in the header when folded |
| Unresponsive, below-floor, folder-missing pills | one line of words under the title |
| ACP, device, moved, queue chips | one quiet line under the model |
| Setup running / failed chip, progress bar, log | same notice recipe with a spinner; last log line inside, full log behind "Log", "Retry" on failure |
| Resume-failed box under the card | warning line on the row, with the same dismiss |
| Focus mode | is this design; every part visible, both effects off, only the active folder open |
| Search results | only folders with a match and their matching rows; folder lines and buttons are hidden while searching |
| Archive matches, archived list | one line per archived session: name, end date, restore, delete |
| Hide ended (top and bottom), archived toggle | "5 ended" and "23 archived" side by side under the folder |
| FLOWS box | one line (name, agents done, Abort) and one for an open question (Ask session) |
| Goal, team, automation chips | one line each: icon and words; opens what the chip opens today |
| Phone card: tags, process drawer | stay on the row; a tap opens the session |

## New, needs data work

- The failure reason needs `SessionState.lastError.message`; today only its presence reaches the list.
- The question text comes from the question store (`QuestionRow.preview`), which the list can already read.

## App defects found while mocking (for the change, not fixed here)

- `TagChip` (`tagColor`) uses a fixed palette made for dark: tag text measures 1.2 to 1.6:1 in light theme. The mock uses
  `--tint-*` instead.
- The below-floor warning is wider than a 340 px card and is cut off (frame 9, Current).
- React reports `<li>` nested in `<li>` when folders are inside a workspace.

## New, needs a contract change

- Plugin lines: today a plugin renders its own markup into `session-card-flows` / `session-card-badge`. One look needs a
  declarative line (icon, text, action), like the folder menu items plugins already contribute.

## Not covered by this mock

- The MEMORY section: parked in the app (`shouldRenderMemorySubcard` returns false). If it returns, it is a plugin line.
- The standard sidebar (Focus off), the moment of switching, drag states, hidden sessions, ended-by-page loading: behaviour unchanged.
- Widths other than 340 px and 375 px.
