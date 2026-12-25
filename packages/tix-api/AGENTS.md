# packages/tix-api

Git-native tickets: format core (`src/format/`) + operations (`src/api/`). Library, no skill (moved to `packages/tix`), no pi extension, no kb dependency. Published by CI (`publish.yml`).
Follow-up: DOX must skip `tickets/` trees — https://github.com/BlackBeltTechnology/pi-agent-dashboard/issues/1379.

| File | Purpose |
|------|---------|
| `README.md` | Usage of `./api` and the core; server rules (authorisation, untrusted text, workers); publishing. See change: add-ticket-common-format, add-ticket-api. |
| `package.json` | `@blackbelt-technology/tix-api`; exports `.` → `dist/format/index.js`, `./api` → `dist/api/index.js`, `./schemas/*`, `./templates/*`. `yaml` exact pin. `prepare` builds `dist/`. See change: add-ticket-common-format, add-ticket-api. |
| `tsconfig.build.json` | Emit config: `src/` only, tests excluded. See change: add-ticket-common-format, add-ticket-api. |
| `tsconfig.json` | Type-check config, `test-support/` included. See change: add-ticket-common-format, add-ticket-api. |
| `vitest.config.ts` | Node project; budget files excluded. See change: add-ticket-common-format. |
