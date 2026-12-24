# Test Plan — add-chat-prompt-rail

Stage: design   Generated: 2026-12-24

Requirement names are shortened from `specs/chat-prompt-rail/spec.md`. "Choosing jumps" also covers the `token-stats-bar` delta.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| E1 | Loaded prompts | EP | L1 | automated | rows: 12 user rows mixed with replies, reasoning and tool rows | derive entries | 12 prompt entries in row order; no entry for other rows |
| E2 | Loaded prompts | EP | L1 | automated | user row with no `turnIndex`, plus a second user row in the same turn | derive entries | 2 entries |
| E3 | Loaded prompts | BVA | L1 | automated | 2 user rows with the same id `msg-0` and different timestamps | derive entries | 2 entries with different keys |
| E4 | Loaded prompts | BVA | L1 | automated | track 395px high, 5px minimum spacing; 80 entries, then 81 | group marks | 80 marks for 80 entries; 80 marks for 81 entries, each entry mapped to one mark |
| E5 | Loaded prompts | BVA | L1 | automated | 12 entries, track 0 to 110px | pointer at -5, 0, 54, 110 and 200px | entry index 0, 0, 5, 11, 11 |
| E6 | Previews | decision-table | L1 | automated | skill prompt with args; image-only prompt; prompt with no reply; turn followed by a `compact-*` row | build preview | skill name and args without the body; image label; no reply line; the real reply, not `Session compacted` |
| E7 | Previews | decision-table | L1 | automated | prompt A, reply, gap row, reply X, prompt B; gap once loadable and once `twoSidedTerminus` | build preview of A | never contains X; a gap entry exists only in the loadable case |
| E8 | Current position | decision-table | L1 | automated | 3 prompts; positions: inside a long reply of prompt 2, before the first prompt, at the end, between a gap and the next prompt, at the end with a gap after the last prompt | resolve current prompt | prompt 2; none; prompt 3; none; none |
| E9 | Current position | BVA | L1 | automated | prompt 2 chosen, jump ended 40px from the viewport top | prompt 2 at 42px, then 43px, with the end of the chat in view | current is prompt 2, then the last prompt |
| E10 | Where it helps | BVA | L1 | automated | `promptRail` set, desktop, 2 prompts, pane 480x240; then width 479; height 239; 1 prompt; mobile; prop absent | render | rail and gutter only in the first case; otherwise no rail and unchanged padding |
| E11 | Where it helps | state-transition | L1 | automated | pane 490px wide | 2nd prompt arrives and the gutter appears | rail stays shown over 10 observer callbacks (no toggling) |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|---|---|---|---|---|---|---|---|
| P1 | Does not slow | comparison | L3 | automated | 120 prompts, scripted scroll from end to start | transcript commits with the rail on <= commits with the rail off | one full scroll, 3 runs each |
| P2 | Does not slow | invariant | L1 | automated | 120 prompts, position unchanged | 200 streamed chunks cause 0 renders of the marks | 200 chunks |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|---|---|---|---|---|---|---|---|
| F1 | Keyboard and AT | state-transition | L1 | automated | 12 prompts, current is prompt 4 | focus by keyboard, Down, End, Home, Enter | preview opens on focus; active option 4, 5, 12, 1; jump called once with prompt 1 |
| F2 | Keyboard and AT | EP | L1 | automated | 12 prompts | click event dispatched on the 3rd `role=option` with clientY 0 | jump called with prompt 3 |
| F3 | Keyboard and AT | EP | L1 | automated | 12 prompts and one gap | query roles | one tab stop for the listbox with 13 options, each with an accessible name and no text content; at most one `aria-selected` |
| F4 | Previews | state-transition | L3 | automated | session with 12 prompts, pointer on the marks | move onto the preview, wait 500ms, then leave both | preview still open after 500ms; closed after leaving |
| F5 | Previews | decision-table | L1 | automated | open hover preview, focus in an empty composer; then the same with a dialog open | Escape | preview closes; with a dialog, the dialog closes first and the next Escape closes the preview |
| F6 | Choosing jumps | state-transition | L3 | automated | session with 12 prompts and a change summary above prompt 3, prompt 3 not mounted | jump to prompt 3 | top of the prompt 3 bubble is 0 to 24px below the scroller top |
| F7 | Choosing jumps | state-convergence | L3 | automated | reply streaming, 3 short last prompts | press previous twice, let the reply grow by 500px | third prompt from the end is current; `scrollTop` unchanged within 2px; scroll-to-bottom button visible |
| F8 | Choosing jumps | state-transition | L1 | automated | scroll-to-top still running (`ascendingRef` set) | `scrollToTurn(5)` then a size change | no later scroll to offset 0; final target is turn 5 |
| F9 | Choosing jumps | state-transition | L1 | automated | jump in progress at frame 3 | session switch; wheel; scroll key; pointer-down on the scroller (one case each) | no scroll write after the event |
| F10 | Choosing jumps | state-convergence | L3 | automated | end-only window, load requested, then prompt 4 chosen before the response | older messages arrive | prompt 4 keeps its viewport position within 2px after 20 frames |
| F11 | Choosing jumps | state-convergence | L3 | automated | end-only window | jump to the first loaded prompt, wait 2s | 0 history requests sent |
| F12 | Missing messages | state-transition | L3 | automated | default window with a gap in the middle | activate the break | `history-gap-load` is in the viewport; 0 history requests sent |
| F13 | Missing messages | state-transition | L3 | automated | same session | load through the transcript's control until exhausted | new marks appear next to the break in chat order; no break when nothing more can load |
| F14 | Current position | state-transition | L3 | automated | 12 prompts | choose prompt 2, then scroll-to-bottom; separately, drag the scrollbar | last prompt current; the choice is released |
| F15 | Keyboard and AT | EP | L3 | automated | 12 prompts, rail shown | select all, copy | clipboard contains prompt 1 text exactly once |
| F16 | Does not slow | EP | L3 | automated | pointer over the rail, chat scrolled to the middle | wheel by 300px | transcript `scrollTop` changes by 300px within 2px |
| F17 | Keyboard and AT | EP | L3 | automated | `prefers-reduced-motion: reduce` | hover a mark | computed `transition-duration` of the marks is 0s |
| F18 | Keyboard and AT | EP | L3 | automated | Base dark and Base light | read computed colours and boxes | marks at least 3:1 against the chat background; previous / next at least 24x24px; current mark longer than its neighbours |
| F19 | Look | visual | — | manual-only | rail in dark, light and one other palette | a person compares it with the accepted mock | [judgment: matches the mock and feels calm while scrolling] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| X1 | Missing messages | fault-injection (abort) | L3 | automated | history load answers with an error | activate the break after the failure | `history-gap-retry` is in the viewport and still works |
| X2 | Choosing jumps | fault-injection (delay) | L1 | automated | target row never reports a stable size | jump to it | loop ends after 20 frames; no further writes |

## Coverage summary

- Requirements covered: 8/8, plus the `token-stats-bar` delta
- Scenarios by class: edge 11 · perf 2 · frontend 19 · error 2
- Scenarios by level: L1 19 · L2 0 · L3 14
- Scenarios by disposition: automated 33 · manual-only 1

## New infra needed

- none
