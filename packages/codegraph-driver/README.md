# @blackbelt-technology/pi-dashboard-codegraph-driver

Pure CLI adapter for the [CodeGraph](https://github.com/colbymchenry/codegraph) binary — the **code plane** of the dashboard.
It resolves the binary (override → `PATH` → npm global prefix), spawns it with an argument vector only
(never a shell string, `CODEGRAPH_NO_DAEMON=1`, telemetry off), and wraps `init` / `sync` / `index` /
`status --json` / `explore`.

No pi imports and no dependency on the kb packages: the code plane is independent of the docs plane.
Shared by `codegraph-extension` (the `codegraph_explore` tool) and `codegraph-plugin` (dashboard UI + API).
