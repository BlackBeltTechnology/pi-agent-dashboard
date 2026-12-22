# Design

## Context

See proposal.md for the motivation and `mockups/2026-12-22-calm-sidebar/ui-plan.md` for where each control goes.

What shapes the approach:

- One component renders both layouts: the phone branch returns early at `packages/client/src/components/session/SessionCard.tsx:1239`, the desktop card starts at `SessionCard.tsx:1385`. Desktop core sections use `SessionSubcard` (`SessionSubcard.tsx:23`).
- Folders are drawn by `renderGroup`, a closure inside `SessionList` (`SessionList.tsx:2043`), not by a component of its own.
- `SessionList` gets only the ids of failed sessions. `App.tsx:2216` builds `errorSessionIds` from `state.lastError` and drops the message.
- Rows are not memoized today, and `SessionList` reads the time once per render (`SessionList.tsx:453`). `reduce-client-per-event-cost` adds a clock to the list and decided against a memo per card.
- `GroupGitInfo` seeds a folder's git status from any session in the group, worktree sessions included (`SessionCard.tsx:619`); today that is hidden for a folder with one session.
- Settings › Session cards shows a live preview of the real `SessionList` (`settings/pages/SessionCardsPreview.tsx:104`) and outlines the part a setting controls through `data-card-part`.
- A missing effect value counts as on: `resolveCardSectionVisible` ends in `return true` (`packages/shared/src/card-sections.ts:276`).
- `TAG_PALETTE` holds one colour set tuned for dark (`packages/shared/src/tags.ts:33`).
- The welcome tutorial and the docs capture find parts by `data-tour` ids (`packages/welcome/src/tour-anchors.ts:23`).

## Goals / Non-Goals

**Goals:**

- Desktop and phone rows come from one component.
- Every existing test id, `data-card-part` and `data-tour` id stays on the element that now does the job.
- Each step leaves the sidebar usable, so the work can land in several commits.

**Non-Goals:**

- Changing how plugins contribute to the sidebar (`declarative-plugin-card-lines`).
- Changing the session actions menu items, drag rules, grouping logic, or any server message.

## Decisions

**D1. Extract before restyling.** `SessionRow`, `SessionDetail`, `FolderSection` and `FactLine` become files of their own, moved out of `SessionCard.tsx` and `SessionList.tsx` with no visual change first. `renderGroup` reads its closure throughout, so `FolderSection` receives what it needs as one typed props object.

**D2. One `FactLine` component (durable).**
Context: branch, OpenSpec, tasks, process and tags lines appear in folders and rows, and the follow-up change needs plugins to fill the same shape.
Choice: one component, `FactLine({ kind, value, action, more })`, in `packages/dashboard-plugin-runtime`, with a fixed table of kinds (icon, hue, word). Core uses it now; the follow-up exposes it to plugins as data.
Rejected: a client-only component, because plugin packages cannot import from the client and it would have to move within weeks; per-section markup, because that is how seven looks came to exist.

**D3. The sentence is a pure function.** `sessionSentence(session, flags)` returns `{ kind, text }`. The row, "Waiting on you" and the tests use the same function, so the precedence lives in one place. It replaces `activityContent` (`SessionCard.tsx:116`).

**D4. Errors reach the list with text and time.** `errorSessionIds: Set` stays for the counts; `App.tsx` adds `sessionErrors: Map<string, { message, timestamp }>` from the same `lastError` (`packages/client/src/lib/chat/event-reducer.ts:491`), memoized so it changes only when an error does. The time orders failures in "Waiting on you".

**D5. "Waiting on you" reuses the question store and review entries.** `deriveReviewEntries` and `routeQuestion` stay; only `QuestionStack` and `QuestionPanel` are replaced. Failures come from D4. The section reports which entries it currently shows, and only those rows shorten their sentence. The Settings preview renders `SessionList` too, so it turns the section off; otherwise real questions would show among example data.

**D6. No memo per row.** `reduce-client-per-event-cost` owns how often the list renders, and rejected a memo per card for now. This change only makes a row cheaper: fewer elements than a card, and detail lines for one row instead of all.

**D7. Effects default to off through the resolver.** `resolveCardSectionVisible` returns `false` for the two `fx-` ids when nothing is stored. A stored `true` or `false` wins and no migration runs. Switching a row on stores nothing when on is its default (`settings/pages/session-cards-draft.ts:52`), so everyone who had the effects on by default gets them off. The static tint in `index.css` (`[data-fx-status="off"]`) is switched off for sidebar rows only; board rows use the same overlay and keep it, because they have no sentence that names the state.

**D8. Tag palette gains a light value per entry.** Same order and names, so the name-to-colour hash is unchanged; the chip picks the value from the theme mode through CSS variables, not JavaScript.

**D9. Row controls are hidden with `opacity`, never `display`.** They stay in the tab order and in the accessibility tree, appear on `:hover` and `:focus-within`, and sit in the same grid cell as the age, so the height cannot change. On `(hover: none)` they get a cell of their own beside the age. The session name is a button, so every row can be entered with Tab; today no part of a card can be selected by keyboard.

**D10. Start source on the facts line.** The word sits after the model and does not shrink. Sessions started from the dashboard are headless or tmux, so many rows will carry it; it stays in the quiet text colour.

**D11. Coloured text on a bare row uses the `-text` accents.** Warnings `--accent-orange-text`, errors `--accent-red-text`, actions `--accent-blue-text`; each measures at least 5.6:1 on both sidebar surfaces in all 18 palettes. `--link` drops to 2.8:1 and `--severity-*-fg` is only safe on its own fill, so neither is used here.

**D15. The status tokens move to the stronger accents (durable).**
Context: `--status-*` alias the accent fills (`packages/client/src/index.css:159`). Against the sidebar surfaces, working measures 1.8:1 and idle 2.2:1 in the default light theme, and the shape is now often the only status sign.
Choice: alias `--status-{needs-you,working,idle,error,notice}` to the `-text` accents of the same hue and darken the light `--status-unread`. One place fixes rows, folder counts, the OpenSpec board and the chat, and keeps them in step.
Rejected: colours of their own for the rows, because the folder counts and the board would then disagree with them.

**D12. The lifecycle logic is reused, not rewritten.** The five segments keep the state derivation and inert rules of `OpenSpecStepper`; only a new layout variant is added for the row.

**D13. A folder's git status comes from its own checkout only.** Sessions are eligible to seed it by the same rule as the branch: their folder is the group's folder.

**D14. 24 px lines and 28 px icon buttons are a named exception.** `ui-contract.md` asks for 32 px on card surfaces from `sm` up; that would undo the compact layout. 24 px meets WCAG 2.5.8. Phones keep 44 px. The exception is written into `ui-contract.md`.

## Seams under test

- `sessionSentence(session, flags)` (new: precedence was spread over JSX). Catches wrong wording and precedence. Misses layout.
- `resolveCardSectionVisible(prefs, folder, id)`. Catches effect defaults and stored choices. Misses whether the CSS reacts.
- `tagColor(name)` with the palette. Catches contrast per theme mode and hash stability. Misses the rendered chip.
- `SessionList` rendered with props, as `SessionCardsPreview` does. Catches content, order, visibility settings and test ids. Misses real geometry.
- `SessionHeader` rendered with props. Catches order, tooltips and collapse classes. Misses real widths.
- The running dashboard in the Docker harness, through Playwright. Catches heights, clipping, hover, focus, touch sizes and drag. Slow, so it carries only what the seams above miss.

## Risks / Trade-offs

- [Two large files change shape at once] → D1 lands first as pure moves with the existing tests green.
- [Playwright specs use controls that are now transparent until hover] → Playwright treats `opacity: 0` as visible, so clicks keep working; specs that check the look are updated.
- [Users miss the start buttons, tag row or question pill] → controls keep their names and test ids; docs pages and screens update in the same change.
- ["Waiting on you" pushes folders down] → at most five entries, at most 40% of the sidebar, hidden at zero.
- [Git and OpenSpec facts of an unselected session are one click further away] → named in the proposal and accepted with the mock; folder counts, the change name and warnings stay visible.
- [A failure entry stays until its error clears] → same rule as today's red "Failed" card; opening the session shows how to clear it.
- [Until the follow-up ships, the plugin tile grid makes a folder taller than the mock] → accepted by the user when choosing two changes.
- [Bundle size of the entry chunk] → the change removes more markup than it adds; the existing size gate decides.

## Migration Plan

Client and shared code only: no stored data, protocol or REST change. Deploy with a client build and a server restart. Rollback is a revert; the stored tag-area fold state is ignored, not deleted, so a rollback finds it again.
