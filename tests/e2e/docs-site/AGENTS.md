# DOX — tests/e2e/docs-site

Harness-free Playwright specs for `packages/docs-site`. Own directory because top-level `tests/e2e/*.spec.ts` must import the session-reap fixture (`scripts/__tests__/e2e-fixture-import.test.mjs`), which targets the docker harness.

| File | Purpose |
|------|---------|
| `docs-site.spec.ts` | L3 end-user docs (packages/docs-site) against the built static `dist/` served under `/docs/` by `packages/docs-site/scripts/serve-dist.mjs` — no docker harness. Own config `playwright.docs-site.config.ts` (`npm run test:e2e:docs-site`); excluded from `playwright.config.ts` via `testIgnore`. F1 `pi-theme=light` applied before first paint (MutationObserver on `document`); F2 theme select writes `pi-theme` (`auto`→`system`); F3 `<ThemedShot>` shows only the matching variant, no script; F4 mobile `<source>` at 390 px, desktop at 1440 px; F5 landing links + sidebar order; F6 prev/next boundaries + TOC; F7 Pagefind search with only `/docs/` static requests; F8 no CSP violations through theme toggle + search. See change: add-end-user-docs. |
