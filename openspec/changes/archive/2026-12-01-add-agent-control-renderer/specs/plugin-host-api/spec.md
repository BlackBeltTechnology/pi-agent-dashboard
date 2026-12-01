## MODIFIED Requirements

### Requirement: Public surface v1 members

The v1 members of `public.ts` SHALL be: i18n, settings kit, plugin config/send/message hooks, `usePluginLogger`, `usePluginRouter`, session read hooks including `useSessionEvents`, folder-menu hooks, action and route helpers, `bumpSlotClaimsVersion`, `PLUGIN_HOST_API_VERSION`, `satisfiesHostApi`, `SlotPill`, `RoleRef`, `copyText`, `oauthFlowClient`, `lazyClaim`, the UI primitive registry API, the status pill view (`StatusPillView`, `PILL_STATES`, `PillState`, `StatusGlyphEntry`), and the `SessionEventReducerSlice` / `ToolRowFinalizer` types.

#### Scenario: Plugin context API members are public
- **WHEN** a runtime-loaded plugin imports `usePluginLogger`, `usePluginRouter` and `useSessionEvents` from the runtime root
- **THEN** each import SHALL resolve through the import map, and each name SHALL be recorded in the surface snapshot

#### Scenario: Runtime plugin reads the host's version
- **WHEN** a runtime plugin built against host API `1.0.0` reads `PLUGIN_HOST_API_VERSION` from the runtime root on a host at `1.3.0`
- **THEN** it SHALL read `1.3.0`

#### Scenario: Status pill view is public
- **WHEN** a runtime-loaded plugin imports `StatusPillView` and `PILL_STATES` from the runtime root
- **THEN** each import SHALL resolve through the import map, and each name SHALL be recorded in the surface snapshot

## ADDED Requirements

### Requirement: Agent-teams keeps its look on the shared pill view

The runtime SHALL export the pill states, a glyph-and-tone entry type and the pill component through `public.ts`; the label SHALL be a component prop. The agent-teams plugin SHALL keep its tables and `textKey` entries in `status-map.ts` and render them through the shared component with unchanged markup (tone, glyph, label, test ids).

#### Scenario: Member pill unchanged
- **WHEN** the Team view renders a `busy` member before and after the move
- **THEN** the pill's rendered markup SHALL be identical
