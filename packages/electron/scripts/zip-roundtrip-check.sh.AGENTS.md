# scripts/zip-roundtrip-check.sh — index

darwin guard `<src.app> <update.zip>`: extracts the ZIP (`ditto -x -k`, else `unzip`) into `$RUNNER_TEMP`/`$TMPDIR` (never `out/`); python3 manifest diff — files (path · mode · sha256) + symlinks (readlink); then `codesign-strict-check.sh` on the extracted `.app` + `codesign --verify --deep --strict` exit-status parity. `::error::` names each differing path. Exit 0/1/2. `ZIPCHECK_SKIP_CODESIGN=1` skips codesign (fixture tests). Run by `_electron-build.yml` darwin step after min-OS injection. See change: add-macos-update-zip (D4).
