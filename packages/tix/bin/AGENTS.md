# packages/tix/bin

| File | Purpose |
|------|---------|
| `tix.mjs` | Shim. Runs `dist/cli/main.js`, sets `process.exitCode`. No build → `external-tool` envelope with `--json`, exit 4. Other import errors thrown as is. See change: ticket-handler-cli. |
