## ADDED Requirements

### Requirement: `folder-settings-page` slot

The slot taxonomy SHALL include `folder-settings-page`: a React-payload slot with at most one claim per plugin, predicate-irrelevant (`SlotPredicateInput` = `never`, as for `settings-section`). The host renders the page frame through `FolderSettingsPageProvider`, exported from `./host`. A claim SHALL declare `label` and `component`, and MAY declare `description`, `icon` (mdi path) and `badgeComponent`. `component` and `badgeComponent` SHALL receive `{ cwd }`. The manifest validator SHALL accept `description`, `icon` and `badgeComponent` on this slot. Like every claim error, an invalid claim rejects the plugin's manifest. A component that throws renders nothing, through the per-claim error boundary.

#### Scenario: Slot defined
- **WHEN** type-checking `SLOT_DEFINITIONS` and `SlotPropsMap`
- **THEN** `folder-settings-page` exists with a React payload, `SlotPredicateInput` `never` and props `{ cwd: string }`

#### Scenario: Second claim from one plugin
- **WHEN** one manifest declares two `folder-settings-page` claims
- **THEN** the manifest validator reports the second claim and the plugin is not loaded

#### Scenario: Claim without label
- **WHEN** a manifest declares a `folder-settings-page` claim without `label`
- **THEN** the manifest validator reports the claim and the plugin is not loaded

#### Scenario: Component receives the folder
- **GIVEN** the kb plugin claims `folder-settings-page`
- **WHEN** Folder settings for `/Users/robson/Project/pi-agent-dashboard` opens it
- **THEN** the component renders with `cwd === "/Users/robson/Project/pi-agent-dashboard"`

### Requirement: Plugins can raise a host toast

The plugin runtime SHALL export `useShellToast()`. It returns a function that accepts `{ text, variant?, action?: { label, onClick }, noAutoDismiss? }` and shows that message in a plugin toast tray. The host SHALL mount the tray in both the desktop and the mobile layout and supply the implementation through `PluginContextProvider`. Without a host it SHALL be a no-op that never throws. The App-level toast tray SHALL be unchanged.

#### Scenario: Toast with an action on desktop
- **WHEN** a plugin calls the function with `{ text: "Started \"KB: resolve 36 stale rows\"", variant: "success", noAutoDismiss: true, action: { label: "Open", onClick } }` in the desktop layout
- **THEN** the message is visible with an Open button (`toast-action`), and activating Open calls `onClick` and closes the toast

#### Scenario: No host
- **WHEN** `useShellToast()` is called under a `PluginContextProvider` that supplies no toast
- **THEN** calling the returned function does nothing and throws nothing
