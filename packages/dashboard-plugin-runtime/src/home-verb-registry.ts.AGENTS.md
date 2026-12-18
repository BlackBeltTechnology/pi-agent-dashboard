# home-verb-registry.ts — index

Home-frame verb handler registry (D10). `registerHomeVerbHandler(pluginId, {verb, tiers, validate, handle})` (one per verb; other plugin refused + logged), `unregisterHomeVerbHandler`, `getHomeVerbHandler(verb)` (read per message). `HomeVerbContext{dir,tier,navigate}`. HomeFrame enforces `tiers` before `validate`. Exported via `./host`. See change: extract-roles-from-core (task 2.6).
