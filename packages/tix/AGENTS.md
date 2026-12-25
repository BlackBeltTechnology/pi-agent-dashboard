# packages/tix

`tix` command + `ticket-cycle` skill. Thin over `@blackbelt-technology/tix-api`; no ticket logic. Published by CI (`publish.yml`) after `tix-api`, same version.

| File | Purpose |
|------|---------|
| `README.md` | User guide: install, versions through npm, identity, editor, config changes, base check, LFS, time limits, publishing. See change: ticket-handler-cli. |
| `package.json` | `bin.tix`; exports `./cli-schemas/*`; one runtime dep, `tix-api` pinned exactly (`sync-versions.js` keeps the pin). See change: ticket-handler-cli. |
| `tsconfig.build.json` | Emit config: `src/` → `dist/`, tests excluded. See change: ticket-handler-cli. |
| `tsconfig.json` | Type-check config, `test-support/` included. See change: ticket-handler-cli. |
| `vitest.config.ts` | Aliases `tix-api` to source for in-process tests; global setup builds `dist/` when stale. See change: ticket-handler-cli. |
