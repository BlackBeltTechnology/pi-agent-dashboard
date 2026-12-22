# scene-rendering Specification

## Purpose
Rendering images of agent-built 3D scenes from the `blender-wasm` MCP server and the `pi-blender` CLI. Jolteon (CPU) is the default renderer and native Blender Cycles is an opt-in alternative. Scenes are handed over as self-contained GLB, because the Blender WebAssembly build cannot render and its `.blend` files cannot be read by native Blender.

## Requirements

### Requirement: Render tool
The server SHALL provide a `render` tool. Arguments: `out` (required `.png`), `input` (optional `.glb`), `mode` (`preview`* | `final`), `backend` (`jolteon`* | `blender`), `width`/`height` (16–4096, 960×640*), `samples` (1–4096, 64*), `env` (Jolteon preset, `studio_soft`*), `ev` (-16–16, 0*), `timeoutSec` (1–600, 120*); * = default. On success it SHALL write `out` and return `sessionReset`, `durationMs`, `backend`, `mode`, `out`, `bytes`, `width`, `height`.

#### Scenario: Preview of a Sculta GLB
- **WHEN** `render` is called with `input: "flange.glb"` and `out: "flange.png"`
- **THEN** `<root>/flange.png` is a 960×640 PNG and the result reports `backend: "jolteon"`, `mode: "preview"`

#### Scenario: Unknown argument value
- **WHEN** `render` is called with `backend: "eevee"`
- **THEN** the result is `invalid-arguments` and nothing is written

### Requirement: Render argument domains
`width`, `height`, `samples` and `timeoutSec` SHALL be integers, and `ev` any number in range; anything else is `invalid-arguments`. `out` with an extension other than `.png` SHALL fail with `unsupported-format`. `env` SHALL be checked only for the Jolteon backend.

#### Scenario: Fractional size
- **WHEN** `render` is called with `width: 100.5`
- **THEN** the result is `invalid-arguments`

#### Scenario: JPEG output
- **WHEN** `render` is called with `out: "a.jpg"`
- **THEN** the result is `unsupported-format`

### Requirement: Self-contained GLB input only
`input` SHALL be a `.glb` file inside the root. Any GLB passed to a renderer, input or scene hand-off, SHALL be parsed from its JSON chunk. If the parse fails, or any image or buffer references anything other than embedded data or the binary chunk, the call SHALL fail with `unsupported-format` before any renderer starts. A missing file SHALL fail with `input-not-found`.

#### Scenario: External image URI
- **WHEN** `input` is a GLB whose image `uri` is `../../etc/secret.png`
- **THEN** the result is `unsupported-format` and no renderer process starts

#### Scenario: Hand-off rewritten by agent code
- **WHEN** agent Python has patched the glTF exporter so the scene export writes an image `uri` of `/etc/hosts`, and `render` runs without `input`
- **THEN** the result is `unsupported-format` and no renderer process starts

#### Scenario: Corrupt GLB header
- **WHEN** `input` is a file with a valid `glTF` magic but an unparseable JSON chunk
- **THEN** the result is `unsupported-format`

#### Scenario: glTF text file
- **WHEN** `render` is called with `input: "a.gltf"`
- **THEN** the result is `unsupported-format`

### Requirement: Render the current Blender scene
When `input` is absent, `render` SHALL render the current Blender WebAssembly scene without changing it. It SHALL fail with `jspi-unavailable` when the JSPI gate is unavailable. It SHALL fail with `invalid-arguments` naming `input` when no Blender session is live at the time the export runs, and it SHALL NOT start, provision or boot a session for this.

#### Scenario: Staged scene
- **WHEN** a GLB was imported with `blender_import`, a camera and a sun were added with `blender_python`, and `render` is called without `input`
- **THEN** a PNG framed by that camera is written and a following `blender_scene` lists the same objects as before

#### Scenario: No live scene
- **WHEN** no Blender tool has run in this server and `render` is called without `input`
- **THEN** the result is `invalid-arguments` naming `input`, and no Blender runtime is provisioned or booted

#### Scenario: Session lost while queued
- **WHEN** `render` (no `input`) is queued behind a `blender_python` call that times out and ends the session
- **THEN** the result is `invalid-arguments` naming `input`, and no new session is booted

### Requirement: GLB scene hand-off with portable light units
The current Blender scene SHALL reach a renderer only as a self-contained GLB in a private temporary directory, never as `.blend`. It SHALL carry cameras. In `final` mode it SHALL also carry lights, with strengths in Blender's non-physical (`COMPAT`) units. In `preview` mode it SHALL carry no lights. A hand-off larger than the input size limit (256 MiB, lowered by `BLENDER_WASM_MAX_INPUT_MB`) SHALL fail with `limit-exceeded`. Temporary files SHALL be removed after the call, whatever its outcome.

#### Scenario: Final exposure of a staged sun
- **WHEN** the staged scene has a sun of strength 3.5 and `render` runs with `mode: "final"`, `backend: "jolteon"`, `ev: 0`
- **THEN** under 5 % of the image's pixels are clipped white

#### Scenario: Preview ignores staged lights
- **WHEN** the staged scene has a sun of strength 1000 and `render` runs with `mode: "preview"` and no `input`
- **THEN** under 5 % of the image's pixels are clipped white

#### Scenario: No temp files left
- **WHEN** a `render` without `input` fails with `render-failed`
- **THEN** no hand-off GLB or partial PNG remains in the temporary directory or the root

### Requirement: Jolteon backend
With `backend: "jolteon"`:
- `preview` SHALL use Jolteon's fast rasterising mode, lit by `env` plus any lights in the GLB;
- `final` SHALL use Jolteon's path tracer with `samples` samples per pixel;
- with no camera in the GLB, Jolteon SHALL frame the scene itself.

Jolteon SHALL run as a separate process on the provisioned pinned Jolteon runtime.

#### Scenario: Final render path traces
- **WHEN** `render` runs with `mode: "final"`, `samples: 32`
- **THEN** the result reports `backend: "jolteon"`, `mode: "final"` and the PNG exists

#### Scenario: No camera
- **WHEN** a Sculta GLB with no camera is rendered with the Jolteon backend
- **THEN** the PNG shows the whole model

#### Scenario: Negative exposure
- **WHEN** `render` runs with `ev: -2`
- **THEN** the render succeeds and the image is darker than the same render with `ev: 0`

### Requirement: Native Blender discovery
With `backend: "blender"`, the server SHALL find native Blender in this order:
- `BLENDER_BIN` (when set but not an executable file: `render-backend-unavailable` naming it, with no fallback);
- `blender` on `PATH`;
- the platform's default install location (the macOS application bundle; `%ProgramFiles%\Blender Foundation\Blender*\blender.exe` on Windows).

#### Scenario: Blender missing
- **WHEN** no native Blender is found and `render` runs with `backend: "blender"`
- **THEN** the result is `render-backend-unavailable`, naming `BLENDER_BIN` and the locations tried

### Requirement: Native Blender render script
Native Blender SHALL run without a shell, with `BLENDER_*` script variables and `PYTHON*` variables removed from the environment, from an empty factory scene. A fixed script SHALL import the GLB, make its first camera the scene camera and render one Cycles CPU frame:
- `preview` with 16 samples, `final` with `samples`;
- a neutral world;
- `ev` as exposure.

`env` SHALL be ignored, and no agent code SHALL run. A GLB without a camera SHALL fail with `render-failed` naming the missing camera.

#### Scenario: Cycles render
- **WHEN** native Blender is installed and `render` runs with `backend: "blender"`, `mode: "final"` on a staged scene with a camera
- **THEN** the PNG is written, it holds none of Blender's default cube, and the result reports `backend: "blender"`

#### Scenario: Camera-less input
- **WHEN** a Sculta GLB with no camera is rendered with `backend: "blender"`
- **THEN** the result is `render-failed` naming the missing camera

### Requirement: Render failures
`render` SHALL fail with:
- `render-backend-unavailable` when the chosen backend has no runtime for this platform or cannot be found;
- `provision-failed` when a pinned runtime exists but cannot be provisioned;
- `render-failed` with the renderer's last output when the renderer exits non-zero;
- `timeout` when `timeoutSec` (export plus render, not provisioning) elapses;
- `path-outside-root` for an `out` or `input` outside the root.

#### Scenario: Unsupported platform
- **WHEN** the host platform has no pinned Jolteon asset and `render` runs with the default backend
- **THEN** the result is `render-backend-unavailable` and its message suggests `backend: "blender"`

### Requirement: Failed render writes nothing
A failed, timed-out or cancelled render SHALL leave no `out` file, and an existing `out` SHALL keep its previous content.

#### Scenario: Renderer killed on timeout
- **WHEN** a `final` render at 4096×4096 with 4096 samples runs with `timeoutSec: 1`
- **THEN** the result is `timeout`, no renderer process remains 5 seconds later, and `out` does not exist
