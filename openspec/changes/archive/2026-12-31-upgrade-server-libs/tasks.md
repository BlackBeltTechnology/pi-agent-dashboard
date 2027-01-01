One commit per numbered group from 1 to 8 (design D5), so each library can be reverted alone. Revert as described in the Migration Plan: the lockfile is regenerated, never reverted.
A new test may fail until the group's code change is in; each group ends green.

## 1. asciidoctor 4

- [x] 1.1 Before the bump, render the five files `docker/fixtures/sample-git/*.adoc` through `/api/file/render` and save the JSON answers outside the repo; verify five files with non-empty `html`
- [x] 1.2 Export `convertAdocCapturingWarnings` from `packages/server/src/routes/file-routes.ts` and add an L1 test in `packages/server/src/__tests__/file-raw-render-endpoints.test.ts` (exemplar: E21 there) · Input: an unterminated listing, a clean document, an unterminated literal, a clean document · Trigger: four calls in the same tick, awaited with `Promise.all` · Observable: warning texts in order `unterminated listing block`, none, `unterminated literal block`, none (test-plan #E5); verify it passes on version 3
- [x] 1.3 Set `asciidoctor` to `^4.4.0` in `packages/server/package.json` and run `pnpm install`; verify `pnpm why -r handlebars` is empty
- [x] 1.4 In `file-routes.ts`, load the package with a lazy `await import("asciidoctor")`, make `convertAdocCapturingWarnings` async with one `MemoryLogger` per call through the `logger` option, await it in the render route, and remove the factory, the global logger swap, the `any` types and the outdated comments (design D1); verify #E5 passes, `rg -n 'LoggerManager|Opal' packages/server/src/routes/file-routes.ts` finds nothing and `node scripts/tsc7.mjs --noEmit` passes
- [x] 1.5 Update the `<col style="width: N%;">` comments in `packages/shared/src/sanitize-profiles.ts` and `file-routes.ts` to say that asciidoctor 4 emits a `width` attribute; verify the profile and the hook code are unchanged in `git diff`
- [x] 1.6 Adapt the existing assertions to the new library shape: `file-raw-render-endpoints.test.ts` #E16 (`<col width="25%">`, `<col width="75%">`) and E24 (keep the two requests in a row, drop the global-logger checks), and `tests/e2e/asciidoc-preview.spec.ts` "F6: stem math, diagram blocks and column widths survive" (read the `width` attribute); verify the server test file passes
- [x] 1.7 Render the five files again and compare with the answers saved in 1.1; verify the only difference in `html` is the `<col>` attribute and `warnings` are equal

## 2. Server HTML sanitizer

- [x] 2.1 L1 in `packages/server/src/lib/__tests__/purify-jiti.test.ts` with a new fixture next to its exemplar `fixtures/purify-under-jiti.ts` · Input: a child process under the server's native loader in which every `@napi-rs/canvas` request fails with `ERR_DLOPEN_FAILED` and is recorded (`module.registerHooks`) · Trigger: `loadPurify()`, then sanitize `<svg><script>alert(1)</script><g/></svg>` · Observable: `<svg><g></g></svg>` and at least one recorded request (test-plan #E6); verify the recorder stays empty on 3.18.0, so the test fails there
- [x] 2.2 L1 in the same file with a second fixture (same exemplar) · Input: a child process that answers every `@napi-rs/canvas` request with a stand-in module whose `createCanvas` and `Image` record each call (`module.registerHooks`), so the real addon is not needed; markup with `<canvas>`, `<img>`, `<picture>`, `<video poster>` and an SVG `<image>`, all with a small `data:` PNG · Trigger: `sanitizeBody` from `lib/eml.ts`, and `loadPurify()` with the default and the SVG profile; then, as a control, a jsdom window with `resources: "usable"` that loads the same PNG and calls `getContext("2d")` · Observable: no recorded call while sanitizing; the control records `Image` and `createCanvas` (test-plan #E10); verify it fails on 3.18.0, because jsdom 29 never uses the addon and the control records nothing
- [x] 2.3 Add `scripts/sanitizer-install-smoke.mjs <install dir>` and call it after the web UI check in `scripts/test-standalone-npm-install.sh` and `.ps1` (exemplar: that check) · Input: the npm install the smoke just made, with whatever `@napi-rs/canvas` npm put there · Trigger: a new `node` process resolves `isomorphic-dompurify` from the installed server package and sanitizes `<svg><script>alert(1)</script><g/></svg>` with the SVG profile · Observable: exit code 0 and output `<svg><g></g></svg>`; the log names the addon version or `none`; any other exit code or output fails the smoke (test-plan #E11); verify the `.sh` smoke passes on 3.18.0
- [x] 2.4 Set `isomorphic-dompurify` to exact `4.10.0` in `packages/server/package.json` (design D2) and run `pnpm install`; verify the server's copy resolves jsdom 31.x, `pnpm why -r dompurify` shows 3.5.x for the server and the client (`monaco-editor` may also list its own 3.4.17), and #E6 and #E10 pass
- [x] 2.5 Add a short note to the header of `packages/server/src/lib/purify.ts`: jsdom 31 loads the optional native `@napi-rs/canvas` when it is installed, and sanitizing must never call it; verify the note names the two tests
- [x] 2.6 Measure the memory of a process that calls `loadPurify()` once, before and after the bump, and write both numbers and the installed `@napi-rs/canvas` version in the PR text (`performance-optimization`); verify the growth is at most 110 MB, else stop and ask the owner
- [x] 2.7 Verify `purify-jiti.test.ts`, `purify-fail-closed.test.ts` and the EML, DOCX, diagram and AsciiDoc sanitizer tests pass, and dispatch `ci-smoke.yml` on the branch; verify #E11 passes on its Debian, Alpine and Windows legs

## 3. TLS receiver for the push tests

A test-only commit without a library. Groups 4 and 5 both use it, so either one can be reverted alone.

- [x] 3.1 Add a TLS receiver to `packages/server/src/__tests__/helpers/push-webhook-kit.ts` (design, Seams under test). It records the HTTP version, the headers and the body as raw bytes; verify the existing push suites and the server typecheck pass

## 4. web-push 4

- [x] 4.1 L1 in `packages/server/src/__tests__/push-transports.test.ts` (exemplar: the `web-push transport` block there; TLS receiver from 3.1) · Input: a `push-vapid.json` with a key pair generated by `web-push` 3.6.7 and frozen in the test, read with `loadOrGenerateVapidKeys`; a subscription for `https://a.test:<port>/push/1` whose subscriber key pair and auth secret are frozen in the test · Trigger: `createWebPushTransport().send` without an injected `sendNotification`, receiver answers 201 · Observable: `{ok: true}`, one POST with `content-encoding: aes128gcm`, `authorization` carries the stored public key and its ES256 signature verifies with that key; the body, decrypted with the frozen subscriber key and auth secret through `node:crypto` only (RFC 8291), is the JSON of the sent payload (test-plan #E7); verify it passes on version 3
- [x] 4.2 L1 in the same file (same exemplar and receiver) · Input: the receiver answers 410, 404, 429 · Trigger: `send` without an injected `sendNotification` · Observable: 410 and 404 give `{ok: false, gone: true, status}`, 429 gives `{ok: false, status: 429}` without `gone` (test-plan #X1); verify it passes on version 3
- [x] 4.3 Set `web-push` to `^4.0.0`, run `pnpm install`, and replace the default import with named imports in `packages/server/src/push/push-vapid.ts` and `push/push-transports/web-push.ts` (keep `@types/web-push`); verify `push-vapid.test.ts` and `push-transports.test.ts` pass
- [x] 4.4 After deployment, send a test notification through `POST /api/push/test` to a real browser that subscribed while the server ran version 3; verify it appears on the device (test-plan: manual-only) #M1

## 5. undici 8

- [x] 5.1 L1 in `packages/server/src/__tests__/push-webhook-transport.test.ts` (exemplar: "POSTs the payload as JSON exactly once" there; TLS receiver from 3.1) · Input: a receiver at `https://a.test:<port>` that offers HTTP/2 and HTTP/1.1 and answers 200 · Trigger: webhook transport `send` · Observable: `{ok: true, status: 200}` and one POST with HTTP version `1.1` (test-plan #E8); verify it passes on version 7
- [x] 5.2 Set `undici` to `^8.14.1`, run `pnpm install`, and add `allowH2: false` to the `Agent` in `packages/server/src/push/push-transports/webhook.ts` with a one-line reason (design D3); verify #E8 fails without the option and passes with it, and that `push-webhook-transport.test.ts` and `push-webhook-url.test.ts` pass

## 6. Static serving: @fastify/static 11

- [x] 6.1 L1 in `packages/server/src/__tests__/spa-fallback.test.ts` (exemplar: the "stale-chunk: hashed /assets/* is immutable-cached" case there) · Input: a client build in `<tmp>/.worktrees/wt/dist` with `assets/index-abc.js` and its `.gz` · Trigger: `GET /assets/index-abc.js` with `accept-encoding: gzip` in production mode · Observable: 200, `content-encoding: gzip`, immutable `cache-control`, the `.gz` bytes as body (test-plan #E9); verify it passes on version 10
- [x] 6.2 Set `@fastify/static` to `^11.0.0`, run `pnpm install`, and remove the version number from the `setHeaders` comment in `packages/server/src/server.ts`; verify `spa-fallback.test.ts` passes and `find packages/client/dist -name '.*'` is empty after `npm run build`

## 7. iconv-lite 0.7

- [x] 7.1 Set `iconv-lite` to `^0.7.3` in `packages/server/package.json` and run `pnpm install`; verify the CP1250 CSV cases in `office-preview.test.ts` and `file-raw-render-endpoints.test.ts` pass

## 8. diff 10

- [x] 8.1 L1 in `packages/client/src/components/__tests__/EditToolRenderer.test.tsx` (exemplar: "mobile: renders homegrown diff" there) · Input: mobile view, paths `src/a.ts`, `/a/tárgy.md`, `a "q".ts`, old `a\n`, new `b\n` · Trigger: render · Observable: the four header lines with the path unescaped, then `@@ -1,1 +1,1 @@`, `-a`, `+b` and one blank line, as literals (test-plan #F1); verify it passes on version 8
- [x] 8.2 L1 in the same file (same exemplar) · Input: mobile view, path `src/a.ts`, both texts `same` · Trigger: render · Observable: exactly five lines, the four header lines and one blank line (test-plan #F2); verify it passes on version 8
- [x] 8.3 Remove `diff` and `@types/diff` from `packages/server/package.json`; verify `rg -n "from ['\"]diff['\"]" packages/server` finds nothing, and the server typecheck and `npm run knip:ratchet` report no new finding
- [x] 8.4 Set `diff` to `^10.0.1` in `packages/client/package.json` and `packages/grammar-plugin/package.json` (design D4) and run `pnpm install`; verify `pnpm why -r diff` shows 10.x for the client and `grammar-plugin` and 9.x for `@git-diff-view/file`, and that #F1 fails for the last two names
- [x] 8.5 In `HomegrownDiff` (`packages/client/src/components/tool-renderers/EditToolRenderer.tsx`), pass `headerOptions: OMIT_HEADERS` and prepend today's four header lines, without the extra blank line that a plain join adds for equal texts; verify #F1 and #F2 pass
- [x] 8.6 Run `npm run build`; verify the CI build-warning patterns find nothing, there is one `jsdiff-*.js` chunk that is at most 2 KB gzipped larger than on the commit this branch starts from, and `packages/client/src/__tests__/lazy-feature-preload.test.ts` passes against that build

## 9. Verify the whole change

- [x] 9.1 Run the type checks that CI runs and the full suite (`set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`); verify both are green (owner decision 2026-12-31: the PR's CI run is the verdict; 11 local failures come from the machine)
- [x] 9.2 Run `node scripts/verify-release-deps.mjs`, `node scripts/verify-lockfile-versions.mjs`, `pnpm install --frozen-lockfile` and `openspec --version`; verify all pass
- [x] 9.3 Run `pnpm audit --prod`; verify no `handlebars` advisory remains and none has a path through a package bumped here, and list what remains in the PR text (owner decision 2026-12-31: the two `glob` 14 advisories below `@fastify/static`, also on develop, are accepted)
- [x] 9.4 Rebuild the docker test harness from local code and run `tests/e2e/asciidoc-preview.spec.ts`, `eml-preview.spec.ts`, `markup-repair.spec.ts`, and `apply-fix-to-file.spec.ts`; verify they pass (owner decision 2026-12-31: `apply-fix-to-file.spec.ts` fails the same way on untouched develop and is accepted; the other three pass)
- [x] 9.5 Run the `security-hardening` checklist and `review-code` on the diff; verify every finding is fixed or recorded

## 10. Records

- [x] 10.1 Update the `AGENTS.md` rows of the touched files with `See change: upgrade-server-libs`: server `lib/purify.ts`, `routes/file-routes.ts` and `server.ts` (both in their `.AGENTS.md` sidecars), `push/push-vapid.ts`, `push/push-transports/webhook.ts` and `web-push.ts`, `__tests__/helpers/push-webhook-kit.ts` and the new fixtures in `lib/__tests__/fixtures/`; `scripts/sanitizer-install-smoke.mjs` (new row) and the sidecars of the two standalone smoke scripts; client `EditToolRenderer.tsx`; shared `sanitize-profiles.ts`. The client and `grammar-plugin` `package.json` rows name no version and stay; verify `node scripts/dox-byte-gate.mjs` passes
- [x] 10.2 Delegated to DocScribe: in `docs/architecture.md`, correct the AsciiDoc logger line (one logger per call, async, no global swap) and add `allowH2: false` to the webhook line; verify `rg -n 'LoggerManager' docs/architecture.md` finds nothing
