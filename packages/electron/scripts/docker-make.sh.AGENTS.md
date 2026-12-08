# scripts/docker-make.sh — index

Docker cross-build driver (linux/win32): `bundle-server.mjs --source-only`, in-container `npm install`, symlink materialization, then `node /build/$ELECTRON_DIR/scripts/lib/prune-bundle.mjs --finalize .` (same final layout + prune as `bundle-server.mjs`) before the platform branches. Pinned by `src/__tests__/docker-make-windows-bundle.test.ts`. See change: slim-windows-install-file-count.
