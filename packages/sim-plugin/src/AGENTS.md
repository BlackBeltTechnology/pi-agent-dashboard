# DOX — packages/sim-plugin/src

| File | Purpose |
|------|---------|
| `i18n.ts` | Eager `catalog` (zh-CN + hu, identical keys; English at the call sites): sidebar tile keys ONLY, because it ships in the cold index chunk. Everything else → `client/page-i18n.ts`. See change: add-self-improvement-memory, redesign-sim-page-and-agent-checks. |
