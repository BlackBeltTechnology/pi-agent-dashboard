## ADDED Requirements

### Requirement: Craft skills ship in the blender package
The package `@blackbelt-technology/pi-dashboard-blender` SHALL ship eight skills (`blender-hard-surface-modeling`, `blender-reference-modeling`, `blender-materials-texturing`, `blender-lighting-render`, `blender-camera-cinematography`, `blender-object-animation`, `blender-human-character`, `blender-character-animation`) registered in `package.json` `pi.skills`, each with a `SKILL.md` whose commands use `pi-blender craft` / `blender_craft` only.

#### Scenario: Skills are discoverable after install
- **WHEN** the package is installed and pi loads its skills
- **THEN** all eight skill names SHALL resolve alongside `blender`
- **AND** no `SKILL.md` SHALL reference the `bx` Python package, `<package>/skills/` paths or `blender -b --python`

### Requirement: Specs are validated by the skill and are data, never code
Skill scripts SHALL validate the staged spec and report failures as `BX_RESULT` with `error: "spec-invalid"` and the failing path. The runner SHALL pass spec content as a staged JSON file and SHALL NOT interpolate any spec value into Python source.

#### Scenario: Invalid spec
- **GIVEN** a hard-surface part spec with a negative `size`
- **WHEN** `pi-blender craft` runs it
- **THEN** it SHALL exit with `spec-invalid` naming the failing path

#### Scenario: Hostile string in a spec
- **GIVEN** a part `id` of `x"); __import__("os").system("true") #`
- **WHEN** the part is built
- **THEN** the object SHALL carry that literal name (or be rejected) and no code from the string SHALL execute

### Requirement: The same skill files run on both backends
The runner SHALL stage a skill's Python tree and shared `bx` to the selected backend and execute the named script there, so a script SHALL behave the same on WASM and native Blender unless the capability matrix says otherwise.

#### Scenario: Same script, two backends
- **GIVEN** the `bracket` hard-surface example
- **WHEN** run with `--backend wasm` and `--backend native`
- **THEN** both SHALL report manifold true and dimensions within 0.5 mm

### Requirement: Backend capabilities are explicit
Every craft feature SHALL be declared `wasm`, `native` or `unsupported` in a capability matrix. A request needing a capability the selected backend lacks SHALL fail with `backend-unsupported` and the missing capability, never degrade silently.

#### Scenario: Native-only feature on WASM
- **GIVEN** backend `wasm` and a human-character request that needs the MPFB add-on
- **WHEN** it runs
- **THEN** it SHALL fail with `backend-unsupported` naming `mpfb`
- **AND** `--backend auto` SHALL select native Blender when it is discovered, else report the same error

#### Scenario: Subsurf missing on WASM
- **GIVEN** a spec requesting subdivision surface smoothing on `wasm`
- **THEN** the runner SHALL either use the documented explicit-geometry fallback or fail with `backend-unsupported` (`subsurf`), per the matrix

### Requirement: One result protocol
Every script SHALL end with exactly one `BX_RESULT {json}` line; the runner SHALL parse it into a typed result `{ok, result, logTail}` and SHALL report `gate-failed` when the template's numeric gates (e.g. manifold, dimensions within tolerance) fail.

#### Scenario: Hard-surface part passes audit
- **GIVEN** the `bracket` example spec (200x100x50 mm, slot, three holes, 2 mm bevel)
- **WHEN** built on the WASM backend
- **THEN** the result SHALL report manifold true, dimensions within 0.5 mm of the spec, and applied scale

### Requirement: Port parity is tracked
Every test file of the source collection SHALL map to a kept or ported test, or to a documented exclusion with a reason, in the change's parity table.

#### Scenario: No silent drop
- **WHEN** the change is archived
- **THEN** the parity table in `tasks.md` SHALL have no unmapped source test file
