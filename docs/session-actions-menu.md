# Session actions menu

Desktop session card. One grouped menu replaces the card action chips.
Change: add-session-actions-flyout. Decisions cited as D1–D13 in `openspec/changes/add-session-actions-flyout/design.md`.

## 1. What it is

- Desktop card right edge: 13×26 pill trigger, centred (`top-1/2`), mirrors left drag bead. `data-testid=session-actions-trigger-<id>`.
- Trigger always visible. Faint at rest (`--text-tertiary` dots, `--border-subtle`). Full emphasis (`--text-secondary`, `--border-primary`) on card hover, focus-visible, `aria-expanded`.
- Inline 3-dot SVG (`fill=currentColor`), not `mdiDotsVertical`.
- 24 px hit box via `::before` spanning [R−19, R+5]. Lives in reserved right gutter: desktop card `pr-[18px]` (was `pr-2`).
- Wrapper class `card-edge-trigger` (`position:absolute; z-index:20` in `index.css`). Mounted last direct child of card `<li>` → last in Tab order.
- Mobile card: unchanged. No menu. `pluginContainer` = `null` when `isMobile`.
- Menu root: `SessionActionsMenu.tsx`, rendered via `LayerPortal` at `z-popover`.
- Items derived by pure `deriveSessionMenu(session, ctx)` in `lib/session/session-menu-items.ts` → `SessionMenuGroup[]`.
- Group order, fixed: `NEXT · SESSION · OPENSPEC · GIT · PLUGINS · VIEW`.
- Empty group omitted. Group title shown. `OPENSPEC` subtitle = change name. `GIT` subtitle = branch.
- `PLUGINS` group rendered by menu host. Testid `session-menu-group-plugins`.
- Dialogs live on per-card dialog host, not inside menu (D3).
- Opening session menu closes folder menu (one open menu, D6).

Entry points (all open same menu, D11):

| Source | Trigger | Focus |
|---|---|---|
| `trigger` | click edge pill `session-actions-trigger-<id>`. Click on hover-opened menu pins it (source → `trigger`). Click on click-opened menu closes it. | moves to first enabled item |
| `hover` | pointer dwell in right strip (see §6) | never moves focus; opener = `null` |
| `contextmenu` | right-click on card | moves to first enabled item, at pointer |
| `keyboard` | `Shift+F10` or `ContextMenu` key on card | moves to first enabled item |

- Right-click on `a` / link: native menu kept.
- Keys inside menu `stopPropagation` so card keydown never sees them.

NEXT:
- At most one item. Emphasised primary.
- Merge wins when merge primary; OpenSpec primary stays reachable in OPENSPEC.

SESSION:
- Resume, Fork, New session, New worktree session, Rename…, Archive session, Exit pi session.
- Each only when control would be offered.
- `New worktree session` omitted when `gitWorktree` set.
- Rename omitted when ended.

OPENSPEC (by attachment state):
- Attached and active in session cwd: lifecycle row (Proposal, Design, Specs, Tasks, Archive) as one `role=group`; then Open change, Verify, Fast-forward, Explore…, Archive anyway….
- Archived, missing, unresolved, or active in main checkout: artifact letters only, then Detach.
- No attached change: Attach change…, New change…, Propose…, Explore… (active sessions only), Bulk archive… (when completed changes exist).
- Readiness gate = OpenSpec subcard gate (`session-card-subcards`):
  - `GLOBAL_OFF`, `OPTED_OUT`, `ABSENT`, `PENDING`: group omitted.
  - `BROKEN`, `STALE`: only Detach, when attached. Else omitted.
  - No `readiness` field (older server): degrades as subcard does.

GIT:
- Commit N changes… (when dirty), Switch branch….
- Worktree actions: Push, Open PR / View PR #N, Merge (not when NEXT), Close worktree….

VIEW:
- One item: `Card sections…` (id `card-sections`, action `openCardSections`) → `/folder/<enc>/settings/cards` of group folder (`gitWorktree.mainPath` for worktree sessions, else session cwd).
- Global defaults: folder page `Edit global defaults →` (`card-sections-open-global`) → `/settings/general?scroll=card-sections-settings`. Settings scrolls `Session card sections` into view, then drops `scroll` param. Back returns to folder page.

Stays on card (not moved into menu):
- MEMORY subcard content.
- `session-card-badge` claims in STATUS (per-session badges only; machine-wide status chips live in `app-bar-status`).
- Worktree card-section claims (e.g. KB re-index).
- Clickable status segments: mirrored in menu as `session-menu-segment-<id>`; skipped artifact inert in menu.

## 2. Data and slot flow

```mermaid
flowchart LR
  subgraph Sources["Derivers (reused)"]
    OS["deriveOpenSpecActions + attachment resolution"]
    WT["deriveWorktreeActions"]
    MP["isMergePrimary"]
    SV["card-section visibility + plugin section filter"]
  end
  SF["session fields + handlers"] --> D["deriveSessionMenu(session, ctx)"]
  OS --> D
  WT --> D
  MP --> D
  SV --> D
  D --> M["SessionActionsMenu (LayerPortal, z-popover)"]
  CL["session-card-action-bar claims and intents (always mounted)"] --> SL["SessionCardActionBarSlot"]
  SL --> PC["pluginContainer div (detached while closed)"]
  PC -->|"appended into PLUGINS group on open"| M
  T1["trigger button"] --> M
  T2["hover strip (SessionList listener)"] --> M
  T3["contextmenu / Shift+F10"] --> M
  M -->|"onSelect"| H["existing handlers + per-card dialog host"]
```

- Container created once per card: `useMemo(() => document.createElement("div"))`. Never in DOM while closed.
- Portal target: `createPortal(..., pluginContainer)` in `SessionCard.tsx`.
- Inside portal: `ActionListMenuContext.Provider` → `<div data-plugin-group onClick=stopPropagation>` → `SessionCardActionBarSlot`.
- Menu `useLayoutEffect` appends container into `data-session-menu-plugins`. Cleanup removes it when `parentNode === host`.

## 3. Plugin author contract

No new API. Existing `session-card-action-bar` claims and intents.

- Claims stay mounted for card lifetime. Not mounted per menu open.
- Output renders only in menu PLUGINS group. Not on card.
- Each plugin wrapped in labelled `role="group"` (`wrapPlugin` in `slot-consumers.tsx`).
- Prefer `ui:action-list` intents. Render as `role="menuitem"` via `ActionListMenuContext` (`client-utils/src/ActionList.tsx`).
- React claim output: focusable controls join menu arrow-key order (APG roving focus).
- Enabled `button`, `a[href]`, `[role='menuitem']` activated in PLUGINS → menu closes (`close(false)`). Card never selected (click stopPropagation).
- Disabled items: `aria-disabled`, stay focusable, inert.
- Claim-owned dialogs survive menu closing. Dialogs use `DialogPortal` to `body`, outside detached container.
- Per-plugin visibility: `isPluginVisible` = `usePluginSectionFilter("actionbar", folderKey)`. Card-section id `actionbar-<pluginId>`. Filters claims and intents.
- Container detached while menu closed. Claim must not measure layout (no `getBoundingClientRect` / `offsetWidth` at mount).
- Throwing claim contained by per-claim `SlotErrorBoundary`. Other plugins unaffected.
- PLUGINS heading hidden when container has no element children. Checked on open; kept current by `MutationObserver` (`childList`, `subtree`, `characterData`) while open.
- Empty output → `hidden` attribute on group. No heading text.

## 4. Flows example

Flows contributes only the flowless entry point to the menu. Flow actions (Run, Open, Edit…, Delete) live in the FLOWS dock chip and panel headers. See change: flows-dock-chip-and-panel-actions.

| Claim | Slot | Renders | Gate |
|---|---|---|---|
| `SessionFlowMenuClaim` | `session-card-action-bar` | New flow…; "Turn on edit mode for this project" (flowless sessions only) + dialogs | `flowsActionsAvailable(sessionId)` |
| `SessionFlowActionsClaim` | `session-card-flows` (FLOWS subcard) | `FlowActivityBadge`: status + abort only | `shouldRenderFlowsSubcard(session)` |

- Flow list source: `useFlowCatalog(sessionId)` (`flow_catalog`). Core `flows_list` removed.
- `flowsActionsAvailable(id)`: `hasFlowsCommand(commandsList)` OR `sessionHasFlowEvents(id)`.
- `hasFlowsCommand`: `flows` or `flows:*`. Ignores `flows:new`.
- `shouldRenderFlowsSubcard(session)` = `sessionHasFlowEvents(session.id)` (any flow event).
- Edit-mode reconcile hosted by `SessionFlowMenuClaim` (moved from `SessionFlowActionsClaim`).
- Files: `packages/flows-plugin/src/client/{SessionFlowMenuClaim,SessionFlowActions,flowsActionsGate,shouldRender}.ts(x)`.

## 5. Test hooks

| Testid | Element |
|---|---|
| `session-actions-trigger-<id>` | card-edge pill trigger |
| `session-actions-menu-<id>` | menu panel (`role="menu"`) |
| `session-menu-group-<groupId>` | group wrapper; `groupId` ∈ `next`, `session`, `openspec`, `git`, `view` |
| `session-menu-group-plugins` | PLUGINS group |
| `session-menu-item-<id>` | item (override via `item.testId`) |
| `session-menu-more-<groupId>` | inline `More…` expander (≥ 2 rare items) |
| `session-menu-reason-<id>` | disabled-reason text |
| `session-menu-lifecycle` | lifecycle artifact row |
| `session-menu-segment-<id>` | lifecycle segment (`proposal`, `specs`, `archive`, …) |
| `session-card-spawn-sibling` | legacy: New session item |
| `session-card-spawn-worktree` | legacy: New worktree session item |

- Legacy spawn ids preserved via `testId` on items in `session-menu-items.ts`.
- Test files: `components/session/__tests__/SessionActionsMenu.test.tsx`, `SessionList.actions-menu.test.tsx`, `lib/session/__tests__/session-menu-items.test.ts`.

## 6. Hover strip and tuning

`session-hover-intent.ts` (single module, constants only):

| Constant | Value | Role |
|---|---|---|
| `HOVER_STRIP_PX` | 32 | right-edge strip width |
| `HOVER_DWELL_MS` | 300 | dwell before open |
| `HOVER_SPEED_CUTOFF` | 0.4 px/ms | open only if speed below |
| `HOVER_SPEED_WINDOW_MS` | 100 | speed sample window |
| `HOVER_CLOSE_GRACE_MS` | 300 | close delay outside card ∪ gap ∪ menu |

- Listener: one `pointermove` on `document`, created by `SessionList` (`createHoverIntent(document, …)`).
- Active only when `(hover: hover) and (pointer: fine)` matches.
- Card lookup: `closest('[data-session-card]')`. Rect read ≤ once per frame.
- Skipped when: target in `button, a`; renaming or dragging; click-opened menu open; `[role='dialog'][aria-modal='true']` present.
- Bridge: union rect of card + gap + menu. Keeps menu open while pointer crosses gap.
- Only open/close touch React state. Refs for everything else.
- Speed: ring buffer of last `HOVER_SPEED_WINDOW_MS` samples.
- Tuning: retune constants from accidental-open rate. No spec or task change needed.

Rejected:
- Invisible overlay per card. Would steal clicks from ✕, Archive, stepper.
- Per-card listeners. N listeners, N rect reads per frame.
