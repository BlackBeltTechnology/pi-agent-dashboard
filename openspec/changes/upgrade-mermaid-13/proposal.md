## Why

`mermaid` 11.17 → 13.0 (client and deck3d). The client's other render libraries are on breaking 0.x minors: `katex` 0.16 → 0.19 and `monaco-editor` 0.52 → 0.58. `@types/dompurify` is deprecated (dompurify ships its own types). The `deck3d-mermaid-harvest` spec pins the diagram engine version and defines what an engine bump must check.

This is a scoped stub from the 2026-12-24 dependency audit. Plan it with `plan-proposal` before implementation. The plan must read every listed package's major release notes, add spec deltas where a specified behaviour moves, and resolve the `Docs:` line.

## What Changes

- Bump `mermaid` to 13 in `packages/client` and `packages/deck3d`, following the `deck3d-mermaid-harvest` "Diagram engine version is pinned" requirement (id stability).
- Re-verify the mermaid auto-repair and AI-repair paths (archived changes `add-mermaid-auto-repair`, `add-mermaid-ai-repair`).
- Bump `katex` to 0.19 (also used through `rehype-katex`) and `monaco-editor` to 0.58 (check the worker setup and `manualChunks.monaco`).
- Remove the deprecated `@types/dompurify`.

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

TBD during planning (likely none beyond version-specific requirements; set `skip_specs: true` if none).

## Impact

- Packages: `packages/client`, `packages/deck3d`, `pnpm-lock.yaml`.
- Related: `bump-runtime-security-advisories` (lockfile refresh, overrides).
- Docs: TBD during planning.
- Mockup: TBD during planning.

## Discipline Skills

- `performance-optimization`: monaco and mermaid dominate the client chunk sizes (`monaco` chunk ≈ 3.9 MB).
- `review-code`: before commit.
