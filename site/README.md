# pi-dashboard.dev

The marketing site: **one hand-written static page**. No framework, no build
output to compile, no dependencies — `npm run build` is a copy plus a
reference check.

It replaced an Astro + Tailwind + Preact site. What that swap costs and buys is
recorded below, because both matter when deciding whether to add anything back.

```
site/
├── index.html        the page: markup, all CSS, ~150 lines of vanilla JS
├── 404.html          same tokens, same theme script
├── privacy.html      privacy policy (Google verification; [[placeholders]] until legal review)
├── terms.html        terms of service (same)
├── oauth/return.html static Google sign-in return page; meta-CSP pinned by sha256 (see below)
├── csp.mjs           inline-hash check used by build.mjs and the return-page check (not shipped)
├── field.js          the 3D slab field behind the page (three.js)
├── vendor/           three.module.min.js, vendored so the page needs no install
├── media/            hero film (dark + light) and posters
├── public/           copied to the site root: CNAME, favicon, og-card.jpg, robots.txt, sitemap.xml, llms.txt
├── build.mjs         assembles dist/ from an allowlist
└── design-scratch/   design source — NOT deployed (see below)
```

## Commands

`site/` is NOT a pnpm workspace member (`pnpm-workspace.yaml` lists `packages/*`
only), so `-w site` does not resolve. Run these from `site/`:

```bash
cd site
npm run dev            # serve site/ at http://localhost:8791
npm run build          # -> site/dist (what GitHub Pages uploads)
npm run preview        # serve the built dist/
npm run audit          # layout/regression gate, exit 1 on a defect
npm run audit -- --links   # ...and every external link resolves
npm run check:return   # Chromium check of oauth/return.html (needs a prior build); -- --links adds the audit link check
npm run shots          # screenshot matrix -> /tmp/mockup-shots
npm run sync-release   # rewrite the download block from the latest GH release
npm run check-release  # exit 1 if that block is stale
```

There is nothing to install first — `site/package.json` has no dependencies.
The audit/shot scripts borrow Playwright from the repo root.

## Return page (`oauth/return.html`)

Google redirects here for dashboards on another computer; the page clears the code from the
address bar, shows the target dashboard origin and navigates the same window to its remote callback
only after a click. GitHub Pages sends no headers, so its CSP is a `<meta>` pinning the one inline
script and style by sha256. After **any** edit of that script or style, `npm run build` fails with
the new hashes — paste them into the meta tag. `build.mjs` also fails on a missing local reference in
any shipped page and warns while a page still contains `[[placeholders]]`. `robots.txt` disallows
`/oauth/`; the sitemap stays canonical-page-only.

## Release data is inline — and that is the one real cost

Astro fetched the latest GitHub release **at build time**, so download links and
byte sizes were always current. A static page cannot. The replacement is
`design-scratch/scripts/sync-release.mjs`, which rewrites the download block in
`index.html` from the GitHub API and is run automatically by
`.github/workflows/sync-release-version.yml` on every `release: published`,
committing the diff to develop. `deploy-site.yml` also runs `check-release` and
logs (without blocking) when the page is behind.

Assets are matched by **shape** — extension plus arch suffix — never by
filename, because electron-builder puts the version in every name and a literal
match would break on exactly the release the script exists to track.
The Linux tab's commands are text, not links. Each sits in a `data-rel-cmd`
block: the script sets the version inside it and hides the block unless the
release has the x64 and the arm64 file the command names. A block with
`data-after-release="vX.Y.Z"` also stays hidden until a newer release (`off` =
never). Keep the `<!-- /data-rel-cmd -->` closing markers.

`.blockmap` and `.yml` files are filtered out: they share those suffixes and
are update metadata, not downloads.

## Theme

Three modes — System / Light / Dark — carried over from the Astro site,
including its storage key `pi-theme`, so anyone who already picked a theme
there keeps it. An inline script in `<head>`, before any stylesheet, resolves
it before first paint; a `matchMedia` listener re-resolves live when the OS
flips, but only while the choice is still "system". Dark is signalled by the
*absence* of `data-theme="light"`, which is also what `field.js` observes.

## design-scratch/ is not deployed

The design source the site is drawn from: the `field.js` physics lab, the
screenshot/audit scripts, the hyperframes video projects, and reference
captures. The product-shot pipeline (feature screenshots of the dashboard)
moved to `packages/docs-site/capture/`, which now records HTML frames instead of
PNGs. The hero video plates (`video/hero2/assets/`) are committed and no longer
regenerated (`video/hero2/prep-assets.mjs` is a no-op: its PNG source tree is
gone). `build.mjs` copies from an **allowlist**, so
none of it can reach the artifact by accident, and `deploy-site.yml` excludes
`site/design-scratch/**` from its path filter so iterating there never deploys.
Heavy machine output (`out/`, `renders/`) is gitignored.

Start with [`design-scratch/PLAYBOOK.md`](design-scratch/PLAYBOOK.md) — the
serve/shoot/audit loop and the traps that cost time once each.

## /docs is a separate app

The end-user guide at `pi-dashboard.dev/docs/` is NOT built here. It is the
Astro + Starlight package `packages/docs-site`, which `deploy-site.yml` builds
and copies into `site/dist/docs/` after this build (like the shell at `/app/`).
This page stays framework-free and `npm run build` here never touches it.

The header carries a **Docs** icon link (`https://pi-dashboard.dev/docs/`, an absolute URL so
`build.mjs` treats it as external and a clean checkout builds without a docs build) placed before
Discord. Its label sheds like Discord's on narrow screens and the Discord icon hides below 480 px
(Discord stays linked from the footer). `.tt` (the theme toggle) has `flex-shrink: 0`: it clips
itself with `overflow: hidden`, so without it a crowded header squeezed it to a sliver.
`shoot.mjs --audit` fails when `.tt` loses its intrinsic width or the Docs link is hidden.
Contract: `packages/shared/src/__tests__/site-docs-link-contract.test.ts`.

## What the swap gave up

- Build-time release data (replaced by the sync script above).
- MDX content collections, the Preact islands, the Tailwind class layer.
- `astro check` type checking, and the 50 KB JS bundle budget — there is no
  bundle now; the only JS is inline plus `field.js`.

If any of that is needed again, it is a re-introduction, not a revert: the old
components are gone from the tree and live only in git history.
