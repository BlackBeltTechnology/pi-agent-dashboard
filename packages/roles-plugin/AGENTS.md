# DOX — packages/roles-plugin

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `package.json` | Manifest: `settings-section` claim `BuiltInRolesSettings` (`tab` general, inert) with `nav { group: models, label: "Model roles", description }` → promoted into Settings ▸ Models. See change: promote-model-roles-settings. P6: `routeTiers` (POST `/api/plugins/roles/{batch,preset,remove-role}` operate, GET `/feed` observe) + `mcpDenylist` prefix `/api/plugins/roles/`. See change: extract-roles-from-core. |
| `README.md` | Package overview. Built-in roles settings UI (`settings-section` slot). Carries the bundled-plugin caveat: discovered by the `packages/*` build scan, NOT from `node_modules`. |
| `src/RolesSettingsSection.tsx` | Roles editor for Settings ▸ Models ▸ Default model & roles (and the roles plugin page): role pills, preset chips, per-role model picker. Calm unassigned note (no warning banner) + one footer row (`addRoleControl` left, `Presets` chips + save right, `data-testid="roles-footer"`). Testids: `roles-settings`, `roles-settings-unassigned-note`, `roles-row-<role>`, `roles-add-custom`, `roles-preset-*`. See change: redesign-settings-ux-and-onboarding. Preset delete asks `window.confirm` first (#1238). |
| `vitest.config.ts` | Vitest config for roles-plugin. `include` `src/**/__tests__/**/*.test.{ts,tsx}`, `environment` `jsdom`, `pool` `forks`, `maxWorkers` `PARALLEL_MAX_WORKERS`, `globalSetup` `setup-home.ts`. Uses `@vitejs/plugin-react`. |
