# scripts/assert-release-lock-bundle.mjs — index

CLI + `checkReleaseLockBundle(dir, version)`: fails unless `runtime-manifest.json` has `installMode: "release-lock"` and `lockVersion` = X. Version from argv or `$RELEASE_VERSION`. Run by `_electron-build.yml` when `release_lock` true. See change: pin-electron-bundle-dependency-tree.
