# scripts/scan-packaged-symlinks.mjs — index

CLI + `scanPackagedSymlinks({scanDir, appRoot})`: fails (exit 1, `::error::` per link) on any symlink under the packaged resources dir that is absolute, dangling, or resolves outside the app root; exit 2 on a missing dir. Run on every electron leg after packaging (darwin `.app/Contents/Resources`, linux `resources`, win32 `resources`). Tests: `src/__tests__/scan-packaged-symlinks.test.ts` (E9, X2). See change: refresh-electron-bundled-components.
