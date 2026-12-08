# scripts/assert-bundle-file-budget.mjs — index

Packaged file-count budget gate. CLI `<resourcesDir> --platform <p> --arch <a> [--budget <n>]`; exports `BUDGETS` (per `<platform>-<arch>` leg, measured + 5%), `countFilesByDir`, `topDirs`, `main`. Counts regular files via `Dirent` (symlinks neither counted nor followed), whole `resources/` dir. Over budget → exit 1 + top-20 dirs by file count. No pinned budget → report, exit 0. Run after packaging on every `_electron-build.yml` leg. See change: slim-windows-install-file-count.
