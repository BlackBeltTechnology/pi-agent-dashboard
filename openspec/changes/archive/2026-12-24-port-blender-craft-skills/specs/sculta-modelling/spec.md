## MODIFIED Requirements

### Requirement: Proxied Sculta tools
The `blender-wasm` server SHALL list `sculta_eval`, `sculta_inspect`, `sculta_tx` and `sculta_export`. Each SHALL forward to the same-named tool (`eval`, `inspect`, `tx`, `export`) of one Sculta MCP child, with the child's argument names. Output paths are redirected as the staging requirement says, and `timeoutSec` is not forwarded. Each input schema SHALL accept the child's arguments plus `timeoutSec`.

#### Scenario: Tools listed
- **WHEN** a client sends `tools/list`
- **THEN** the list holds the five `blender_*` tools, `blender_craft`, `sculta_eval`, `sculta_inspect`, `sculta_tx`, `sculta_export` and `render`

#### Scenario: Eval writes a GLB
- **WHEN** `sculta_eval` runs `flange = box(4, 2, 0.4) | cut(cyl(0.5, 1))` with `out: ["parts/flange.glb"]`
- **THEN** the result is not an error and `<root>/parts/flange.glb` is a valid glTF binary

#### Scenario: Schema matches the pinned child
- **WHEN** the contract test lists the pinned Sculta child's tools
- **THEN** every child argument name appears in the matching `sculta_*` schema, and no other argument except `timeoutSec` does
