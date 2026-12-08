# scripts/build-installer.sh — index

Local installer build. Bundle freshness: rebundles when `.bundle-stamp` missing or any path printed by `bundle-watch-paths.mjs` is newer; after a rebundle runs `assert-bundled-plugins-complete.mjs`. See change: bundle-plugin-third-party-deps. darwin: `electron-builder --mac --prepackaged` (no CLI target → DMG + update ZIP from `electron-builder.yml` `mac.target`). See change: add-macos-update-zip.
