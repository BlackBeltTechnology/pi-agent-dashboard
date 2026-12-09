## MODIFIED Requirements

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


## REMOVED Requirements

### Requirement: KB pill state words and badges use tokens

**Reason**: The stale marker leaves the pill (`folder-kb-stale` inside SlotPill) and becomes the sibling button `kb-stale-resolve`, so the in-pill marker scenarios no longer hold.

**Migration**: Replaced by "KB pill and stale button use tokens". State words, the error pill, the card reindex control, the palette-class rule and the probe matrix carry over unchanged; the stale scenarios now target `kb-stale-resolve`.

## ADDED Requirements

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
