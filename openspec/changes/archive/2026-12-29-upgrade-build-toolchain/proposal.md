## Why

The client build and the test tools are one to six majors behind (checked
2026-12-27):

| package | today (lockfile) | target |
|---|---|---|
| `vite` | 6.4.3 | 8.4.6 |
| `@vitejs/plugin-react` | 4.7.0 | 6.4.0 |
| `vitest` | 4.1.11, and 2.1.9 in 8 packages | 5.1.2 |
| `@vitest/coverage-v8` | 4.1.11 | 5.1.2 |
| `jsdom` | 29.1.1 (root), 25.0.1 (client, team-app, team-plugin, welcome) | 31.2.0 (design D10) |
| `@testing-library/jest-dom` | 7.0.1 | 8.0.0 |

- Vite 6 now gets backports only (npm tag `previous`).
- `@electron-forge/plugin-vite` 8 already targets Vite 8. Today it runs on
  Vite 6, which its release notes no longer support.
- This change owns the build-only advisories that
  `bump-runtime-security-advisories` leaves open: `vitest` 2, `tinypool` 1 and
  `vite` 5 in 8 packages (critical), and `parse5` 7 through `jsdom` 25 (high).
  The target versions no longer contain them.
- A spike built the client in 1.2 s instead of 20.6 s.

The bump is not a pure version change. In the spike a plain swap built without
an error but loaded Monaco, KaTeX and the diff viewer on the first page:
2.55 MB of gzipped JavaScript instead of 1.15 MB. A half-correct fix passed
nearly all chunk tests and showed a blank page. The plan therefore changes the
chunk rules and adds a real browser check.

## What Changes

- **Test tools:** `vitest` and `@vitest/coverage-v8` 5.1.2, `jest-dom` 8,
  `jsdom` 31.2 everywhere (not 31.3: design D10), including the 8 packages on `vitest` 2.
  - `scripts/test-selection/graph.mjs`: pass the real-process config's own
    root. Vitest 5 otherwise finds 0 of its 26 files.
  - Rename `provision.test.ts` in `packages/blender`. Vitest 5 applies
    `--exclude` to every project, and the slow-tier entry of `craft-apps` has
    the same relative path, so the blender test would silently stop running.
  - Adapt four tests and six typed test helpers; fix one unmount timer in
    `PackageDetailsDialog.tsx`.
- **Vite 8 and plugin-react 6:**
  - `packages/client/vite.config.ts`: replace `manualChunks` with ordered
    `codeSplitting` groups.
  - Remove the `FlowGraph` re-export from the flows plugin's client index. It
    pulls a lazy feature into the first page under Rolldown.
  - Electron, welcome, team-app, shell and the plugin client preset: replace
    options that Vite 8 ignores or deprecates.
  - Electron main build: set the Node platform in the config itself. Without
    it, the `PW_ELECTRON_DEV` test loop, which does not use Forge, fails.
  - Plugin client preset: convert `require("react")` in bundled CommonJS
    packages to imports. Vite 8 leaves the `require` in, so the build passes
    and the plugin throws in the browser.
- **Browser boot check (new):** CI starts the built client in Chromium and
  fails on a blank page, an uncaught error or a broken host module.
- **CI warning gate:** Rolldown prints no "Circular chunk" warning, so that
  check can no longer fail. A test on the built files replaces it.
- **Mock site (`frontend-mockup-loop`):**
  - Pass `--bypass-lock` on Vite 8.4 or later, which otherwise refuses a
    second dev server for the same project.
  - Accept plugin-react 6 and exclude the vulnerable Vite 8.0 to 8.3 range.
- **BREAKING for plugin authors who build with our preset:** the `vite` peer of
  `dashboard-plugin-runtime` moves from `^6.0.0` to `^8.4.0`
  (owner decision 2026-12-27). Plugin bundles that are already built keep
  working.
- **Welcome page size:** shrink first; if a page is still over its limit, work stops
  and the owner decides with the measured sizes (design D9).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `client-build-config`:
  - "Production build is free of mechanical warnings": chunk cycles are
    checked on the built files instead of in the build log.
  - New requirement: the built client starts in a real browser.

## Impact

- **Manifests:** root and 23 packages, `pnpm-lock.yaml`. `vite` stays in the
  client's `dependencies` (`git-install-omit-dev-build`).
- **Code:** `packages/client`, `packages/electron`,
  `packages/{welcome,shell,team-app,flows-plugin,dashboard-plugin-runtime,dashboard-plugin-skill,mockup-loop,blender}`,
  `scripts/test-selection`, `.github/workflows/ci.yml`.
- **Browsers:** Vite's default target becomes Safari 16.4 and Chrome 111. This
  is the floor Tailwind CSS 4 already sets, so no supported browser is lost.
- **Platforms:** Node floor is unchanged (`>=26`). Rolldown ships binaries for
  macOS arm64/x64, Linux x64/arm64 (glibc and musl) and Windows x64/arm64.
- **Blocked by** `bump-runtime-security-advisories`: this plan starts from its
  lockfile (Vite 6.4.6, Vitest 4.1.12, Forge 8.1.2) and its edits to
  `vite.config.ts` and the mockup-loop peer range.
- Docs: none - build and test tooling only; no docs-site page names these
  tools. Developer docs under `docs/` are updated via DocScribe.
- Mockup: skipped - version bump with no intended visual change.

## Discipline Skills

- `performance-optimization`: first-page size and build time are gates.
- `doubt-driven-review`: the chunk rules can pass file checks and still break
  the page; review them before they stand.
- `stable-tests`: the browser boot check starts a server and a browser.
- `review-code`: before commit.
