## 1. Failing checks first (TDD)

- [x] 1.1 `scripts/__tests__/dependency-declarations.test.mjs`: `checkRemoteSpecs` fixtures (URL / git / github shorthand / registry / workspace / private package); repo manifests pass
- [x] 1.2 Rewrite the `xlsx CDN pin integrity` block in `packages/shared/src/__tests__/advisory-triage-check.test.ts` as `vendored xlsx integrity` (match, tampered file, missing PROVENANCE, leftover `xlsx` dep)
- [x] 1.3 Contract test: `_smoke.yml` has the npm-12 job (no `allow-remote` override)
- [x] 1.4 Confirm 1.1–1.3 fail before the implementation

## 2. Vendor SheetJS 0.20.3

- [x] 2.1 Download `xlsx-0.20.3.tgz`; verify sha512 equals the old lock integrity (`sha512-oLDq3jw7…`)
- [x] 2.2 Add `packages/server/vendor/xlsx/{xlsx.mjs,xlsx.d.mts,LICENSE,PROVENANCE.json}` (unmodified bytes)
- [x] 2.3 `office-preview.ts`, `office-preview.test.ts`, `file-raw-render-endpoints.test.ts` import the vendored file
- [x] 2.4 `packages/server/package.json`: drop `xlsx`, add `vendor/` to `files`; regenerate `pnpm-lock.yaml`
- [x] 2.5 Biome + knip ignore `vendor/`; typecheck clean

## 3. Integrity + npm 12 gates

- [x] 3.1 Rewrite `checkXlsxPin` in `scripts/check-advisory-triage.mjs` as a vendored-file digest check
- [x] 3.2 Add `checkRemoteSpecs` to `scripts/verify-release-deps.mjs` and call it from `collectFailures`
- [x] 3.3 Add `standalone-install-smoke-npm12` to `_smoke.yml`
- [x] 3.4 Update comments in `runtime-stager.ts`/test (flag stays: older release locks) and `dependency-declarations.test.mjs`

## 4. Verify

- [x] 4.1 Server office-preview + file-raw-render tests green against the vendored file
- [x] 4.2 Packed install with real npm 12.0.2 and empty cache succeeds with default `allow-remote` (local repro of the report)
- [x] 4.3 `npm test`, `npm run quality:changed`, enforcers (ship-it 4.4) green

## 5. Docs

- [x] 5.1 `docs/security/deployment-process-supply-chain.md`: replace the remote-tarball row; add re-vendor procedure
- [x] 5.2 `docs/faq.md` install entries + README install note; CHANGELOG `[Unreleased]` (cdn.sheetjs.com allowlist no longer needed)
- [x] 5.3 Directory `AGENTS.md` rows for new/changed files (delegate `docs/` prose to DocScribe)

## 6. Manual / post-merge

- [x] 6.1 (manual-only) Remove `--allow-remote=all` from the `add-claude-code-plugin` bootstrap once this ships
