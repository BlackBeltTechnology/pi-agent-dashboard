# scripts/download-node.sh — index

Downloads + strips official Node (`BUNDLED_NODE_VERSION`) into `resources/node/` (darwin/linux). Linux: bundles pinned Debian bookworm `libatomic1` `12.2.0-14+deb12u1` (SHA-256-verified, real file `lib/libatomic.so.1`) + `patchelf --set-rpath '$ORIGIN/../lib'` on `bin/node` — Node 26 links `libatomic.so.1` (NEEDED, no RPATH), absent on bare Ubuntu 22.04 → AppImage glibc-floor probe failed. Requires `patchelf` (CI apt, `Dockerfile.build`). Pattern: streamlink-twitch-gui#798.
