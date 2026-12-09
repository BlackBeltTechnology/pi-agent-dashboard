# kb-plugin-folder-section Specification

## Purpose

The kb-plugin registers a per-folder KB section into the dashboard's folder and worktree card slots, plus an overlay route for the per-folder KB settings page. The section surfaces a folder's KB index state and offers a link into settings; navigation carries the folder's working directory encoded as a URL-safe base64url token.

## Requirements

### Requirement: Folder KB section slot registration

The plugin SHALL register a KB section component into the dashboard's folder-row and worktree-card slots so every folder and worktree surface shows a KB entry.

#### Scenario: Section claimed into folder and worktree slots

- **WHEN** the dashboard loads the plugin manifest
- **THEN** the same section component is claimed into the `sidebar-folder-section` slot
- **AND** the same section component is claimed into the `worktree-card-section` slot
- **AND** each claim resolves to the `FolderKbSection` component from the plugin's client entry

#### Scenario: Section receives the folder's working directory

- **WHEN** the slot renders the section for a folder or worktree
- **THEN** the section reads the folder's `cwd` from the slot-provided folder descriptor
- **AND** the section renders nothing when `cwd` is absent

### Requirement: KB settings overlay route claim

The plugin SHALL keep a `shell-overlay-route` claim for `/folder/:encodedCwd/kb`. Its only job is to redirect, with history replace, to the folder's Knowledge base page in Folder settings (`folder-settings-page` claim `kb`), so existing links and bookmarks keep working. The KB page itself SHALL be contributed through the `folder-settings-page` slot.

#### Scenario: Overlay route registered
- **WHEN** the dashboard loads the plugin manifest
- **THEN** a `shell-overlay-route` claim is registered with the route pattern `/folder/:encodedCwd/kb`
- **AND** a `folder-settings-page` claim with id `kb` and label "Knowledge base" is registered

#### Scenario: Route decodes the folder path
- **WHEN** the overlay route activates with a valid `encodedCwd`
- **THEN** the app replaces the URL with the folder's Folder settings Knowledge base page for the decoded folder path
- **AND** an "Invalid folder path" message renders instead when the parameter decodes to an empty or unparseable value

### Requirement: Base64url folder-path codec

The plugin SHALL encode and decode the folder working directory as a UTF-8-safe base64url token used in the settings route URL.

#### Scenario: Encoding a working directory

- **WHEN** a settings URL is built for a folder
- **THEN** the URL is `/folder/<token>/kb` where `<token>` is the `cwd` encoded to base64url
- **AND** the token replaces `+` with `-`, `/` with `_`, and strips trailing `=` padding
- **AND** a `cwd` containing non-Latin1 characters (accents, CJK) round-trips through UTF-8 bytes without error

#### Scenario: Decoding a token

- **WHEN** an `encodedCwd` token is decoded
- **THEN** the base64url token is converted back to the original `cwd` string
- **AND** decoding returns a null/empty result when the token is malformed

### Requirement: Section state and open-settings affordance

The section SHALL render a KB status summary derived from the folder's KB stats and the folder's cwd-admission outcome, and SHALL always expose an affordance that opens the per-folder KB settings page.

#### Scenario: Status summary reflects KB state

- **WHEN** the folder's KB stats are available, or the folder's KB requests were refused as a cwd-admission refusal (`403 { error: "cwd not allowed" }`)
- **THEN** the section shows one of the ordered states: denied, missing, error, indexing, no-sources, not-indexed, stale, or populated
- **AND** the populated/stale states show the folder's chunk count, with a stale badge when there are stale entries
- **AND** the indexing state shows the in-progress file count
- **AND** the denied state shows a `not allowed` label rendered without the error accent or error color
- **AND** the missing state shows a non-error `folder missing` label, and the no-sources state shows a `no sources` label
- **AND** denied precedes missing, which precedes error, which precedes indexing, which precedes loading, which precedes no-sources, the not-indexed and count-based states

#### Scenario: Opening settings in every state

- **WHEN** the user activates the KB status label
- **THEN** the app navigates to the folder's KB settings URL `/folder/<encodedCwd>/kb`
- **AND** this affordance is available in every state, including not-indexed, error, and denied, so a fresh folder can reach settings to define its sources

#### Scenario: Loading state before stats arrive

- **WHEN** the folder's KB stats are `null` (not yet fetched) and no cwd-admission refusal has been received
- **THEN** state derivation returns `loading`

### Requirement: Reindex action affordance

The KB folder section's **sidebar** placement SHALL NOT render an action control inside its pill. It SHALL contribute a single declarative KB item through the `folder-actions-menu` contribution API, in the `MAINTENANCE` group. Under `redesign-settings-ux-and-onboarding` the host no longer lists maintenance items in the cog menu; it renders them in Folder settings. The item triggers a reindex of the folder's KB, or pins the folder in the `denied` state. The item SHALL carry `homePage: true`. Folder settings' generic maintenance block omits it, and the Knowledge base page renders the same state-varying action itself (`kb-reindex-now`), so exactly one KB maintenance control exists in Folder settings.

That menu contribution SHALL be made ONLY from the section's sidebar placement. The worktree-card placement's scope has no folder actions menu, and the section SHALL register nothing there. See `folder-actions-menu` → "Card-placement sections do not register".

The **card** placement SHALL render a compact KB control as a **sibling of the pill, outside the pill root**, so the card surface has a direct action affordance even though it has no folder actions menu. The pill itself stays action-free in every placement: no interactive element nests inside the pill's button root. The sibling control SHALL express the same state-varying action as the menu item:
- "Pin folder" in the `denied` state;
- disabled "Folder missing" in the `missing` state;
- "Configure sources" (opens KB settings, no reindex) whenever the folder reports zero configured sources;
- "Retry" in the `error` state;
- in-progress and disabled in the `indexing` state;
- "Index now" in the `not-indexed` state;
- "Reindex now" in the `stale` or `populated` state.

The control SHALL be disabled for the whole busy window (pending or a running job). Activating it, by pointer or keyboard, SHALL trigger only its action and SHALL NOT also activate the pill's open-settings navigation. Its state label SHALL remain perceivable while the control is disabled.

The **stale-count button** (`kb-stale-resolve`, see `kb-dox-stale-resolver`) is the one other sibling. It SHALL render ONLY in the card placement, between the pill and the reindex control, and only in the KB `stale` state or while a resolver runs (never in `denied`, `missing`, `error` or `indexing`). The sidebar placement renders no sibling: its stale count stays inside the pill.

Each placement exposes ONE reindex-family affordance and expresses every state through its attributes rather than separate controls. The **menu item** (sidebar) varies its label, badge and disabled state with the labels above, carrying the stale badge when stale. The **card sibling control** varies its accessible name, tooltip and disabled state with the same labels and carries NO badge.

#### Scenario: State varies the single menu item
- **WHEN** the KB is in the `denied` state
- **THEN** the contributed KB item SHALL be labelled "Pin folder" that pins the folder and SHALL NOT call `reindex()`
- **WHEN** the KB is in the `missing` state
- **THEN** the contributed KB item SHALL be disabled and labelled "Folder missing" that sends nothing
- **WHEN** the folder reports zero configured sources (and is not denied, missing, pending, or indexing), including when it is in the `error` state
- **THEN** the contributed KB item SHALL be labelled "Configure sources" that opens the folder's KB settings page and SHALL NOT call `reindex()`
- **WHEN** the KB is in the `error` state
- **THEN** the contributed KB item SHALL be labelled "Retry" that calls `reindex()` on activation
- **WHEN** the KB is in the `indexing` state
- **THEN** the contributed KB item SHALL be disabled and indicate progress
- **WHEN** the KB is in the `not-indexed` state
- **THEN** the contributed KB item SHALL be labelled "Index now" that calls `reindex()` on activation
- **WHEN** the KB is in the `stale` or `populated` state
- **THEN** the contributed KB item SHALL be labelled "Reindex now" that calls `reindex()` on activation

#### Scenario: Never more than one KB action
- **WHEN** the KB section contributes for any KB state
- **THEN** exactly one KB item SHALL be contributed, and wherever the host renders maintenance contributions it is omitted in favour of the Knowledge base page's action (`homePage`)

#### Scenario: Pill carries no action control
- **WHEN** the KB folder section renders its pill in any placement
- **THEN** no reindex, retry, index-now, pin or stale-resolve control SHALL render inside the pill root

#### Scenario: Card placement renders a sibling reindex control
- **WHEN** the KB folder section renders in the card placement
- **THEN** exactly one compact reindex-family control SHALL render as a sibling of the pill, outside the pill root, whose action matches the KB state (Pin folder / Folder missing / Configure sources / Retry / Index now / Reindex now)
- **AND** no folder-actions-menu item SHALL be registered from the card placement
- **AND** the sidebar placement SHALL render no reindex-family sibling control

#### Scenario: Stale button hidden outside stale
- **GIVEN** a card whose KB is `error` and whose retained stats still report `staleCount: 3`
- **THEN** no `kb-stale-resolve` button renders

#### Scenario: Stale-count button on the card only
- **WHEN** KB stats report `staleCount: 37`
- **THEN** in the card placement a `kb-stale-resolve` button renders as a sibling of the pill, outside the pill root, before the reindex control
- **AND** in the sidebar placement no `kb-stale-resolve` button renders and the stale marker stays inside the pill
- **WHEN** KB stats report `staleCount: 0`
- **THEN** no `kb-stale-resolve` button renders

#### Scenario: Card sibling control disabled while busy
- **WHEN** the card placement's KB is pending or `indexing`
- **THEN** the sibling reindex control SHALL render disabled and SHALL NOT invoke `reindex()` on activation
- **AND** its state label SHALL remain perceivable while disabled

#### Scenario: Card sibling control does not open settings
- **WHEN** the user activates a sibling control by pointer or by keyboard
- **THEN** only that control's action (reindex, pin, resolve, or open settings for Configure sources) SHALL be triggered
- **AND** the KB settings page SHALL NOT open from that activation unless the action is Configure sources

### Requirement: Optimistic pending and double-submit prevention

The section SHALL reflect a reindex activation immediately and SHALL prevent a second submission while a reindex is in flight.

#### Scenario: Activation renders the indexing branch optimistically

- **WHEN** the user activates the reindex menu item and `pending` becomes true
- **THEN** the section renders the `indexing` branch immediately, before the server's 202 response or first stats poll
- **AND** an `error` condition still outranks `pending` so a rejected trigger shows the error/Retry state instead of a spinner

#### Scenario: Menu item disabled while busy

- **WHEN** `busy` is true, where `busy` is `pending` OR `stats.indexing`
- **THEN** the KB reindex menu item SHALL render disabled and SHALL NOT invoke its callback
- **AND** this covers the whole pending-plus-indexing window to prevent double-submit
- **AND** the guard SHALL cover the optimistic `pending` window, not only the polled `indexing` state

### Requirement: Error state from client-side and poll failures

The section SHALL treat a rejected reindex trigger or a persistent stats-poll outage as the error state, in addition to a failed indexing job. A cwd-admission refusal (`403 { error: "cwd not allowed" }`) from either the trigger or the stats fetch SHALL NOT count as an error; it SHALL drive the `denied` state instead. Any other `403` SHALL be treated as an ordinary failure.

#### Scenario: Error derives from multiple sources

- **WHEN** the reindex trigger POST is rejected for any reason other than a cwd-admission refusal (`reindexError` set) so no job started
- **THEN** the section renders the `error` state
- **WHEN** the stats poll fails persistently for reasons other than a cwd-admission refusal (`error` set) with no live indexing walk
- **THEN** the section renders the `error` state
- **WHEN** the folder's KB stats report `jobStatus === "error"`
- **THEN** the section renders the `error` state
- **AND** the client-side error (`reindexError` or `error`) takes precedence over the stats-derived state when present, except the `denied` and `missing` states, which outrank it

#### Scenario: Cwd refusal drives denied, not error

- **WHEN** the stats fetch or the reindex trigger for the folder responds `403 { error: "cwd not allowed" }`
- **THEN** the section renders the `denied` state and neither `error` nor `reindexError` is set from that response
- **AND** `denied` takes precedence over every other state, including a client-side error
- **AND** opening the folder's KB settings page still shows the refusal message rather than no feedback

#### Scenario: Denied clears on successful admission

- **WHEN** the section is `denied` and a later stats fetch for the same folder succeeds
- **THEN** the `denied` state clears and the section renders the state derived from the fresh stats

### Requirement: KB pill and stale button use tokens

The KB folder pill SHALL render these state words in `--text-secondary` with an icon, never in a Tailwind palette class: `denied`, `pinning`, `missing`, `indexing`, `no-sources` and `not-indexed`. The icon is a spinner for indexing and pinning and info otherwise. The `error` state SHALL render "index failed" as a severity-error pill. The pill's `activateTitle` and accessible name SHALL contain `N stale` whenever `staleCount > 0`, in both placements.

**Sidebar placement.** The stale count SHALL render inside the pill as the marker `folder-kb-stale`:
- a severity-warning pill at 11 px that never shrinks;
- visible form: the MDI `mdiAlertOutline` icon plus `N`, both hidden from assistive tech;
- accessible text: the localized `N stale` (screen-reader only), with a `title` of the same text.

**Card placement.** The stale count SHALL render instead as the sibling button `kb-stale-resolve`:
- severity-warning tokens, 12 px text, `shrink-0`;
- visible `mdiAlertOutline` + `N`;
- accessible name and `title` `Resolve N stale rows` (`Resolving N stale rows - open the session` while a resolver runs);
- 44 × 44 px minimum below `sm` and 32 px high from `sm` up.

Neither form SHALL contain a Unicode warning glyph. Under width pressure, unit words, state words and error text SHALL truncate and not wrap; numbers SHALL never truncate; count units are 11 px in `--text-secondary`.

The card reindex control SHALL stay a compact icon-only control with secondary-button colours (`--bg-tertiary`, `--border-secondary`, `--text-primary`), sized per the `ui-contract.md` aligned-action-surface rule, with an accessible name matching its action. The only palette classes allowed are SlotPill's own accent glyph and hover-border classes.

The section SHALL pass the contrast, size and focus probes in `{base,dark}`, `{base,light}` and `{nord,dark}` at 375, 768 and 1440 px in every state. The sidebar (every state) and the desktop card (`populated`, `stale`, at 768 and 1440 px) SHALL also pass the overflow probe against the section root, with the capsule legend exempt on the top edge.

#### Scenario: No palette class in state words or the card controls
- **WHEN** the section renders `no-sources`, `not-indexed`, `indexing`, `denied`, `missing`, `error` and `stale` in the card placement
- **THEN** no element outside SlotPill's glyph chip carries a Tailwind palette class

#### Scenario: Sidebar stale marker keeps its text
- **WHEN** KB stats report `staleCount: 3` in the sidebar placement
- **THEN** `folder-kb-stale` inside the pill shows `mdiAlertOutline` and `3`, its `title` reads `3 stale`, and the pill root's accessible name contains `3 stale`

#### Scenario: Card stale button keeps its text
- **WHEN** KB stats report `staleCount: 3` in the card placement
- **THEN** `kb-stale-resolve` shows `mdiAlertOutline` and `3` at 12 px, its accessible name and `title` read `Resolve 3 stale rows`, no `folder-kb-stale` renders inside the pill, and the pill root's accessible name contains `3 stale`

#### Scenario: Stale count fits
- **WHEN** KB stats report `chunks: 19397` and `staleCount: 3` in the sidebar at 375, 768 and 1440 px and on the desktop card at 768 and 1440 px
- **THEN** the overflow failure list is empty, the visible `3` meets the contrast floor against the severity-warning background, and the chunk count reads `19,397` in full

#### Scenario: Probes pass in every state
- **WHEN** the capture spec probes each listed state in every listed theme and width
- **THEN** every contrast, size, focus and overflow failure list is empty
