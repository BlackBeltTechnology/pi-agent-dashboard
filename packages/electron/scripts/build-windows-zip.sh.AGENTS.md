# scripts/build-windows-zip.sh — index

Local Windows ZIP/installer build (native win32 path + Docker cross path). Native path: `bundle-server.mjs` (Step 2) yields the final layout; Step 3 only strips non-win32 node-pty prebuilds — NO second `npm install` (it would treat the materialized `@blackbelt-technology/*` copies as extraneous). See change: slim-windows-install-file-count.
