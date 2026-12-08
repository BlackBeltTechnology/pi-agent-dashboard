# scripts/download-git-windows.mjs — index

Downloads + SHA-256-verifies + extracts pinned dugite-native tarball into `resources/git/` (win32 only, no-op elsewhere); then `ensureBundledBashExe` copies `sh.exe` → `bash.exe`; writes `THIRD-PARTY-LICENSE.txt`. Run by `bundle-server.mjs`. See change: embed-git-bash-on-windows, fix-windows-bundled-bash-exe.
