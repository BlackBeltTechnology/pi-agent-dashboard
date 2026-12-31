## Context

See proposal.md - Why. Versions, engines and dependencies were read from the npm
registry on 2026-12-27. Behaviour was measured in a throwaway npm project on
macOS arm64, Node 26.13.1, against the versions installed in this repo.

| library | from → to | what breaks upstream | does it hit us? |
|---|---|---|---|
| `asciidoctor` | 3.0.4 → 4.4.0 | rewrite: async `convert`, no factory, named exports | yes, D1 |
| `isomorphic-dompurify` | 3.18.0 → 4.10.0 | Node floor, jsdom 29 → 31 with an optional native addon | server memory, D2 |
| `web-push` | 3.6.7 → 4.0.0 | ESM only, no default export | yes, two imports |
| `undici` | 7.29.0 → 8.14.1 | HTTP/2 on by default, new handler API, Node ≥ 22.19 | HTTP/2 only, D3 |
| `@fastify/static` | 10.1.3 → 11.0.0 | dotfiles return 404 by default | no dotfiles in the build |
| `iconv-lite` | 0.6.3 → 0.7.3 | none listed | no |
| `diff` | 8.0.4 → 10.0.1 | no ES5; quoted file names in patch and `Index:` headers | yes, D4 |

**Consumers at HEAD**

- `asciidoctor`: `packages/server/src/routes/file-routes.ts:371-404`, called at
  `:1755`.
- `isomorphic-dompurify`: `packages/server/src/lib/purify.ts:16,23`, used by the
  EML, DOCX, diagram and AsciiDoc previews.
- `web-push`: `push/push-vapid.ts:8` and `push/push-transports/web-push.ts:12`.
- `undici`: `push/push-transports/webhook.ts:16` (`Agent`, `request`).
- `@fastify/static`: `packages/server/src/server.ts:61,4322`.
- `iconv-lite`: `packages/server/src/lib/office-preview.ts:400`, plus two tests.
- `diff`: `lineDelta.ts:11`, `MermaidApplyFix.tsx:16`, `EditToolRenderer.tsx:3`
  (client) and `grammar-diff.ts:19` (`grammar-plugin`). `packages/server/src`
  has no importer.

**Measured results**

- *asciidoctor.* Output of versions 3 and 4 is identical for the repo's five
  `.adoc` fixtures and a mixed document, except two things:
  - `<col style="width: 25%;">` becomes `<col width="25%">`.
  - The YouTube iframe gains a `referrerpolicy`. The sanitizer removes that
    iframe anyway.
  - Warnings have the same text and lines. 50 parallel conversions, each with
    its own `logger`, never mixed warnings.
  - `convert` never waits for I/O here; it finishes before the next event-loop
    turn. With a global swap, conversions started in the same tick mix their
    warnings. Behind a file read, as in the route, 200 runs of 8 parallel
    requests did not mix.
  - A hostile document in secure mode (includes, remote images, `data-uri`,
    `docinfo`, `allow-uri-read`) caused no file read and no HTTP request.
  - A 48 KB document takes about 14 ms instead of 40 ms.
- *web-push.* With one VAPID key pair and one subscription, versions 3 and 4
  send the same headers and an equally decryptable body. Both raise
  `WebPushError` with status 404, 410 and 429, and both use the pinned
  `https.Agent` lookup.
- *undici.* A TLS receiver that offers HTTP/2 sees HTTP/2 from version 8 and
  HTTP/1.1 with `allowH2: false`. Status codes and error codes match version 7.
  Node's own `fetch` works with either load order of undici 7 and 8.
- *@fastify/static.* With our options, 20 of 23 probe requests answer the same
  in 10.1.12 and 11.0.0, including traversal, encoded paths, gzip siblings and
  cache headers. The other three are dotfiles (200 → 404). A root inside a
  dotted directory such as `.worktrees/` or `~/.pi/` still works.
- *iconv-lite.* 25 encodings decode identically.
- *jsdom 31.* See D2 for memory and installs. Also measured with 4.10.0:
  - 138 combinations of document and sanitizer profile give the same output as
    3.18.0. `loadPurify()` works under the server's native TypeScript loader.
  - When `@napi-rs/canvas` is missing or fails to load, jsdom goes on without it
    (`lib/jsdom/utils.js` catches the error) and the output is the same.
  - Sanitizing canvas, `<img>`, `<picture>`, `<video poster>` and SVG image
    markup never calls the addon, also when the result is returned as DOM and its
    attributes are edited, as `eml.ts` does. A jsdom window that loads resources
    does call it, so the probe works. DOMPurify's window does not load resources.
- *diff.* `structuredPatch`, `createTwoFilesPatch`, `diffLines` and
  `diffWordsWithSpace` give identical results in 8, 9 and 10 for about 20,000
  text pairs, including real edits from this repo. Only file names in headers
  differ (D4).
- *Client chunk.* A small Vite 6.4.3 build with our chunk rule, our four `diff`
  functions and the rich viewer 0.1.8. The lazy viewer chunk stays at 342 KB.

| `diff` in client / viewer | startup chunk `jsdiff`, gzipped |
|---|---|
| 8 / 8 (today) | 2.7 KB |
| 8 / 9 (after the lockfile refresh) | 3.6 KB |
| 9 / 9 | 3.3 KB |
| 10 / 9 (this change) | 5.0 KB |
| 10 / 10 (once the viewer moves) | 4.1 KB |

**Facts that depend on the end state of `bump-runtime-security-advisories`**

- `mailparser` is pinned to 3.15.14 there, so this change does not touch it.
- The lockfile refresh moves `@git-diff-view/file` to 0.1.8, which depends on
  `diff` `^9` (0.1.7 used `^8`). D4 relies on it.
- `dompurify` resolves to 3.5.x for both client and server.

## Goals / Non-Goals

**Goals**
- No `handlebars` in the server.
- Previews, push delivery and static serving behave as before.

**Non-Goals**
- The untrusted-content guard and `htmlparser2` (`fix-guard-hidden-markup`).
- `mailparser` (`bump-runtime-security-advisories`).
- `undici` 8 for `@fastify/reply-from`. Upstream still requires `^7`.
- `jsdom` for tests (`upgrade-build-toolchain`).
- Tightening the AsciiDoc sanitizer profile.

## Decisions

### D1 — Await `convert` and pass a logger per call

- **Choice:** load the package with a lazy `await import("asciidoctor")`. Give
  each conversion its own `MemoryLogger` through the `logger` option. Delete the
  global swap and its `finally`.
- **Why:** the old code relied on `convert` being synchronous
  (`file-routes.ts:385`). With an async `convert`, a global swap mixes warnings
  as soon as two conversions overlap. Today that needs the same tick (Measured
  results), so an endpoint test cannot prove it. `convertAdocCapturingWarnings`
  is therefore exported and tested directly.
- `showtitle`, `safe: "secure"` and the sanitizer pass stay as they are.
- The profile hook `keepColWidthStyleOnly` stays. The `width` attribute already
  passes the profile on server and client. Only its comments are updated.
- **Rejected:** `@asciidoctor/core` directly. It saves only a small command-line
  wrapper, and the spec names `asciidoctor`.

### D2 — isomorphic-dompurify 4.10.0, exact (owner decision 2026-12-27)

- **Context:** jsdom 31 runs `require("@napi-rs/canvas")` when it loads. It
  declares `^1.0.13` as an optional peer. Whether the addon is there depends on
  the install, because only pdf.js in the web client brings it.

| install | addon that jsdom finds | server memory after the first preview |
|---|---|---|
| today, 3.18.0 | none | 175–192 MB |
| pnpm (checkout, Docker), pdf.js 4 | 0.1.100 | 258–267 MB |
| pnpm, after `upgrade-pdfjs-6` | 1.2.1 | 138–140 MB |
| npm (published packages), pdf.js 4 or 6 | 1.2.1 | 138–140 MB |
| Electron app | none | 132 MB |

  Three runs each, macOS arm64, a process that only loads and runs the sanitizer.
- **Choice:** 4.10.0, the latest. The owner accepted about 110 MB more memory.
  It turns out to be the worst case: only pnpm installs, and only while pdf.js 4
  brings the old addon. That addon is outside the range jsdom supports, but
  sanitizing never calls it (Measured results).
- Electron: `bundle-server.mjs` installs the server workspaces and copies the
  *built* client, so pdf.js is not in the bundle. The current app holds jsdom
  29 and no `@napi-rs/canvas`. An install of the server part alone does not add
  the addon, because npm does not install an unused optional peer. So there is
  nothing more to sign or to build per platform.
- npm: jsdom's range and pdf.js 4's range do not overlap, so npm installs the
  addon twice (112 MB instead of 88 MB in the trial) until `upgrade-pdfjs-6`.
- `upgrade-build-toolchain` moves the test-only jsdom to `^31.3.0`. Version 4.10.0
  asks for `^31.0.1`, so one copy can serve both, in either landing order. Until
  then the tests keep jsdom 29 and 25 and the server has its own 31.
- No order is forced. Landing after `upgrade-pdfjs-6` avoids the memory cost.
- Keep the pin exact: every bump of the sanitizer stays a deliberate step.
- **Rejected:**
  - 4.6.0, the last release on jsdom 30: no native library, but behind the
    latest and a second jsdom major beside the test copy.
  - Staying on 3.18.0.
  - Removing `@napi-rs/canvas` with a pnpm override: it does not reach npm
    installs, and pdf.js lists it.

### D3 — undici 8 with HTTP/1.1

- **Choice:** `allowH2: false` on the webhook `Agent`. One request per
  connection gains nothing from HTTP/2, and receivers see what they see today.
- The global dispatcher is not touched, and no server code sets one or uses a
  proxy agent. The webhook transport ignores `HTTP_PROXY`, as before.
- No extra copy is added: jsdom 31 already needs `undici` `^8.14.1`.
- **Rejected:** staying on 7 to share the copy of `@fastify/reply-from`. The
  number of copies would be the same.

### D4 — diff 10 in our code, 9 in the viewer (owner decision 2026-12-27)

- **Choice:** `^10.0.1` in the client and `grammar-plugin`. The rich diff viewer
  (`@git-diff-view/file` 0.1.8) requires `^9` and keeps its own copy.
- **Accepted cost:** two copies in the client until the viewer moves. In a trial
  of pnpm's hoisted layout version 9 takes the root slot, because `astro` and
  `openspec` want it too. Both copies then match `/node_modules/diff/`
  (`vite.config.ts:151`) and land in the `jsdiff` chunk that loads at startup:
  3.6 → 5.0 KB gzipped.
- The chunk rule stays. A rule that moves the viewer's copy into the lazy chunk
  saves 0.9 KB and depends on which copy pnpm hoists.
- Version 9 writes `--- "/a/t\303\241rgy.md"` for accented names. Version 10 does
  the same in the `Index:` line and also quotes names with outer spaces.
  `HomegrownDiff` therefore passes `OMIT_HEADERS` and writes the same four header
  lines itself. A prototype on version 10 matched today's output for 20,000 text
  pairs, including equal texts and special names. The visible text does not
  change.
- The other changes in 10 concern `diffJson`, `diffWords`, `parsePatch` and
  `applyPatch`, which we do not call.
- The rich viewer was checked with 0.1.8 and an accented name. It works.
- **Rejected:** version 9 everywhere. One copy, but behind the latest.

### D5 — One commit per library

- Order: asciidoctor, sanitizer, web-push, undici, static, iconv, diff.
- The TLS receiver that the web-push and undici tests share is a test-only
  commit before both. Reverting one library then leaves the other's test green.
- Each commit holds its manifest line, code, tests and lockfile part. The lockfile
  part cannot be reverted alone, because bumps share entries: the sanitizer commit
  brings in `undici` 8 and the undici commit reuses it. The Migration Plan
  regenerates the lockfile instead.

## Risks / Trade-offs

- [jsdom 31 loads a native library into the server process that sanitizes
  untrusted mail and documents] → sanitizing never calls it (#E10 keeps that
  true), a load failure does not stop previews (#E6), and the release smoke loads
  the real addon on Debian, Alpine and Windows (#E11).
- [About 100 MB more server memory in pnpm installs after the first preview, until
  `upgrade-pdfjs-6` lands] → accepted by the owner. Task 2.6 measures it.
- [Two copies of `diff` in the client] → accepted by the owner, about 1.3 KB
  gzipped at startup. Task 8.6 caps the growth. The second copy goes away when
  `@git-diff-view/file` moves to 10.
- [`diff` 10.0.1 was four days old when this was written] → the text pairs above
  gave identical results, and the bump reverts alone.
- [asciidoctor 4 is a six-month-old rewrite] → fixture output matches version 3,
  secure mode was probed, the sanitizer still runs last, and the bump reverts
  alone.
- [A page rendered by a new server in an old client tab] → `width` is allowed
  by the old client profile too.
- [A fresh release is refused by the package manager's age rule] → use the
  newest allowed version. The floor is `undici` 8.12.2 (its last
  security fix).

## Migration Plan

- No data or config migration. Stored VAPID keys, push subscriptions and
  webhook tokens stay valid in both directions.
- Deploy: `pnpm install`, `npm run build`, restart the server.
- Rollback of one library, as one commit:
  1. `git revert --no-commit <commit>`, then `git checkout HEAD -- pnpm-lock.yaml`.
  2. `pnpm install` regenerates the lockfile from the remaining manifests.
  3. `pnpm install --frozen-lockfile` and the library's tests pass.
  4. Commit, rebuild and restart.
- Rehearsed with pnpm 11.15.1 in a small project that has the sanitizer and the
  undici bump. A plain revert of the sanitizer merges without a conflict but leaves
  a broken lockfile (`no entry for 'undici@8.14.1'`). With the steps above, a
  frozen lockfile check passes for either bump reverted while the other stays.
- npm installs and the Electron bundle resolve these ranges themselves. The exact
  `isomorphic-dompurify` pin holds there too; its jsdom 31.x floats.

## Seams under test

- `packages/server/src/__tests__/file-raw-render-endpoints.test.ts`: catches
  AsciiDoc output, secure mode, EML and CSV regressions. E24 asserts the global
  logger and must change with D1.
- `convertAdocCapturingWarnings` (new export of `file-routes.ts`), called
  directly from the same test file: catches warnings that mix between
  overlapping conversions.
- `packages/server/src/lib/__tests__/purify-*.test.ts`: catch a sanitizer that
  fails to load or fails open. They do not measure memory.
- `purify-jiti.test.ts` with a child process under the server's loader:
  - `module.registerHooks` can make every `@napi-rs/canvas` request fail and
    record it. Catches a sanitizer that depends on the addon. jsdom asks for the
    addon even when it is not installed.
  - The same hook can answer the request with a small stand-in module whose
    `createCanvas` and `Image` record each call. Catches markup that reaches the
    native image decoder, on every platform and without the addon. Checked in a
    spike with jsdom 31.3.0: no call while sanitizing, and a window that loads
    resources calls both.
- `scripts/test-standalone-npm-install.sh` and `.ps1`, run by `_smoke.yml` on
  Debian, Alpine and Windows before every publish: catch an addon that crashes the
  process when it loads. The in-process hook cannot simulate a crash.
- `packages/server/src/__tests__/push-webhook-transport.test.ts` and
  `push-transports.test.ts`: catch redirect, timeout, address and status
  handling. The receivers are plain HTTP, so they miss HTTP/2 negotiation, and
  every Web Push case injects `sendNotification`, so none runs the library.
- `packages/server/src/__tests__/helpers/push-webhook-kit.ts`, a new TLS
  receiver: `http2.createSecureServer` with `allowHTTP1`, the committed
  `tls/__tests__/fixtures/leaf-a.test*.pem`, and the test CA added through
  `tls.setDefaultCACertificates`. `lookupAll` maps `a.test` to `127.0.0.1`. Both
  transports run unchanged against it (checked in a spike). It keeps the body as
  raw bytes, so a test can decrypt a Web Push message. About 15 lines of
  `node:crypto` do that for versions 3 and 4 (checked in a spike).
- `push-vapid.test.ts`: catches a changed key format.
- `packages/server/src/__tests__/spa-fallback.test.ts`: catches changes in cache
  headers, `index.html` handling and missing assets. The mocked
  `resolveStaticClientDir` lets a test choose the served directory.
- `packages/client/src/components/__tests__/EditToolRenderer.test.tsx`: the
  place to catch an escaped file name in the mobile diff.
- `tests/e2e/asciidoc-preview.spec.ts`: catches column widths and diagrams in a
  real browser. F6 reads `style.width` and must read the attribute.

## Spec collateral

`spec-collateral.mjs` candidates, checked one by one. None needs a delta.

- `electron-build-pipeline`: the bundle script and its content rules do not
  change (D2).
- `packaging` "Bundled web client" names `@fastify/static`, which stays.
- `push-notifications` "VAPID key lifecycle": the file format and its reuse do
  not change.
- `file-and-url-preview` and `client-untrusted-content-sanitization`: secure
  mode, titles, warnings, lazy loading through `require` and column widths stay
  true (Measured results, D1, D2).
- The rest match only on shared file names (`file-routes.ts`, `server.ts`,
  `pnpm-lock.yaml`, `index.html`, the verify scripts). Their behaviour is not
  touched.

## Open Questions

- Unverified: memory of jsdom 31 on Linux and Windows (measured on macOS arm64
  only). Loading there is checked by #E11 before a release.
