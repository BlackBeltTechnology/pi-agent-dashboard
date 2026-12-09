# kb-stale-resolve-contrast.spec.ts — index

L3 (NOT run until the docker harness is up). #F15: the resolve confirm in ready/no-fast-role/no-baseline-only/no-subagents/subagents-unknown/low-limit/counting/failed/offline × `{base,dark}`,`{base,light}`,`{nord,dark}`; `measureText` + `contrastFailures` + `sizeFailures` on the dialog must be empty. See change: redesign-kb-folder-page-and-stale-resolver.

Run notes: `failed` settles on `kb-resolve-failed` (the accepted mock keeps `kb-resolve-counting` in that state); `offline` drives the real signal (host websocket status) with a `routeWebSocket` that closes the live sockets and refuses reconnects — `setOffline` alone leaves an open socket alive. Warning-notice links use `--severity-warning-fg` (`--link` failed 4.5:1 in base-light/nord-dark).
