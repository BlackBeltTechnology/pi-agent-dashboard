# Proposal

## Why

Three published skills need `python3` on the host for work that has nothing to do with Python: one runs it inline from two bash scripts, one wraps a Node CLI, and one builds ffmpeg commands. The repo is TypeScript, so these scripts sit outside its type checking and add a runtime that users must have installed. `veo-generator` was already ported the same way.

## What Changes

- `dashboard-plugin-scaffold`: `register-workspace.sh` and `grep-tui-surface.sh` (bash with inline Python) become `register-workspace.ts` and `grep-tui-surface.ts`.
- `skap`: `skap_run.py` becomes `skap_run.ts`. `import_glb.py` stays, because native Blender executes it.
- `footage-redaction`: `redact.py` becomes `redact.ts`, and its pytest suite becomes a vitest suite.
- Each `SKILL.md` runs the scripts with `npx --yes tsx`, like `session-to-guideline` and `pi-dashboard`.
- **BREAKING** for anyone calling the old files directly: the `.py` and `.sh` paths are removed, with no forwarding shims. Arguments, exit codes and output formats stay the same, apart from the small differences listed in design.md.

Out of scope: the model-catalog renderer, which left this repo with the `youtube-srt` split; the music-production skills, `omni-embed`, the document-converter engine, `deck3d props generate`, and the sample-PDF writer in the `pdfcraft` recipes.

## Capabilities

### New Capabilities
- `skap-skill`: the asset-command wrapper of the `skap` skill: result line, quality gates and CLI lookup.

### Modified Capabilities
- `footage-redaction-skill`: the script depends on Node and ffmpeg/ffprobe instead of the Python standard library.
- `dashboard-plugin-skill`: the workspace-registration and callsite-scan helpers are TypeScript and need neither bash nor Python.
- `affected-test-selection`: the rule that a skipped environment-gated test fails CI also covers the footage-redaction suite, which is no longer a pytest wrapper.

## Impact

- Packages: `dashboard-plugin-skill`, `skap` (gains its first test project), `video-production`.
- CI: the redaction test no longer matches the `pytest-*.test.ts` pattern that triggers the ffmpeg install, so `ci.yml` and `nightly-tests.yml` need a separate ffmpeg gate. `env-gated.json` and two contract tests name the old wrapper, and two contract tests pin the current ffmpeg gate.
- Dependencies: no new runtime dependencies. `packages/skap` gains `vitest` and `@blackbelt-technology/pi-dashboard-shared` as dev dependencies, so `pnpm-lock.yaml` changes. `npx` downloads `tsx` on first use when it is not installed.
- Compatibility: no stored data or protocol changes. Redaction specs keep their format.
- Rollback: revert the change. No migration is needed in either direction.
- Docs: none - no docs-site page or feature-catalog entry covers these skill scripts. The repo doc `docs/ci.md` is updated.

## Discipline Skills

- `security-hardening`: `redact.ts` and `skap_run.ts` start processes with user-supplied paths.
- `review-code`: non-trivial change, before commit.
