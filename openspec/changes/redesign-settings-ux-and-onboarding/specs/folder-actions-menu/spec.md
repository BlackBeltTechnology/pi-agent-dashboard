## MODIFIED Requirements

### Requirement: Folder actions menu replaces the header action cluster

The folder header SHALL expose exactly one trailing control: a folder actions menu trigger.

Every directory mutation on the card SHALL be reachable from that menu, or from Folder settings (`directory-settings-page`), which the menu's first item "Folder settings" opens, and SHALL NOT also render as a standalone control on the card. The only mutation permitted outside the menu is the tier-0 banner's own call to action, which exists precisely because the folder cannot proceed without it. The init and cleanup controls that formerly sat on the deleted `FolderActionBar` are no longer an exception: initialization renders in the tier-0 banner, and cleanup is an item in this menu's `DIRECTORY` group.

The previous carve-out — that the slot pills' own action buttons were "outside its scope and continue to render" — no longer holds. Every slot action is now an item in this menu, and the pill grid is state-only.

**Accepted duplication.** The `AddToWorkspaceMenu` popover already offers its own
remove-from-workspace entry. The gesture is reachable both from that popover and from the folder
actions menu's workspace group. Both SHALL continue to work and SHALL have identical effect.

Activating the trigger SHALL stop click propagation so it neither navigates to the directory
home page nor toggles the folder's collapsed state.

Menu open state SHALL be keyed per folder scope so opening one folder's menu never opens
another's.

#### Scenario: Cluster is a single control

- **WHEN** a folder header renders its trailing cluster
- **THEN** exactly one control SHALL render in the cluster
- **AND** the urgency-sort, pin, add-to-workspace, remove-from-workspace and directory-settings controls SHALL NOT render as separate cluster buttons

#### Scenario: No mutation control renders outside the menu

- **WHEN** an expanded folder card renders
- **THEN** no mutation control SHALL render outside the folder actions menu, other than the tier-0 banner's call to action
- **AND** the slot pills SHALL render no action buttons
- **AND** pin, Group sessions by, Project setup, refresh and KB index actions SHALL be reachable through the menu's "Folder settings" item

#### Scenario: The card carries no separate init or cleanup row

- **WHEN** an expanded folder card renders
- **THEN** no action row SHALL render between the git row and the slot pills other than the tier-0 banner

#### Scenario: Opening the menu neither navigates nor collapses

- **GIVEN** an expanded folder
- **WHEN** the user activates the folder actions trigger
- **THEN** the menu SHALL open
- **AND** the client SHALL NOT navigate to the directory home page
- **AND** the folder SHALL remain expanded

#### Scenario: Menus are scoped per folder

- **GIVEN** two folder headers rendered in the sidebar
- **WHEN** the user opens one folder's actions menu
- **THEN** the other folder's menu SHALL remain closed

### Requirement: Menu groups are a fixed host-owned taxonomy

Menu items SHALL be grouped by concern under host-defined headings, rendered in a stable
order. A group SHALL render only when it contains at least one item.

The menu SHALL open with the item "Folder settings" (formerly "Directory Settings") above every group and SHALL end with "Remove from sidebar" below every group. Between them the taxonomy SHALL be the four verb groups `WORKSPACE · DIRECTORY · CREATE · OPEN`; the menu SHALL stop rendering the `maintenance` group. The plugin runtime API SHALL stay unchanged: Folder settings SHALL render the folder-menu contributions of group `maintenance` (for example KB "Index now" and core "Refresh folder") as buttons, through the same contribution objects. Grouping SHALL be by verb, never one
group per plugin — per-plugin grouping produces single-item groups and leaks the extension
architecture into the user's mental model. Every action previously rendered by a slot pill
SHALL be an item in this taxonomy or a control in Folder settings:

| Former control | Group |
|---|---|
| new automation, new goal | `CREATE` |
| OpenSpec archive, OpenSpec specs | `OPEN` |
| KB reindex (with its stale badge), the unified refresh | Folder settings (not the menu) |

Group membership SHALL respect the folder's existing placement gating rather than widening it:
an add-to-workspace item SHALL appear only where that affordance renders today, a
and a remove-from-workspace item only for workspace-owned folders. The menu SHALL NOT contain
the Pin / Unpin toggle, Group sessions by (urgency sort), Project setup, Skill Atlas, Refresh folder or
Index now items; they live in Folder settings (Skill Atlas on Settings › Extend › Library › Skills). This prohibition covers only the Pin / Unpin toggle: "Remove from sidebar" (which sends `unpin_directory`) stays the menu's last item.

The `directory` group SHALL additionally contain a **manage-worktrees** item,
opening the shared worktree list in `manage` mode for that folder's `cwd`. It is
the only session-independent entry point to worktree removal, so it SHALL be
gated on the folder being a git repository rather than on any session state.

**Within** a group, items SHALL be ordered by an explicit, registration-independent key:
host-owned items first in their declared order, then contributed items sorted by the
contributing plugin's identity and, within one plugin, by contribution id. Declaring only that
order "is stable" without naming the key leaves two plugins' items in whatever order they
mounted.

#### Scenario: Top-level folder outside a workspace

- **WHEN** the folder actions menu opens for a top-level folder outside any workspace **that is a git repository**
- **THEN** the workspace group SHALL contain an add-to-workspace item
- **AND** the first menu item SHALL be "Folder settings" and the directory group SHALL contain manage worktrees
- **AND** the menu SHALL contain no pin, Group sessions by (urgency sort) or Project setup item
- **AND** for a folder that is NOT a git repository the same groups SHALL appear WITHOUT the manage-worktrees item

#### Scenario: Workspace-owned folder omits what does not apply

- **WHEN** the folder actions menu opens for a folder inside a workspace container
- **THEN** the workspace group SHALL contain a remove-from-workspace item
- **AND** it SHALL NOT contain an add-to-workspace item
- **AND** the menu SHALL NOT contain a pin item

#### Scenario: Manage worktrees is gated on the folder being a git repository

- **WHEN** the folder actions menu opens for a folder that is not a git repository
- **THEN** the directory group SHALL NOT contain a manage-worktrees item

#### Scenario: Manage worktrees does not depend on session state

- **WHEN** the folder actions menu opens for a git repository with no live sessions
- **THEN** the directory group SHALL still contain a manage-worktrees item

#### Scenario: Create actions land in CREATE

- **WHEN** the menu opens on a folder with the automation and goal plugins active
- **THEN** the `CREATE` group SHALL contain the new-automation and new-goal items

#### Scenario: Group order is registration-independent

- **GIVEN** two plugin load orders producing the same item set
- **WHEN** the menu renders
- **THEN** the group order and the within-group item order SHALL be identical

#### Scenario: Empty group does not render

- **GIVEN** a folder for which no workspace-group item applies
- **WHEN** the menu opens
- **THEN** the workspace group heading SHALL NOT render

#### Scenario: Maintenance contributions render in Folder settings
- **GIVEN** the KB plugin contributes a folder-menu item "Index now" in group `maintenance`
- **WHEN** the folder actions menu opens and then Folder settings opens for the same folder
- **THEN** the menu SHALL render no `maintenance` group and no "Index now" item
- **AND** Folder settings SHALL render "Index now" as a button from the same contribution object, and activating it SHALL run that contribution's action

#### Scenario: Remove from sidebar is not a pin item
- **GIVEN** a pinned folder outside any workspace
- **WHEN** the folder actions menu opens
- **THEN** it SHALL contain no Pin / Unpin toggle
- **AND** its last item SHALL be "Remove from sidebar"

### Requirement: The three plain slot refreshes collapse to one

The per-slot plain refresh controls (automations, goals, OpenSpec) SHALL be replaced by a single refresh control in Folder settings, not in the folder actions menu — per-slot refetch is data plumbing leaking into the UI.

Activating it SHALL send the refresh request for the folder to the server, so the refresh takes effect even when no sidebar section is mounted (for example when Folder settings is open on a phone). Mounted sections SHALL also refetch: the refreshers registered by plugin sections **and** the host-owned OpenSpec refresher, which is a `SessionList` prop rather than a registration. Each section keeps its own data hook.

The KB controls (`reindex` / `index now` / `retry`) SHALL fold into **one** reindex control in Folder settings that remains distinct from that refresh, because rebuilding an index is not refetching a view. That item SHALL keep the KB stale badge and SHALL reflect the KB's state (retry vs index-now vs reindex) through its label and disabled state, not through separate items.

#### Scenario: One refresh item replaces three

- **WHEN** Folder settings opens for a folder with automations, goals and OpenSpec present
- **THEN** exactly one plain refresh control SHALL render there
- **AND** the folder actions menu SHALL render no refresh item
- **AND** activating it SHALL refetch all three slots, including the host-owned OpenSpec section

#### Scenario: Refresh reaches the server with no section mounted
- **GIVEN** Folder settings is open for a folder and no sidebar section of that folder is mounted
- **WHEN** the user activates "Refresh folder"
- **THEN** the refresh request for that folder SHALL reach the server

#### Scenario: KB reindex stays distinct and badged

- **GIVEN** a folder whose KB reports stale chunks
- **WHEN** Folder settings opens
- **THEN** a separate KB reindex control SHALL render carrying the stale badge

#### Scenario: KB state drives one item, not several

- **GIVEN** a folder whose KB is in the `error` state
- **WHEN** Folder settings opens
- **THEN** a single KB control SHALL render labelled for retry
- **AND** no additional KB index-now or reindex control SHALL render

### Requirement: The Pi Resources surface keeps exactly one menu home

The Pi Resources surface (now Folder settings) SHALL remain reachable from the folder actions menu's item "Folder settings" (renamed from "Directory Settings"), the menu's FIRST item, which routes to `/folder/<encoded cwd>/settings`. No second entry point SHALL be created for it in `OPEN` or anywhere else.

This is stated because the feature came close to being lost twice: change 1's first draft deleted its container without rehoming it, and a draft of this change proposed adding it to `OPEN` — which would have mandated the same navigation from two groups, since "Pi Resources" and "Directory Settings" are the same control after the re-label.

#### Scenario: Pi Resources is reachable from exactly one item

- **WHEN** the folder actions menu opens
- **THEN** its first item SHALL be "Folder settings", routing to that folder's Folder settings
- **AND** no item SHALL read "Directory Settings"
- **AND** no `OPEN`-group item SHALL duplicate that destination

### Requirement: Refreshers register separately from menu items

A slot section SHALL be able to register a **refresher** — a callback with no menu item of its own — so the single refresh control in Folder settings can fan out to it. Registering a refresher SHALL NOT render an item, because the folded refresh renders exactly one control for the whole folder.

Without a registration path distinct from item contribution, the automations and goals refresh callbacks have nowhere to live once their buttons are removed, and the unified refresh cannot reach them.

#### Scenario: A refresher renders no item of its own

- **GIVEN** a slot section that registered only a refresher
- **WHEN** the menu opens
- **THEN** no item SHALL render for that registration

#### Scenario: The unified refresh reaches every registered refresher

- **GIVEN** automations and goals sections have each registered a refresher
- **WHEN** the user activates the single refresh control in Folder settings
- **THEN** both refreshers SHALL run
- **AND** the host-owned OpenSpec refresher SHALL also run

#### Scenario: Malformed contribution does not break the menu

- **GIVEN** a contribution missing a required field
- **WHEN** the menu renders
- **THEN** the item SHALL be skipped and the remaining items SHALL render

### Requirement: Folder menu items carry an optional semantic tone

Every folder menu item, whether host or plugin-contributed, MAY carry one `UiTone`. Rendering, the `data-action-tone` hook, disabled behaviour and the contrast floors SHALL follow the session actions menu (`session-actions-menu`, "Menu items carry an optional semantic tone"):
- the icon takes the tone's `--accent-<hue>-text` token, and the label keeps the neutral item colour;
- an enabled `danger` item, while hovered or focused, renders on `--tint-red-bg` with icon and label in `--accent-red-text`;
- invalid tone values, including inherited object keys, render neutral;
- a disabled item drops the colour but keeps `data-action-tone`.

This applies in both the dropdown and the narrow-viewport sheet form. The menu SHALL contain no `menuitemradio` items (Group sessions by moved to Folder settings). Controls moved to Folder settings (Project setup, the KB action) SHALL keep the tone and `data-action-tone` listed below. `tone` has no effect on a host item that renders through its `node` escape hatch (add-to-workspace), because that node owns its own markup.

**Host item tones:**

| Tone | Items |
|---|---|
| create | Enable OpenSpec for this folder |
| caution | Clean up broken (N); Project setup… (Folder settings) while an update is pending |

All other host items are neutral, including Remove from sidebar (it ends live sessions only after an explicit confirm dialog, which carries the severity; the menu item itself stays neutral), Remove from workspace (it only removes the folder from the workspace list and discards nothing), Project setup… when no update is pending, and the add-to-workspace node item. `danger` is reserved for actions that end a process or discard work.

**First-party plugin tones:**

| Plugin | Tone | Items |
|---|---|---|
| goal | create | New goal |
| automation | create | New automation |
| team | create | Enable team for this folder |
| team | danger | Disable team |
| kb | caution | the KB action control (Folder settings), only while its kind is `index` ("Index now"), `reindex` ("Reindex now") or `retry` ("Retry") |

The KB action item is neutral when its kind is `pin`, `configure`, `missing` or `busy`. The team items Team and Team settings… are neutral.

**Badge colour:** the item badge is 10 px text, so it SHALL use the text-role token `--accent-orange-text`, which reaches at least 4.5:1 on the menu surface in every built-in palette and mode. No host-rendered folder menu element SHALL compute its colour from a raw Tailwind palette class (for example `text-amber-400`). The `node` escape hatch owns its own markup and is excluded.

#### Scenario: Disable team is red
- **WHEN** the folder actions menu opens for a team-managed folder whose team can be disabled
- **THEN** **Disable team** SHALL carry `data-action-tone="danger"` and an `--accent-red-text` icon
- **AND** while hovered, its background SHALL be `--tint-red-bg` and its label `--accent-red-text`

#### Scenario: Remove from workspace stays neutral
- **WHEN** the folder actions menu opens for a folder that belongs to a workspace
- **THEN** **Remove from workspace** SHALL carry no `data-action-tone`

#### Scenario: Project setup is caution only while an update is pending
- **WHEN** the folder's init status reports a pending update
- **THEN** **Project setup…** in Folder settings SHALL carry `data-action-tone="caution"`
- **AND WHEN** no update is pending
- **THEN** it SHALL carry no `data-action-tone`

#### Scenario: KB tone follows the action kind
- **WHEN** the KB section's action kind is `reindex`
- **THEN** its Folder settings control SHALL carry `data-action-tone="caution"`
- **AND WHEN** the kind becomes `pin` ("Pin folder")
- **THEN** the control SHALL carry no `data-action-tone`

#### Scenario: Radio items stay neutral
- **WHEN** the folder actions menu opens
- **THEN** no `menuitemradio` SHALL render and none SHALL carry `data-action-tone`

#### Scenario: Tones render in the sheet form
- **WHEN** the folder actions menu opens as a sheet, because the viewport is narrower than 768 px or shorter than 600 px (for example 1200×560)
- **THEN** **Clean up broken (N)** SHALL still carry `data-action-tone="caution"` with an `--accent-orange-text` icon

#### Scenario: Badge uses the text-role token
- **GIVEN** a contributed menu item shows a badge
- **WHEN** the menu opens
- **THEN** the badge's computed colour SHALL equal the resolved `--accent-orange-text`
- **AND** no host-rendered element of the open menu SHALL carry a raw palette colour class such as `text-amber-400`

### Requirement: Menu offers one-step removal from the sidebar

The menu SHALL end with a **Remove from sidebar** item (`id: remove-from-sidebar`, no tone — it renders neutral), its LAST item, below every group, for a folder that is pinned or owned by a workspace. Activating it SHALL detach the folder from its workspace and unpin it via the existing `remove_folder_from_workspace` / `unpin_directory` messages, as applicable. When any session of the folder has status other than `ended` it SHALL first require confirmation (see scenarios).

#### Scenario: Pinned folder inside a workspace
- **GIVEN** a folder that is in workspace W and also pinned, with only ended sessions
- **WHEN** the user activates Remove from sidebar
- **THEN** `remove_folder_from_workspace` for W and `unpin_directory` SHALL both be sent
- **AND** the folder SHALL leave the default sidebar without archiving any session

#### Scenario: Pinned top-level folder
- **GIVEN** a pinned folder outside any workspace
- **WHEN** the user activates Remove from sidebar
- **THEN** only `unpin_directory` SHALL be sent

#### Scenario: Remove from sidebar is the last item
- **GIVEN** a pinned folder outside any workspace
- **WHEN** the folder actions menu opens
- **THEN** its last item SHALL be "Remove from sidebar" and its first item "Folder settings"

#### Scenario: Live sessions require confirmation
- **GIVEN** a pinned folder with two sessions whose status is not `ended`
- **WHEN** the user activates Remove from sidebar
- **THEN** a confirm dialog SHALL open listing both live sessions
- **AND** nothing SHALL be sent until the user confirms

#### Scenario: Hidden live sessions are included
- **GIVEN** a pinned folder with a live session that the "show hidden" filter hides (headless worker or automation run)
- **WHEN** the user activates Remove from sidebar and confirms
- **THEN** that session SHALL be listed in the dialog and SHALL receive a `shutdown` message like any other live session

#### Scenario: Worktree sessions in the folder's card are included
- **GIVEN** a pinned folder `/repo` whose card also contains a live unpinned worktree session (`gitWorktree.mainPath = /repo`, `cwd = /repo/.worktrees/x`)
- **WHEN** the user activates Remove from sidebar and confirms
- **THEN** that session SHALL be listed in the dialog and SHALL receive a `shutdown` message

#### Scenario: Confirm ends live sessions then removes
- **GIVEN** the confirm dialog for a pinned folder with live sessions A and B
- **WHEN** the user confirms
- **THEN** a `shutdown` message SHALL be sent for every session in the folder's group (same grouping key as the card, including unpinned worktree sessions shown in it) whose status is not `ended` at the moment of confirming (including one that went live after the dialog opened)
- **AND** the removal messages (`remove_folder_from_workspace` / `unpin_directory`, as applicable) SHALL be sent after them

#### Scenario: Long live-session list stays usable
- **GIVEN** a folder with many live sessions (for example 60) with long names
- **WHEN** the confirm dialog opens
- **THEN** every live session SHALL be listed inside a height-capped scrollable container (`max-h-32 overflow-y-auto`, as in `CloseWorktreeDialog`), with long names truncated
- **AND** the Cancel and Confirm buttons SHALL remain visible

#### Scenario: One failing shutdown does not abort the rest
- **GIVEN** the confirm dialog for a folder with live sessions A and B, where sending `shutdown` for A throws
- **WHEN** the user confirms
- **THEN** `shutdown` SHALL still be sent for B, the removal messages SHALL still be sent, and the dialog SHALL close (best-effort, no client ack; the user may retry)

#### Scenario: Shutdown callback unavailable
- **GIVEN** a mount of the folder menu without an `onShutdown` callback and a folder with live sessions
- **WHEN** the menu opens
- **THEN** no Remove from sidebar item SHALL render for that folder
- **AND** a folder with no live sessions SHALL still offer the item

#### Scenario: Dialog outlives the menu
- **GIVEN** the confirm dialog opened from the folder menu
- **WHEN** the menu closes, or the folder leaves the list while the dialog is open
- **THEN** the dialog SHALL remain open until the user confirms or cancels

#### Scenario: Cancel changes nothing
- **GIVEN** the confirm dialog is open
- **WHEN** the user cancels or presses Escape
- **THEN** no message SHALL be sent and the folder SHALL stay in the sidebar

#### Scenario: Confirm dialog is accessible and defaults to Cancel
- **WHEN** the confirm dialog opens
- **THEN** it SHALL expose `role="dialog"` with `aria-modal="true"` and an accessible title
- **AND** keyboard focus SHALL be on Cancel, with Tab contained in the dialog
- **AND** on close, focus SHALL return to the folder's menu trigger (`folder-actions-menu-<cwd>`) when that element is still in the document

#### Scenario: Not offered where there is nothing to remove
- **GIVEN** an unpinned folder outside every workspace
- **WHEN** the menu opens
- **THEN** no Remove from sidebar item SHALL render

#### Scenario: Sessions stay reachable and a new session restores the folder
- **GIVEN** a folder removed from the sidebar
- **WHEN** the user types its path in the Folder filter, or a new session starts in it
- **THEN** the folder SHALL appear again with its sessions intact

### Requirement: Folder settings carries a permanent Project setup control

Folder settings (`directory-settings-page`) SHALL contain a permanently rendered `Project setup…` control with one stable label, and the folder actions menu SHALL NOT contain it. It SHALL render regardless of the directory's setup state, so its position is learnable; its page in Folder settings is to be mocked and approved before build. The control SHALL display the per-artifact tally as `n/N`, including `5/5` for a fully set-up directory. When the checklist is absent (the fail-open shape from a failed probe), the control SHALL render its bare label with no tally rather than a misleading `0/5`.

Division of labour: the **banner carries urgency**, **Folder settings carries availability**. A directory with no banner SHALL still expose this control.

The control SHALL carry a `● update` badge when init-status reports `setupOutdated === true`, and no badge when the field is absent or false.

#### Scenario: Item present on a fully configured directory

- **GIVEN** a directory whose checklist reports every artifact present
- **WHEN** Folder settings opens for it
- **THEN** it SHALL show `Project setup… 5/5`
- **AND** the folder actions menu SHALL NOT contain a Project setup item

#### Scenario: Tally reflects partial state

- **GIVEN** a directory whose checklist reports 3 of 5 present
- **WHEN** Folder settings opens
- **THEN** the control SHALL read `Project setup… 3/5`

#### Scenario: Update badge is driven by setupOutdated

- **GIVEN** a directory reporting `setupOutdated: true`
- **WHEN** Folder settings opens
- **THEN** the control SHALL carry a `● update` badge

#### Scenario: Absent staleness field shows no badge

- **GIVEN** an init-status payload omitting `setupOutdated`
- **WHEN** Folder settings opens
- **THEN** the control SHALL carry no badge

## RENAMED Requirements

- FROM: `### Requirement: Menu carries a permanent Project setup item`
- TO: `### Requirement: Folder settings carries a permanent Project setup control`
