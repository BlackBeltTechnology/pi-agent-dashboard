## Context

`packages/server` depends on `xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`. npm 12 defaults
`allow-remote=none` and rejects it (`EALLOWREMOTE`), so `npm i -g @blackbelt-technology/pi-agent-dashboard`
fails on a current npm. Sole runtime use: dynamic `import("xlsx")` in
`packages/server/src/lib/office-preview.ts` (`XLSX.read`, `XLSX.utils.sheet_to_json`) for `GET /api/file/sheet`.

Advisory status (checked 2026-12): registry `xlsx` is frozen at 0.18.5; GHSA-4r6h-8v6p-xvw6 (prototype
pollution, < 0.19.3) and GHSA-5pgg-2g8v-p4x9 / CVE-2024-22363 (ReDoS, < 0.20.2) list *Patched versions: None* on
npm. The fixed code exists only on the SheetJS CDN (0.20.3, the pin). The registry line is not an option.

## Decision: vendor SheetJS 0.20.3 inside the server package (option A)

Commit the unmodified 0.20.3 ESM build under `packages/server/vendor/xlsx/` and import it by relative path.

| Option | Verdict |
|---|---|
| A. Vendor 0.20.3 | **Chosen.** Same patched code, zero behaviour change, no new parser attack surface. |
| B. Registry parser (read-excel-file / exceljs + own CSV) | Rejected: changes cell formatting/behaviour, new advisory surface (exceljs has open advisories), CSV path rewritten. |
| C. Optional lazy install | Rejected: runtime network install path + degraded preview for a core feature. |

### Layout

```
packages/server/vendor/xlsx/
  xlsx.mjs        # byte-identical to the 0.20.3 tarball's xlsx.mjs
  xlsx.d.mts      # tarball's types/index.d.ts (resolves types for the .mjs import)
  LICENSE         # Apache-2.0, from the tarball
  PROVENANCE.json # { version, sourceUrl, tarballIntegrity, files: { name: sha512 } }
```

- `office-preview.ts` and the two tests import `../../vendor/xlsx/xlsx.mjs` (relative). Server ships `src/` + `vendor/`
  (`files` gains `vendor/`); the loader runs TS in place, so no build step changes.
- The import is the plain namespace `await import("../../vendor/xlsx/xlsx.mjs")`; `read` and `utils` are named exports (the old `.default ?? module` fallback is dropped).
- Biome and knip ignore `vendor/` (precedent: `packages/browser-plugin/src/server/relay/vendor/`).
- Removing the dep removes the only remote spec from the published graph; `pnpm-lock.yaml` is regenerated.

### Integrity (replaces the CDN-pin check)

`scripts/check-advisory-triage.mjs --xlsx` currently verifies the lock entry for the CDN URL. It is rewritten to
verify the vendored files: sha512 of each file in `PROVENANCE.json.files` must match disk, the recorded
`tarballIntegrity` must equal the integrity the old lock carried (`sha512-oLDq3jw7…`), and no workspace
`package.json` may declare `xlsx`. A tampered or edited vendor file fails CI.

### npm 12 gate

Two layers, because a static scan alone does not prove the install works and an install alone is slow:

1. `checkRemoteSpecs(manifests)` added to the existing `scripts/verify-release-deps.mjs` (already run by `ci.yml`
   and the release workflow; static, offline, ~instant): every non-private workspace `package.json` (via the existing
   `piManifests`), all four dependency maps; fails on `http(s):`, `git:`, `git+…`, `github:`, `gitlab:`,
   `bitbucket:` specs and `user/repo` shorthand. No new script, no new CI step.
2. `_smoke.yml` gains `standalone-install-smoke-npm12`: Node 26, `npm i -g npm@12`, asserts
   `npm config get allow-remote` is `none`, then runs the existing `scripts/test-standalone-npm-install.sh`
   (packs every workspace, installs the tarballs with defaults). The reusable workflow already gates `publish.yml`.

## Things deliberately NOT changed

- `runtime-stager.ts` keeps `--allow-remote=all` (and its test): it installs *older* releases from their own
  `runtime-lock.json`, which still carries the CDN URL. Comment updated; flag removable once those releases age out.
- `scripts/generate-runtime-lock.mjs` keeps its flag (bundleDependencies tarballs; unrelated to xlsx).
- `add-claude-code-plugin`'s `--allow-remote=all` bootstrap workaround is not in this repository's tree; removal is a
  follow-up recorded in that change once this ships (noted in the PR).
- Archived change files (`openspec/changes/archive/**`, including the advisory triage doc) are immutable.

## Risks / Compatibility / Rollback

- Repo +~1 MB (one minified-ish ESM file); published server tarball +~1 MB, offset by dropping the tarball download.
- Behaviour: identical library bytes → identical parse results. Verified by the existing office-preview tests running
  against the vendored file.
- Air-gapped / mirror-only installs no longer need to allowlist `cdn.sheetjs.com` (CHANGELOG note).
- Rollback: revert the change; the old pin is restorable from git. No data/migration impact.
- Future SheetJS upgrades are a manual re-vendor (script-free: replace three files, update PROVENANCE.json); documented in
  `docs/security/deployment-process-supply-chain.md`.
