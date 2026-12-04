# release-process.md — index

Cut release how-to. Promote CHANGELOG `[Unreleased]` → versioned, bump + tag; CI publishes npm + Electron + GitHub Release; `discord-announce` job posts Discord announcement. Conventional Commits enforced by review only.

Rehearsal coverage table lists `runtime-asset` matrix (`_runtime-asset.yml`, called by `publish.yml` release mode + `nightly.yml` rehearsal mode). Windows `tar` path covered; `EXDEV` fallback not. darwin-arm64 runner `macos-latest`. See change: `rehearse-runtime-asset-matrix`.

Windows update metadata: `github-release` merges x64 + arm64 `latest.yml` → one file via `scripts/merge-latest-yml.py` (renamed from the macOS-only merge script; macOS `latest-mac.yml` path unchanged), then `--verify` gates upload. Manual re-announce: `announce-release.yml` (`tag` input) → `scripts/announce-release.mjs`. See change: `release-pipeline-followups-0-12`.
