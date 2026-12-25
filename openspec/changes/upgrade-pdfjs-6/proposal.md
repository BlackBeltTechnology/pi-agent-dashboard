## Why

`pdfjs-dist` is 4.10.38 (latest 6.5.438), two majors behind in the client's PDF preview. pdf.js majors change the worker loading, the ESM entry points and the legacy build paths.

This is a scoped stub from the 2026-12-24 dependency audit. Plan it with `plan-proposal` before implementation. The plan must read every listed package's major release notes, add spec deltas where a specified behaviour moves, and resolve the `Docs:` line.

## What Changes

- Bump `pdfjs-dist` to 6.x in `packages/client` and adapt the worker URL wiring and any `legacy/` import.
- Re-verify the PDF preview and its CSP (worker-src) under the strict nonce policy.

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

TBD during planning (likely none beyond version-specific requirements; set `skip_specs: true` if none).

## Impact

- Packages: `packages/client`, `pnpm-lock.yaml`.
- Related: `bump-runtime-security-advisories` (lockfile refresh, overrides).
- Docs: TBD during planning.
- Mockup: TBD during planning.

## Discipline Skills

- `security-hardening`: the PDF renderer parses untrusted files; check the CSP and worker origin.
- `review-code`: before commit.
