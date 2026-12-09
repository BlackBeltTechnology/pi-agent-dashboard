# __tests__/site-docs-link-contract.test.ts — index

Static contract for the landing page's Docs link (E35, E36): `site/index.html` header actions hold `a[href="https://pi-dashboard.dev/docs/"]` named "Docs" outside `<nav>`, before Discord; `.tt` declares `flex-shrink: 0`; a clean checkout with no docs build runs `cd site && npm run build` to exit 0 with no missing-ref error (the absolute URL is external to `build.mjs`). See change: add-public-docs-animated-tutorials.
