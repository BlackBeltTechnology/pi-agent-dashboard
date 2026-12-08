# scripts/assert-runnable-bundle.mjs — index

Runnable-bundle assertion per electron leg. win32 requires `git/cmd/git.exe`, `git/usr/bin/sh.exe` + `bash.exe`, license, exact arch libdir (`mingw64` x64 / `clangarm64` arm64 via `GIT_TARGET_ARCH`). See change: embed-git-bash-on-windows, fix-windows-bundled-bash-exe.
