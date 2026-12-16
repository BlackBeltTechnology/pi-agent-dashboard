# pi-runtime-registry.ps1 — index

Windows L2 (test-plan #X4): real `npm i -g` pi, add the npm `pi.cmd` shim and the package folder (both derive `dist\cli.js` + `dist\index.js`), select via `POST /api/pi/runtime`, assert `tool-overrides.json` pins + spawn consumer version = installed version, reset to Built-in. Needs server on `-Port`. See change: pi-runtime-install-registry.
