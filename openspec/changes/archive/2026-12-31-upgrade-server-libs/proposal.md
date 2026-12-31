## Why

Several libraries behind the server's previews, push notifications and static
serving are one or more majors behind.

- `asciidoctor` 3 is the only consumer of `handlebars`, which had two critical
  advisories in October 2026. Version 4 has no Opal, no Ruby code and no
  `handlebars`.
- The server declares `diff` and `@types/diff` but imports neither.

## What Changes

Each bump is its own commit and can be reverted alone.

- **asciidoctor** `^3.0.4` → `^4.4.0`. `convert` is now asynchronous and there
  is no factory call. `file-routes.ts` awaits it and passes a logger per call
  instead of swapping the global one.
- **isomorphic-dompurify** exact `3.18.0` → exact `4.10.0`, the latest (owner
  decision 2026-12-27; it moves jsdom 29 → 31).
  - jsdom 31 loads the native `@napi-rs/canvas` addon when it is installed.
    pdf.js installs it with the web client, so pnpm and npm installs get it. The
    Electron app does not contain it.
  - The owner accepted about 110 MB more server memory. Measured, that cost
    exists only in pnpm installs, and only until `upgrade-pdfjs-6` lands.
- **web-push** `^3.6.7` → `^4.0.0`. It is ESM with named exports only, so the
  two default imports change. Stored VAPID keys and subscriptions keep working.
- **undici** `^7.29.0` → `^8.14.1`. The webhook agent sets `allowH2: false`,
  because version 8 turns HTTP/2 on by default.
- **@fastify/static** `^10.1.3` → `^11.0.0`. Files whose name starts with a dot
  are no longer served. The client build has none.
- **iconv-lite** `^0.6.3` → `^0.7.3`. No code change.
- **diff**:
  - Remove `diff` and `@types/diff` from `packages/server`.
  - Client and `grammar-plugin`: `^8.0.3` → `^10.0.1` (owner decision
    2026-12-27). The rich diff viewer stays on its own copy of version 9, so the
    client carries two copies until the viewer moves. The startup chunk grows by
    about 1.3 KB gzipped.
  - Versions 9 and 10 escape accented file names in patch headers. The mobile
    edit diff builds its own header lines, so `tárgy.md` stays readable.

Not changed:

- `@fastify/reply-from` 12 (latest) still depends on `undici` `^7`. That copy
  stays until upstream moves.
- The untrusted-content guard and `htmlparser2`: moved to
  `fix-guard-hidden-markup`, which ships first (owner decision 2026-12-27).
- `mailparser`: `bump-runtime-security-advisories` pins 3.15.14, the version this
  change wanted.
- `@types/web-push` stays: `web-push` 4 ships no types.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None, so the change sets `skip_specs: true`. `file-and-url-preview`,
`client-untrusted-content-sanitization`, `push-notifications` and `packaging`
keep their text. The `<col>` width of an AsciiDoc table moves from a `style` to
a `width` attribute, which still satisfies "keeping the table column widths".

## Impact

- Files:
  - `packages/server/package.json`
  - `packages/server/src/routes/file-routes.ts`
  - `packages/server/src/lib/purify.ts` (comment only) and a new test fixture
    under `packages/server/src/lib/__tests__/fixtures/`
  - `packages/server/src/push/push-vapid.ts`
  - `packages/server/src/push/push-transports/web-push.ts` and `webhook.ts`
  - `packages/server/src/server.ts` (comment only)
  - `packages/client/package.json` and
    `src/components/tool-renderers/EditToolRenderer.tsx`
  - `packages/grammar-plugin/package.json`
  - `packages/shared/src/sanitize-profiles.ts` (comments only)
  - Existing tests that assert the old library shape:
    `file-raw-render-endpoints.test.ts` (#E16, E24) and
    `tests/e2e/asciidoc-preview.spec.ts` (F6)
  - New test cases listed in `test-plan.md`, and one check in the standalone
    install smoke (`scripts/test-standalone-npm-install.sh` and `.ps1`)
  - `pnpm-lock.yaml`, the touched `AGENTS.md` rows, and
    `docs/architecture.md` (via DocScribe)
- Platforms: every declared package is plain JavaScript, without install scripts
  or an `allowBuilds` change. The highest Node floor is `>=26.0.0` within the 26
  line, which the server already requires.
  - `@napi-rs/canvas` has prebuilds for every platform we ship (macOS arm64/x64
    from macOS 11, Linux x64/arm64, Windows x64/arm64). If it is missing or
    cannot be loaded, the sanitizer works without it.
  - npm installs carry a second copy of that addon (24 MB on macOS arm64) until
    `upgrade-pdfjs-6` lands. The Electron app does not grow.
- Licences: unchanged (MIT, BSD, and MPL-2.0 for `web-push`).
- Data: no migration. `push-vapid.json` and `push-tokens.json` keep their
  format.
- Rollback: revert the source and manifest of the affected library and
  regenerate `pnpm-lock.yaml` in the same commit (design, Migration Plan).
- Docs: none - dependency versions only; no setting, command or visible behaviour
  changes. The developer notes in `docs/architecture.md` are updated via
  DocScribe.
- Mockup: skipped - dependency updates with no intended visual change.

## Discipline Skills

- `security-hardening`: the HTML sanitizer, static file serving and the outgoing
  webhook connection handle untrusted input, and a native library now sits in
  the process that sanitizes it.
- `performance-optimization`: jsdom 31 can cost server memory; measure it after
  the bump.
- `stable-tests`: the new tests start TLS receivers and a child process.
- `review-code`: before each commit.
