# Spec Delta

## ADDED Requirements

### Requirement: `app-bar-status` slot hosts machine-wide plugin status

`SLOT_DEFINITIONS` SHALL contain `app-bar-status` with multiplicity `many` and payload tier `react-only`. It SHALL be classified predicate-irrelevant (`SlotPredicateInput` resolves to `never`). Its `SlotPropsMap` entry SHALL be `{ pluginContext }` with no session. The manifest validator SHALL reject an `app-bar-status` claim that declares `predicate` or `shouldRender`. Contributions SHALL be ordered by plugin priority, then plugin id.

#### Scenario: Slot definition exists
- **WHEN** the slot registry is initialized
- **THEN** `SLOT_DEFINITIONS` SHALL contain `app-bar-status` with multiplicity `many` and payload tier `react-only`

#### Scenario: Predicate input is never
- **WHEN** type-checking `SlotPredicateInput<"app-bar-status">`
- **THEN** the resolved type SHALL be `never`

#### Scenario: Gate on the claim is rejected
- **WHEN** a plugin manifest declares `{ "slot": "app-bar-status", "component": "X", "shouldRender": "isActive" }`
- **THEN** manifest validation SHALL fail with an error naming the claim index, the slot and `shouldRender`

#### Scenario: Props carry no session
- **WHEN** an `app-bar-status` contribution renders
- **THEN** it SHALL NOT receive a `session` prop, and the plugin context hooks SHALL resolve to its own plugin

### Requirement: `app-bar-status` is mounted once at shell level

The client source SHALL declare exactly one mount of the slot, shown in the sidebar app bar, and at most one instance SHALL be visible at a time. The session-list preview in Settings SHALL NOT mount it. The mount SHALL render the same contributions regardless of the selected session or the session count.

#### Scenario: Single mount
- **WHEN** static analysis scans the client source
- **THEN** exactly one `<AppBarStatusSlot` JSX mount SHALL exist, and its output SHALL render inside the sidebar app bar

#### Scenario: Settings preview shows no chips
- **GIVEN** a plugin contributes a chip
- **WHEN** the session-card preview in Settings renders its example session list
- **THEN** the preview SHALL contain no `app-bar-status` contribution

#### Scenario: Independent of sessions
- **GIVEN** a plugin claims `app-bar-status` with a component rendering one chip, and the desktop sidebar is expanded
- **WHEN** the dashboard shows 0, 1 or 12 sessions, with or without a selected session
- **THEN** exactly one visible instance of that chip SHALL render

### Requirement: `AppBarStatusSlot` renders registry claims

The runtime SHALL export an `AppBarStatusSlot` consumer from its host entry. It SHALL subscribe to slot-claims invalidation and render every active `app-bar-status` registry claim, not IntentStore contributions, with the standard per-claim wrapping (error boundary, Suspense, plugin context layer). A contribution that renders nothing SHALL leave no element, gap or divider behind.

#### Scenario: Empty contribution leaves no trace
- **WHEN** every `app-bar-status` contribution renders `null`
- **THEN** row 1 of the app bar SHALL contain no element from the slot

#### Scenario: Failing contribution is contained
- **WHEN** one `app-bar-status` contribution throws during render
- **THEN** the other contributions and the rest of the app bar SHALL keep rendering

### Requirement: App-bar chip primitive matches the header icon-button recipe

The runtime SHALL export an `AppBarChip` button primitive with the sidebar header's icon-button recipe (28 px square, 18 px glyph). It takes `label`, `icon`, optional `tone` (`neutral` | `active` | `attention` | `off`), `count` and `testId`, plus native button and ARIA props, and forwards its ref. `label` SHALL be its accessible name and tooltip. The tone dot and count SHALL be hidden from assistive technology; their meaning SHALL be in `label`.

#### Scenario: Recipe and accessible name
- **WHEN** a contribution renders `AppBarChip` with label `OBS: recording` and tone `active`
- **THEN** the button SHALL be 28 × 28 px with an 18 px glyph, its accessible name SHALL be `OBS: recording`, and a status dot SHALL be visible

#### Scenario: Menu trigger props pass through
- **WHEN** a contribution renders `AppBarChip` with a ref, `aria-haspopup="menu"` and `aria-expanded=true`
- **THEN** the ref SHALL point at the button, the button SHALL carry both attributes, and it SHALL show the header recipe's open-state fill

### Requirement: Every `session-card-badge` claim is reviewed as per-session

The repository SHALL keep a checked-in list of `{ pluginId, component, reason }` rows, one per in-repo `session-card-badge` claim, where `reason` says why the badge is per-session. A test SHALL fail when a manifest claim has no row (naming the plugin and component, and pointing to `app-bar-status` for machine-wide state) and when a row matches no claim.

#### Scenario: New card badge without a review row
- **WHEN** a plugin adds a `session-card-badge` claim and no list row names it
- **THEN** the test SHALL fail naming that plugin and component and pointing to `app-bar-status`

#### Scenario: Stale row
- **WHEN** a list row names a plugin and component with no `session-card-badge` claim
- **THEN** the test SHALL fail naming the row

#### Scenario: Reviewed claims pass
- **WHEN** the goal, automation and agent-teams badges each have a row and no other claim exists
- **THEN** the test SHALL pass

## MODIFIED Requirements

### Requirement: Slot taxonomy is a frozen, named list

The dashboard SHALL expose a fixed set of named slots, defined as a TypeScript union in `@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-types.ts`. Each slot SHALL have a stable string id and a typed payload contract. Slot ids SHALL NOT be renamed or removed within a major version.

The slot taxonomy SHALL include at minimum:

```ts
type SlotId =
  // first-party React-targeted slots
  | "sidebar-folder-section"
  | "session-card-badge"
  | "session-card-action-bar"
  | "session-card-flows"
  | "session-card-memory"
  | "workspace-action-bar"
  | "composer-context-group"
  | "content-view"
  | "content-header-sticky"
  | "content-inline-footer"
  | "app-bar-status"
  | "anchored-popover"
  | "command-route"
  | "settings-section"
  | "tool-renderer"
  // descriptor-renderable slots (shared with extension-ui-system)
  | "management-modal"
  | "footer-segment"
  | "agent-metric"
  | "breadcrumb"
  | "gate"
  | "toast"
  | "rjsf-form";
```

Each slot id SHALL be associated with a payload type and a `multiplicity` (`one` | `many` | `one-active`).

#### Scenario: Slot id is referenced via type import

- **WHEN** a plugin or shell component declares a claim on a slot
- **THEN** the slot id SHALL be passed as a typed `SlotId` value, not as a free string, so renames produce TypeScript errors.

#### Scenario: Adding a new slot is a minor version bump

- **WHEN** a new slot id is added to the union
- **THEN** the change SHALL be a minor (non-breaking) version of `pi-dashboard-shared`, since existing plugins that don't reference the new slot are unaffected.

#### Scenario: Removing a slot is a major version bump

- **WHEN** a slot id is removed
- **THEN** the change SHALL be a major version, and plugins claiming that slot fail to load with an explicit error.
