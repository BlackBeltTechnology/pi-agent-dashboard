# DOX — packages/welcome/content

Content data + pure logic the chapters need, kept outside `src/` (design D10). User-visible text is NOT here: it lives in the `src/i18n` catalogs. Tested by `src/__tests__/role-presets.test.ts`. One row per file.

| File | Purpose |
|------|---------|
| `role-presets.ts` | Pure preset resolver. `resolvePreset(preset, models)` → `{roles, picks, unresolved}`; `PRESET_IDS` quality/balanced/budget. Rules: hard requirement filter (`vision` ⇒ `input` has `image`) → `review` avoids the `coding` family when another exists → size class by cost band with nearest-class fallback → reasoning-first, then dearest (cheapest for S) → thinking suffix only on reasoning models, capped per preset. Unpriced models only as last resort. Deterministic, no I/O. `roles` is the `applyRolePreset` payload (prefill only). See change: add-welcome-tutorial. |
| `roles.ts` | Data: `SIZE_CLASSES` L/M/S, `COST_BANDS` (USD per 1M output tokens: M ≥ 4, L ≥ 20), `sizeClassOf(costIn, costOut)` (null = unpriced), `ROLE_NAMES` (8 documented roles), `ROLE_HINTS` (type, size, thinking, `requiresInput`), `CUSTOM_ROLE_EXAMPLES` (`cheap`, `default`: examples only, never roles). See change: add-welcome-tutorial. |
