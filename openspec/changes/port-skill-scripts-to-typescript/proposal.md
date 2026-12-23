# Proposal

## Why

Four published skills need `python3` on the host for work that has nothing to do with Python: two run it inline from bash, one wraps a Node CLI, one renders Markdown, and one builds ffmpeg commands. The repo is TypeScript, so these scripts sit outside its type checking and add a runtime that users must have installed. `veo-generator` was already ported the same way.

## What Changes

- `dashboard-plugin-scaffold`: `register-workspace.sh` and `grep-tui-surface.sh` (bash with inline Python) become `register-workspace.ts` and `grep-tui-surface.ts`.
- `skap`: `skap_run.py` becomes `skap_run.ts`. `import_glb.py` stays, because native Blender executes it.
- `youtube-srt`: `build-catalog.py` becomes `build-catalog.ts`.
- `footage-redaction`: `redact.py` becomes `redact.ts`, and its pytest suite becomes a vitest suite.
- Each `SKILL.md` runs the scripts with `npx --yes tsx`, like `session-to-guideline` and `pi-dashboard`.
- **BREAKING** for anyone calling the old files directly: the `.py` and `.sh` paths are removed, with no forwarding shims. Arguments, exit codes and output formats stay the same, apart from the small differences listed in design.md.
- `docs/models/` is regenerated so its text names the new script. The model data does not change.

Out of scope: the music-production skills, `omni-embed`, the document-converter engine, `deck3d props generate`, and the sample-PDF writer in the `pdfcraft` recipes.

## Capabilities

### New Capabilities
- `skap-skill`: the asset-command wrapper of the `skap` skill: result line, quality gates and CLI lookup.
- `youtube-srt-skill`: the catalog renderer of the `youtube-srt` skill: inputs, generated files and determinism.

### Modified Capabilities
- `footage-redaction-skill`: the script depends on Node and ffmpeg/ffprobe instead of the Python standard library.
- `dashboard-plugin-skill`: the workspace-registration and callsite-scan helpers are TypeScript and need neither bash nor Python.
- `affected-test-selection`: the rule that a skipped environment-gated test fails CI also covers the footage-redaction suite, which is no longer a pytest wrapper.

## Impact

- Packages: `dashboard-plugin-skill`, `skap` (gains its first test project), `video-transcription`, `video-production`.
- CI: the redaction test no longer matches the `pytest-*.test.ts` pattern that triggers the ffmpeg install, so `ci.yml` and `nightly-tests.yml` need a separate ffmpeg gate. `env-gated.json` and two contract tests name the old wrapper, and two contract tests pin the current ffmpeg gate.
- Dependencies: no new runtime dependencies. `packages/skap` gains `vitest` and `@blackbelt-technology/pi-dashboard-shared` as dev dependencies, so `pnpm-lock.yaml` changes. `npx` downloads `tsx` on first use when it is not installed.
- Compatibility: no stored data or protocol changes. Redaction specs, extraction JSONL and `models.jsonl` keep their formats.
- Rollback: revert the change. No migration is needed in either direction.
- Docs: none - no docs-site page or feature-catalog entry covers these skill scripts. The repo docs `docs/ci.md` and `docs/models/` are updated.

## Discipline Skills

- `security-hardening`: `redact.ts` and `skap_run.ts` start processes with user-supplied paths.
- `review-code`: non-trivial change, before commit.
