# pi-runtime-electron.sh — index

macOS packaged-app check (test-plan #X6): direct-exec `.app` (SKIP when absent), `npm i -g` pi, add it via `POST /api/pi/installs`, select → `/api/pi/installs` spawn path outside the bundle; select Built-in (null) → spawn path back under `.app/Contents/Resources/`. Trap resets selection + kills the app. See change: pi-runtime-install-registry.
