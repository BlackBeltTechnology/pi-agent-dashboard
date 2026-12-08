# scripts/lib/ensure-bundled-bash-exe.mjs — index

`ensureBundledBashExe(gitDir)`: copies `usr/bin/sh.exe` → `usr/bin/bash.exe` (pi `getShellConfig` resolves only a file named `bash.exe`). Throws when `sh.exe` missing; no-op when `bash.exe` exists. Called by `download-git-windows.mjs` right after `extract()`. Test: `src/__tests__/ensure-bundled-bash-exe.test.ts`. See change: fix-windows-bundled-bash-exe.
