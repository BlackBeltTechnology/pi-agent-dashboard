# DOX — packages/ticket-cycle-extension

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `README.md` | Enabling, call examples, filters, `TIX_ROOT`, untrusted text. See change: add-ticket-handling-tool. |
| `package.json` | `@blackbelt-technology/pi-dashboard-ticket-cycle-extension`. `pi.extensions: [./src/index.ts]`. Only dependency `@blackbelt-technology/tix-api`; optional peers pi + typebox. In publish.yml `PACKAGES`. See change: add-ticket-handling-tool. |
| `tsconfig.json` | Extends `tsconfig.base.json`; noEmit typecheck, tests included. See change: add-ticket-handling-tool. |
| `vitest.config.ts` | Aliases `tix-api` + `tix-api/api` to source (`dist/` absent on fresh checkout). Suite also runs in `unit-macos` / `unit-windows` (`scripts/test-selection/os-pool.json`). See change: add-ticket-handling-tool. |
