# release-process.md — index

Cut release how-to. Promote CHANGELOG `[Unreleased]` → versioned, bump + tag; CI publishes npm + Electron + GitHub Release; `discord-announce` job posts Discord announcement. Conventional Commits enforced by review only.

Rehearsal coverage table lists `runtime-asset` matrix (`_runtime-asset.yml`, called by `publish.yml` release mode + `nightly.yml` rehearsal mode). Windows `tar` path covered; `EXDEV` fallback not. darwin-arm64 runner `macos-latest`. See change: `rehearse-runtime-asset-matrix`.

Windows update metadata: `github-release` merges x64 + arm64 `latest.yml` → one file via `scripts/merge-latest-yml.py` (renamed from the macOS-only merge script; macOS `latest-mac.yml` path unchanged), then `--verify` gates upload. Manual re-announce: `announce-release.yml` (`tag` input) → `scripts/announce-release.mjs`. See change: `release-pipeline-followups-0-12`.

macOS update metadata: darwin legs emit DMG + `.zip` per arch (`electron-builder --mac --prepackaged`, no CLI target; `mac.target: [dmg, zip]`). `github-release` merges `latest-mac.yml` (`find ... | LC_ALL=C sort`, arm64 first), then `merge-latest-yml.py --verify --platform mac` gates upload (one ZIP per DMG arch, sha512/size, root = `files[0]`). Darwin leg runs `scripts/zip-roundtrip-check.sh` (ditto extract to `$RUNNER_TEMP`, manifest diff, codesign strict parity). See change: `add-macos-update-zip`.

`## Dependency refresh` section: `pnpm update -r --no-save --lockfile-only` + full `pnpm install`; override rule (selector bounded in one major, GHSA ids + removal condition, audit-after-refresh); npm channel ignores overrides (`runtime-lock.json` → `package-lock.json`, `npm audit --package-lock-only`); Playwright root pin + overrides + docs-site + skill move together; triage check via `scripts/check-advisory-triage.mjs --snapshot --triage`. See change: `bump-runtime-security-advisories`.
