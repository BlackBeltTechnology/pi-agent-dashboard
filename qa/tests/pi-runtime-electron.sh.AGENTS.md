# pi-runtime-electron.sh — index

macOS packaged-app check (test-plan #X6): direct-exec `.app` (SKIP when absent), `npm i -g` pi, add it via `POST /api/pi/installs`, select → `/api/pi/installs` spawn path outside the bundle; select Built-in (null) → spawn path back under `.app/Contents/Resources/`. Control requests via `pi-dashboard api` (local proof; SKIP when the CLI is absent); health polls bounded by `--connect-timeout 2 --max-time 5`. Trap resets selection + kills the app. See change: pi-runtime-install-registry.
