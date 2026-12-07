# archive-guard.ts — index

Traversal-safe archive extraction (D4/B13). `extractArchiveSafely(kind, archive, outDir)`: list tar/zip (names + types, matched by index, `LC_ALL=C`), reject absolute / `..` / control-char / non-file entries fail-closed, extract to fresh dir, `backstopWalk` lstat/realpath. Host tar/unzip (bsdtar + GNU pinned by fixtures). See change: harden-untrusted-content-ingestion.
