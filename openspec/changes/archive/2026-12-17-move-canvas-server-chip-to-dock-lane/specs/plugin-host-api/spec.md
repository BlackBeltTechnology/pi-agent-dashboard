# Spec Delta

## ADDED Requirements

### Requirement: Dock surface support in the runtime API

The public runtime surface SHALL add `useDockSurface()` and its input type. The change SHALL include a host API minor version bump, one minor above `PLUGIN_HOST_API_VERSION` at merge time, and a refreshed surface snapshot. `useDockSurface()` SHALL return a function that takes `{ sessionId, key, title, detail?, icon?, action?: { label, onActivate }, onDismiss?, ttlMs? }` and returns an end function. The behaviour of the surfaced row is defined by `composer-dock-surfacing`. Without a host that provides dock surfacing, the hook SHALL return a request function that does nothing and returns a no-op end function, as `useShellToast()` does without a tray.

#### Scenario: Snapshot records the new export
- **WHEN** the host API surface check runs after this change
- **THEN** `useDockSurface` and its input type SHALL be recorded in `host-api-surface.json`
- **AND** the recorded version SHALL be one minor above the version before the change

#### Scenario: Plugin declaring the new minor range
- **WHEN** a pi-package plugin declares a caret range at the new minor version and the host runs that version
- **THEN** the plugin SHALL be compatible and load

#### Scenario: Old host refuses a plugin that needs surfacing
- **WHEN** a pi-package plugin declares a caret range at the new minor version and the host runs the previous minor
- **THEN** the plugin SHALL be incompatible with reason `host-api`

#### Scenario: No host surfacing is a no-op
- **WHEN** a plugin component rendered without a dock-surfacing host calls `useDockSurface()` and requests a surface
- **THEN** nothing SHALL render, nothing SHALL throw, and calling the returned end function SHALL do nothing

## MODIFIED Requirements

### Requirement: Public surface v1 members

The v1 members of `public.ts` SHALL be: i18n, settings kit, plugin config/send/message hooks, `usePluginLogger`, `usePluginRouter`, session read hooks including `useSessionEvents`, folder-menu hooks, action and route helpers, `bumpSlotClaimsVersion`, `PLUGIN_HOST_API_VERSION`, `satisfiesHostApi`, `SlotPill`, `RoleRef`, `copyText`, `oauthFlowClient`, `lazyClaim`, `useDockSurface` with its input type, the UI primitive registry API, the status pill view (`StatusPillView`, `PILL_STATES`, `PillState`, `StatusGlyphEntry`), and the `SessionEventReducerSlice` / `ToolRowFinalizer` types.

#### Scenario: Plugin context API members are public
- **WHEN** a runtime-loaded plugin imports `usePluginLogger`, `usePluginRouter` and `useSessionEvents` from the runtime root
- **THEN** each import SHALL resolve through the import map, and each name SHALL be recorded in the surface snapshot

#### Scenario: Runtime plugin reads the host's version
- **WHEN** a runtime plugin built against host API `1.0.0` reads `PLUGIN_HOST_API_VERSION` from the runtime root on a host at `1.3.0`
- **THEN** it SHALL read `1.3.0`

#### Scenario: Status pill view is public
- **WHEN** a runtime-loaded plugin imports `StatusPillView` and `PILL_STATES` from the runtime root
- **THEN** each import SHALL resolve through the import map, and each name SHALL be recorded in the surface snapshot

#### Scenario: Dock surface hook is public
- **WHEN** a runtime-loaded plugin imports `useDockSurface` from the runtime root
- **THEN** the import SHALL resolve through the import map, and the name SHALL be recorded in the surface snapshot
