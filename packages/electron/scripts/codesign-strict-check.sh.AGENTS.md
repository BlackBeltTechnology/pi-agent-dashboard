# scripts/codesign-strict-check.sh — index

darwin guard: `ditto`-copies the packaged `.app`, ad-hoc signs the COPY (`codesign --force --deep --sign -`), then `codesign --verify --deep --strict`. Fails with codesign's `invalid destination for symbolic link in bundle` on an absolute/dangling link. Runs on every darwin leg (no `APPLE_IDENTITY` needed); the shipped artifact is untouched. See change: refresh-electron-bundled-components.
