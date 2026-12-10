# DOX — packages/welcome/capture

Screenshot capture inputs. The runner (task 5.5) reads the manifest; task 5.4 fills fixture-specific details. One row per file.

| File | Purpose |
|------|---------|
| `shots.manifest.ts` | Shot manifest SKELETON (design D8): `SHOTS` entries `{id, route, viewport, setup, anchor, mask, mock, requires?, crop?}`, `SHOT_IDS`, `SHOT_MANIFEST_VERSION` (bump when an id/route/crop changes), `tour(id)` selector helper. Ids: `anatomy`, `anatomy-mobile`, `directory-card`, `add-folder-dialog`, `session-header`, `composer-status`, `editor-rail`, `goals-board` (requires `goal`), `automations-board` (requires `automation`), `flow-dashboard` (requires `flows`), `openspec-board`, `pairing-dialog`. Folder-tile setups (`D-folder-group >> text=Goals`) are best effort until 5.4. Anchors typed from `src/tour-anchors.ts`. Gate: `src/chapters/__tests__/figures.test.ts`. See change: add-welcome-tutorial. |
