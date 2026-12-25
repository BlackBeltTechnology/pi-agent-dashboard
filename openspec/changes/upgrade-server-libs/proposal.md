## Why

Several server-side libraries are majors behind: `undici` 7 → 8, `@fastify/static` 10 → 11, `web-push` 3 → 4, `asciidoctor` 3 → 4, `isomorphic-dompurify` 3 → 4, `diff` 8 → 9 (server, client, grammar-plugin), `iconv-lite` 0.6 → 0.7, and `htmlparser2` 10 → 12 (untrusted-content-guard). `htmlparser2` 10 pins `domutils` 3.x, the one `reachable` high advisory `bump-runtime-security-advisories` leaves open (also reached through `mailparser` > `html-to-text`). `@types/diff` is deprecated.

This is a scoped stub from the 2026-12-24 dependency audit. Plan it with `plan-proposal` before implementation. The plan must read every listed package's major release notes, add spec deltas where a specified behaviour moves, and resolve the `Docs:` line.

## What Changes

- Bump `htmlparser2` to 12 in `untrusted-content-guard` and resolve `domutils` ≥ 4.0.3 for every runtime path (including `mailparser`'s copy via an override if mailparser does not move).
- Bump `undici` (server direct dependency), `@fastify/static`, `web-push`, `asciidoctor`, `isomorphic-dompurify`, `diff`, `iconv-lite`; remove `@types/diff`.
- Re-verify the untrusted-content guard, the `.adoc` and `.eml` previews, static serving (cache headers, path containment) and push notifications.

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

TBD during planning (likely none beyond version-specific requirements; set `skip_specs: true` if none).

## Impact

- Packages: `packages/server`, `packages/client` (`diff`), `packages/grammar-plugin` (`diff`), `packages/untrusted-content-guard`, `pnpm-lock.yaml`.
- Related: `bump-runtime-security-advisories` (lockfile refresh, overrides).
- Docs: TBD during planning.
- Mockup: TBD during planning.

## Discipline Skills

- `security-hardening`: closes the reachable `domutils` advisory and touches the untrusted-content guard and static file serving.
- `review-code`: before commit.
