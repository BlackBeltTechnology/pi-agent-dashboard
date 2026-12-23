# packages/tix-api

Git-native ticket format. Library + skill, no pi extension, no kb dependency. Published by hand only.
Follow-up: DOX must skip `tickets/` trees — https://github.com/BlackBeltTechnology/pi-agent-dashboard/issues/1379.

| File | Purpose |
|------|---------|
| `README.md` | Usage, `ReadAdapter`, manual publish. See change: add-ticket-common-format. |
| `package.json` | `@blackbelt-technology/tix-api`; exports `.` → `dist/format/index.js`, `./schemas/*`, `./templates/*`. `yaml` exact pin. `prepare` builds `dist/`. See change: add-ticket-common-format. |
| `tsconfig.build.json` | Emit config; tests excluded. See change: add-ticket-common-format. |
| `tsconfig.json` | Type-check config. See change: add-ticket-common-format. |
| `vitest.config.ts` | Node project; budget files excluded. See change: add-ticket-common-format. |
