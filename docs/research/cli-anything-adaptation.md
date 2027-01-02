# CLI-Anything Adaptation — Research Dossier

> Status: **research artifact** — explore-only. No OpenSpec change, no implementation.
> Source: https://github.com/HKUDS/CLI-Anything, commit `34f5195` (2026-09-22), Apache-2.0.
> Compared against our `develop` `814e7f945`.
> Read date: 2027-01-01.
> Method: read `README.md`, `HARNESS.md`, `docs/PREVIEW_PROTOCOL.md`, preview-methodology guide, pi extension, `cli-hub`, `render-doctor`. No harness run.

---

## 1. TL;DR

- Do not adopt wholesale.
- Take preview trajectory first.
- Video doctor checks second.
- App-wrapping skill third.
- Capability preflight later.
- Most app wrappers already covered by our own packages.

---

## 2. What It Is

- Agent plugin + 7-phase SOP (`HARNESS.md`).
- SOP generates Python Click CLIs, named `cli-anything-<software>`, wrapping GUI apps.
- `registry.json`: 79 CLIs.
- `cli-hub`: pip-based package manager for those CLIs.
- 5 workflow matrices: `video-creation`, `knowledge-research`, `3d-cad`, `game-development`, `image-design`.
- Ships pi extension at `.pi-extension/cli-anything/`.

---

## 3. Demo Map

| Demo | Ours | Worth taking |
|---|---|---|
| FreeCAD rover, Blender drone | `packages/blender` with preview renders (`sculta` view images, `render` preview mode); no FreeCAD wrapper | preview trajectory; FreeCAD only if parametric CAD needed |
| Draw.io HTTPS diagram | Mermaid, BPMN (`pi-forms-bpmn`), FigCraft, VectorCraft | only if `.drawio` files needed |
| VideoCaptioner | `video-transcription`, `craft-video-post` skill | checks, not tool |
| ArcGIS Pro live MCP bridge | `craft_control`, `pi-obs` | nothing, same pattern |
| Slay the Spire II | none | nothing |

Note: FreeCAD demo GIF composed afterwards from recorded commands + previews. Footer says "programmatic composition". Not product UI capture.

---

## 4. Candidate 1 — Preview Trajectory

Protocol has three layers:

- **bundle** — immutable dir: `manifest.json` (`preview-bundle/v1`), `summary.json`, `artifacts/`.
- **session.json** — mutable live head, `preview-live/v1`.
- **trajectory.json** — append-only, `preview-trajectory/v1`. Step fields: `step_id`, `command`, `command_started_at`, `command_finished_at`, `publish_reason`, `source_fingerprint`, `bundle_id`, `bundle_dir`, `manifest_path`, `summary_path`, optional `stage_label`.

Rules:

- Producer renders with real software.
- Consumer only reads.
- Bundles cacheable by `source_fingerprint`.

Harness dirs with Python files mentioning trajectory/preview_bundle (text match only, support not verified per harness): `blender`, `freecad`, `shotcut`, `openscreen`, `renderdoc`, `cloudanalyzer`.

Gap here: no step-by-step artifact history found in our canvas (kb search only, not exhaustive).

Our shape:

- Small TypeScript version.
- First producer `pi-blender`.
- Canvas filmstrip: command beside image.
- Later `pi-craft`, `deck3d`.

Overlap:

- `add-session-trajectory-view` audits session records.
- `add-workspace-checkpointing` restores files.
- This shows output per step.
- Share step IDs.

Open questions:

- Storage location + GC/retention of bundles.
- Bundle size cap.
- Who publishes: CLI or bridge.
- How canvas discovers a trajectory.

---

## 5. Candidate 2 — Video Doctor

`pi-craft verify` (`packages/craft-apps/src/verify.ts`) checks only asserted facts: duration, streams, size, fps, codec, alpha, loudness, peak, silence, frame diff, PDF pages/text.

`cli-hub-matrix/video-creation/scripts/video_doctor.py` (99 KB) surfaces unasked problems. Subcommands: `probe`, `frames`, `tail`, `captions`, `sources`, `audio`, `lint`.

Signals:

- black / frozen / static tail
- captions past narration
- captions authored at other resolution or too small
- low visual diversity

Also outputs contact sheets (`frames`, `tail`).

Principle: reports evidence, no pass/fail. Nonzero exit means doctor could not run.

Ours: `pi-craft doctor`, port selected checks, keep signal-not-verdict.

---

## 6. Candidate 3 — Wrap-Any-App Skill

Keep rules:

- call real software, not reimplementation
- probe before mutate
- `--json`
- verify output file, not exit code
- rendering gap: project effects dropped by naive renderer
- `--dry-run` + auto-save for one-shot mutations
- locked session writes

Home: `packages/authoring-toolkit`, based on `pi-craft` / `pi-obs` conventions.

Drop: Python/Click, ReplSkin REPL, PyPI namespace packaging.

---

## 7. Candidate 4 — Capability Preflight

- `cli-hub can "transcribe audio"`
- `cli-hub matrix preflight <name> --json`
- Exit codes: 0 ok, 3 gaps, 1 failure, 2 usage.
- Matrix model: capability × provider with `cost_tier`, `quality_tier`, `offline`.

Ours: could extend `pi.tools` in `package.json`; check against `add-connector-layer` first.

---

## 8. Skip

- `cli-hub` as dependency: analytics on by default (PostHog/Umami), opt-out `CLI_HUB_NO_ANALYTICS=1`; installer uses `shell=True` when command contains shell operators; sampled registry entry `jumpserver` installs from unpinned git URL.
- Their pi extension: injects full 36 KB `HARNESS.md` as user message per command.
- Blender/OBS/LibreOffice/GIMP/video-editor wrappers: overlap Blender, OBS, Craft packages.

---

## 9. Licence

- Apache-2.0.
- Copying code needs licence + attribution kept.
- Ideas do not.

---

## 10. Next Step

Proposed, not decided:

- OpenSpec change for preview trajectory, scoped to `pi-blender` + canvas filmstrip.
- Video doctor as separate small change.
