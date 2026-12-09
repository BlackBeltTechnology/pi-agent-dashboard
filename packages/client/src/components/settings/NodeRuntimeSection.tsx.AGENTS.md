# NodeRuntimeSection.tsx — index

Settings → Developer Node family picker (mounted between `PiRuntimeSection` and `ToolsSection`). Fetches `/api/node/installs`; renders candidates (entry-bearing only), coherence report (mismatch names deviator+root via `node-runtime-mismatch`; hand-set overrides listed), migration-adopted selection. Apply = ONE `POST /api/node/installs/select` (whole family written atomically); confirm block restates hand-set deviations pre-write, preserved unless explicitly discarded. See change: add-node-runtime-family-selection.
