# Design

## Context

See proposal.md for the motivation and `mockups/2026-12-22-calm-sidebar/ui-plan.md` for where each control goes.

What shapes the approach:

- `SessionCard.tsx` holds logic and both layouts: the phone branch returns early at `packages/client/src/components/session/SessionCard.tsx:1239`, the desktop card starts at `SessionCard.tsx:1385`. Its dialogs render inside the card (`SessionCard.tsx:1781`), and plugins keep dialogs inside their folder sections, so replacing what surrounds them closes an open dialog.
- Folders are drawn by `renderGroup`, a closure inside `SessionList` (`SessionList.tsx:2050`) that mixes computed values and markup.
- `SessionList` already reads the Focus state (`SessionList.tsx:742`). The server sends it before the sessions, on every connect (`packages/server/src/pairing/browser-gateway.ts:2025`).
- `--status-*` are set twice: in `index.css` and, inline for every theme, by `statusVars` in `packages/client/src/lib/theme/themes.ts:63`.
- The built-in profile hides 14 core ids (`packages/shared/src/card-sections.ts:62`) and every plugin id, by one rule for id prefixes and one for sections a plugin declares (`defaultFocusValue`).
- `SessionList` gets only the ids of failed sessions. `App.tsx:2215` builds `errorSessionIds` from `state.lastError` and drops the message.
- `GroupGitInfo` seeds a folder's git status from any session in the group, worktree sessions included (`SessionCard.tsx:619`).
- Settings › Session cards previews the real `SessionList` (`settings/pages/SessionCardsPreview.tsx:104`) and outlines the part a setting controls through `data-card-part`.
- `SidebarSessionList` skips a render while the contents of all props are equal, and the list ticks every 5 seconds for its time labels. New props must follow its rules: maps compared by content, no handler called during render.
- The entry chunk is close to its gzip cap (`packages/client/src/__tests__/mdi-chunk-size.test.ts`).
- The welcome tutorial and the docs capture find parts by `data-tour` ids (`packages/welcome/src/tour-anchors.ts:23`).

## Goals / Non-Goals

**Goals:**

- With Focus off, the sidebar renders the same markup as before; its existing tests pass unedited.
- Both designs share all logic. Only views exist twice.
- Every existing test id, `data-card-part` and `data-tour` id stays on the element that does the job in the Focus design.

**Non-Goals:**

- Restyling or repairing the standard sidebar, except the two colour fixes.
- Changing how plugins contribute to the sidebar (`declarative-plugin-card-lines`).
- Changing menu items, drag rules, grouping logic, or any server message.

## Decisions

**D1. One owner, two views (durable).**
Context: a session needs the same menu, dialogs, rename, archive and drag logic in both designs.
Choice: `SessionCard` stays the exported component and keeps all state, handlers and dialogs. The dialog that asks to replace an attached change becomes a component of its own; `SessionOpenSpecActions` renders it as before (the OpenSpec board and its tests rely on that), and the Focus row renders it itself. `SessionCard` renders one of two views: today's markup, moved unchanged into `StandardCardView`, or `FocusSessionRow`. `SessionList` does the same for folders: the values `renderGroup` computes move into a pure `folderGroupModel`, used by today's markup and by `FocusFolderSection`. Drag contexts, scrolling, search and filter state stay in `SessionList`, above both.
Rejected: a second list component for Focus, because it would copy the logic; styling the standard card with CSS only, because order, wording and structure differ.

**D2. One `FactLine` component (durable).**
Context: branch, OpenSpec, tasks, process and tags lines appear in folders and rows, and the follow-up change needs plugins to fill the same shape.
Choice: one component, `FactLine({ kind, value, action, more })`, in `packages/dashboard-plugin-runtime`, with a fixed table of kinds (icon, hue, word). Core uses it now; the follow-up exposes it to plugins as data.
Rejected: a client-only component, because plugin packages cannot import from the client and it would have to move within weeks; per-section markup, because that is how seven looks came to exist.

**D3. The sentence is a pure function.** `sessionSentence(session, flags)` returns `{ kind, text }`. The row, "Waiting on you" and the tests use the same function, so the precedence lives in one place. It also returns the shape, so shape and words cannot disagree; the Focus folder counts and status lanes use it too. The standard counts keep `deriveStatusShape`, where an old error outranks a running retry. The standard card keeps `activityContent` (`SessionCard.tsx:116`), whose wording and order differ and are pinned by its tests.

**D4. Errors reach the list with text and time.** `errorSessionIds: Set` stays for the counts; `App.tsx` adds `sessionErrors: Map<string, { message, timestamp }>` from the same `lastError` (`packages/client/src/lib/chat/event-reducer.ts:491`), memoized so it changes only when an error does. The time orders failures in "Waiting on you". Notices get the same map from `state.notice`, so a noticed row can say why.

**D5. A switch from elsewhere waits for open work.** The two designs have different trees, so switching rebuilds the cards and closes their dialogs. In this browser that cannot hurt: a dialog is modal and a rename ends when the Focus button is clicked. For a change from another browser, `App.tsx` holds the whole `focus` object above `CardSectionsProvider` and `useCardFxAttributes`, because sections, effects, folded team members and the list mode all read it in different places. It is held while the page has an element with role `dialog`, `alertdialog` or `menu`, or a field in the sidebar has focus, and applied when that ends. The Focus button and Settings read the real state (`useFocusState`), otherwise a profile saved from the "unsaved changes" dialog would never be confirmed; everything that resolves visibility, effects or the design reads the held one. The same hold covers the time until the Focus code is loaded. `CreateGoalDialog`, `TasksPopover`, the phone process sheet, `AddToWorkspaceMenu` and the phone sheet of `WorktreeActionsMenu` have no such role today and get one.
Rejected: lifting every dialog above both designs, because plugin dialogs live in plugin markup and the accordion list would still unmount folders that are not active.

**D6. "Waiting on you" reuses the question store and review entries.** `deriveReviewEntries` and `routeQuestion` serve both designs; `QuestionStack` and `QuestionPanel` stay for Focus off. The arrival memory lives above both, so a switch does not announce old questions. Failures come from D4; review entries skip sessions already listed as a question or a failure, which `deriveReviewEntries` alone does not do. The list reports which entries it currently shows, and only those rows shorten their sentence.

**D7. The Focus views load as one lazy chunk.** `components/focus/` is loaded by a small module store around `import()` with the states idle, loading, ready and failed. `SessionList` reads the store and renders the Focus views only when it is ready, so nothing suspends and the shown design stays mounted; "try again" calls it again. `React.lazy` does not fit: it starts only when rendered, replaces what is on screen, and never recovers from a failed load. With Focus off nobody downloads it. `SessionList` switches the design it shows only after the chunk is there, all parts at once. The download starts when Focus is turned on and not on hover: after an update of the dashboard, `installStaleChunkRecovery` answers a missing file with one page reload, which must not follow from pointing at a button. For the same reason a held switch starts it only after the hold. If it fails after that, the shown design stays and a toast offers to try again. Entry growth from the shared parts is measured against the base commit; the cap moves by the smallest step that clears it, as earlier changes did.

**D8. The first paint knows the mode.** The Focus state arrives before the first session, so nothing has to be remembered in the browser. The header rows render before that and may change once it arrives, as they are empty of content then. If the chunk is still loading then, the list shows the skeleton of `ui-contract.md` with a status text instead of standard cards; if loading fails, it shows the standard design and the toast.

**D9. The built-in profile turns off only the two effects.** `DEFAULT_FOCUS_PROFILE.sections` keeps `fx-status-animation` and `fx-selected-glow`; the other ids and both plugin rules go, so they resolve as in normal mode and a part hidden for one folder stays hidden. A stored profile is not migrated: anyone who once edited it stored every hidden id and keeps the sparse view until "Reset to default". The Focus mode tab says so when a stored profile hides parts.

**D10. First header row is shared.** The first mock moved Discord and the connection chip. In a mode switch that would move the Focus button away from the pointer, so the row keeps its order in both designs and only loses the question and review counts of the notification control (`centralize-notification-center`).

**D11. Tag palette gains a light value per entry.** Same order and names, so the name-to-colour hash is unchanged; the chip picks the value from the theme mode through CSS variables, not JavaScript.

**D12. Row controls are hidden with `opacity`, never `display`.** They stay in the tab order and in the accessibility tree, appear on `:hover` and `:focus-within`, and sit in the same grid cell as the age, so the height cannot change. On `(hover: none)` they get a cell of their own beside the age. The session name is a button, so every row can be entered with Tab. Selecting a row moves the rows below it, so the list remembers which name got the first click: while such a click is remembered, the list stops clicks with `detail > 1` in the capture phase, so nothing that moved under the pointer reacts, and a `dblclick` handler on the list itself renames the remembered session.

**D13. Start source on the facts line.** The word sits after the model and does not shrink. Sessions started from the dashboard are headless or tmux, so many rows will carry it; it stays in the quiet text colour.

**D14. Coloured text on a bare row uses the `-text` accents.** Warnings `--accent-orange-text`, errors `--accent-red-text`, actions `--accent-blue-text`; each measures at least 5.6:1 on both sidebar surfaces in all 18 palettes. `--link` drops to 2.8:1 and `--severity-*-fg` is only safe on its own fill, so neither is used here.

**D15. The status tokens move to the stronger accents (durable).**
Context: `--status-*` alias the accent fills (`packages/client/src/index.css:159`). Against the sidebar surfaces, working measures 1.8:1 and idle 2.2:1 in the default light theme, and the shape is now often the only status sign.
Choice: alias `--status-{needs-you,working,idle,error,notice}` to the `-text` accents of the same hue, in `index.css` and in `statusVars` of `themes.ts`, and darken the light `--status-unread`. The marketing site copies three of these values (`marketing-site`) and changes with them. One token set fixes rows, folder counts, the OpenSpec board and the chat, and keeps them in step.
Rejected: colours of their own for the rows, because the folder counts and the board would then disagree with them.

**D16. The lifecycle logic is reused, not rewritten.** The five segments keep the state derivation and inert rules of `OpenSpecStepper`; only a new layout variant is added for the row.

**D17. A folder's git status comes from its own checkout only.** In the Focus design, sessions are eligible to seed it by the same rule as the branch: their folder is the group's folder. `git-status-cache` is keyed by folder and the standard header writes worktree values into it, so the Focus line refetches on mount and ignores a cached value until then.

**D18. 24 px lines and 28 px icon buttons are a named exception.** `ui-contract.md` asks for 32 px on card surfaces from `sm` up; that would undo the compact layout. 24 px meets WCAG 2.5.8. Phones keep 44 px. The exception is written into `ui-contract.md`.

**D19. The preview is told which design to draw.** `SessionList` takes `design` as a prop only from `SessionCardsPreview`: standard on the Normal tab, Focus on the Focus mode tab. In the preview the row controls are always visible, because an outline on a transparent control would not show. It also turns "Waiting on you" off, or real questions would show among example data.

## Seams under test

- `sessionSentence(session, flags)`. Catches wrong wording and precedence. Misses layout.
- `resolveCardSectionVisible(prefs, folder, id)`. Catches the built-in profile and stored choices. Misses whether the views react.
- `tagColor(name)` with the palette. Catches contrast per theme mode and hash stability. Misses the rendered chip.
- `SessionList` rendered with props and a Focus state. Catches content, order, visibility settings, test ids, and state kept over a switch. Misses real geometry.
- `SessionHeader` rendered with props. Catches order, tooltips and collapse classes. Misses real widths.
- The running dashboard in the Docker harness, through Playwright. Catches heights, clipping, hover, focus, touch sizes, drag, loading and two browsers. Slow, so it carries only what the seams above miss.

## Risks / Trade-offs

- [Two designs drift apart] → logic exists once (D1); every visibility row must outline its part in both previews, so a new card section without a place in one design fails a test.
- [Splitting two large files breaks the standard sidebar] → group 1 lands first as pure moves with every existing test green and unedited.
- [Focus users expect the sparse view] → named as breaking; a saved profile keeps it; Settings can hide each part.
- [Playwright specs use controls that are transparent until hover] → only in Focus mode; Playwright treats `opacity: 0` as visible.
- ["Waiting on you" pushes folders down] → at most five entries, at most 40% of the sidebar, hidden at zero.
- [A failure entry stays until its error clears] → same rule as the standard card's red "Failed".
- [Until the follow-up ships, the plugin tile grid makes a folder taller than the mock] → accepted by the user when choosing two changes.
- [Stronger status colours change other screens] → intended; one token set keeps cards, boards and chat in step.

## Migration Plan

Client and shared code only: no stored server data, protocol or REST change. Deploy with a client build and a server restart. Focus mode off is the default and shows the standard sidebar, so users see only the chat header and the stronger colours until they turn Focus on. Rollback is a revert.
