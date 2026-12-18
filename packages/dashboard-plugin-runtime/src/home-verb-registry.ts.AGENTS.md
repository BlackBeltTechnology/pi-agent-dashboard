# home-verb-registry.ts — index

Home-frame verb handler registry (D10). `registerHomeVerbHandler(pluginId, {verb, tiers, validate, handle})` (one per verb; other plugin refused + logged), `unregisterHomeVerbHandler`, `getHomeVerbHandler(verb)` (read per message). `HomeVerbContext{dir,tier,navigate}`. HomeFrame enforces `tiers` before `validate`. Exported via `./host`. See change: extract-roles-from-core (task 2.6).

`setHomeVerbEnabledSet(ids|null)`: `getHomeVerbHandler` skips a disabled plugin's handler (verb then takes the unhandled path). See change: extract-roles-from-core (P4).

`registerHomeVerbHandler` refuses (false + one warn) any core verb in `HOME_FRAME_VERBS` except `applyRolePreset`: the registry runs before the built-in verbs, so a plugin handler would replace the host's tier gate (e.g. `spawn` confirm). See change: extract-roles-from-core (task 6.5).
