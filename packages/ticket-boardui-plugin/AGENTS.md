# packages/ticket-boardui-plugin

Read-only board of a folder's `tickets/`. Server reads through `@blackbelt-technology/tix-api/api` only; no `tix` command, no writes. Bundled plugin, id `ticket-boardui`.

| File | Purpose |
|------|---------|
| `README.md` | What the board shows, read-only contract, limits. See change: add-ticket-boardui. |
| `package.json` | Manifest: marker `tickets` → type `tix-tickets`, two claims, four `observe` `routeTiers`, no `requires`. See change: add-ticket-boardui. |
| `tsconfig.json` | Extends root config (its `paths` resolve app-kit source). See change: add-ticket-boardui. |
| `vitest.config.ts` | Node project; client tests opt into jsdom. Aliases worktree sources. See change: add-ticket-boardui. |
