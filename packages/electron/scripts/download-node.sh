#!/usr/bin/env bash
#
# Download and strip Node.js binary for Electron bundling.
# Usage: ./download-node.sh [version] [platform] [arch]
#
# Outputs to: resources/node/
# Strips: man pages, docs, headers, corepack, npm docs
#
set -euo pipefail

SCRIPT_DIR_FOR_VERSION="$(cd "$(dirname "$0")" && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR_FOR_VERSION/_node-version.sh"

NODE_VERSION="${1:-$BUNDLED_NODE_VERSION}"
PLATFORM="${2:-$(uname -s | tr '[:upper:]' '[:lower:]')}"
ARCH="${3:-$(uname -m)}"

# Normalize arch
case "$ARCH" in
  x86_64|amd64) ARCH="x64" ;;
  aarch64) ARCH="arm64" ;;
esac

# Normalize platform
case "$PLATFORM" in
  darwin|linux) ;;
  *) echo "Unsupported platform: $PLATFORM"; exit 1 ;;
esac

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
OUTPUT_DIR="$SCRIPT_DIR/../resources/node"
ARCHIVE_NAME="node-${NODE_VERSION}-${PLATFORM}-${ARCH}"

echo "Downloading Node.js $NODE_VERSION for $PLATFORM-$ARCH..."

TEMP_DIR=$(mktemp -d)
trap 'rm -rf "$TEMP_DIR"' EXIT

if [ "$PLATFORM" = "linux" ]; then
  URL="https://nodejs.org/dist/${NODE_VERSION}/${ARCHIVE_NAME}.tar.xz"
  curl -fsSL "$URL" -o "$TEMP_DIR/node.tar.xz"
  tar -xf "$TEMP_DIR/node.tar.xz" -C "$TEMP_DIR"
else
  URL="https://nodejs.org/dist/${NODE_VERSION}/${ARCHIVE_NAME}.tar.gz"
  curl -fsSL "$URL" -o "$TEMP_DIR/node.tar.gz"
  tar -xf "$TEMP_DIR/node.tar.gz" -C "$TEMP_DIR"
fi

# Copy and strip
rm -rf "$OUTPUT_DIR"
mkdir -p "$OUTPUT_DIR/bin" "$OUTPUT_DIR/lib"

cp "$TEMP_DIR/$ARCHIVE_NAME/bin/node" "$OUTPUT_DIR/bin/"
cp -r "$TEMP_DIR/$ARCHIVE_NAME/lib/node_modules" "$OUTPUT_DIR/lib/"

# Strip npm docs, man, unnecessary files
rm -rf "$OUTPUT_DIR/lib/node_modules/npm/man"
rm -rf "$OUTPUT_DIR/lib/node_modules/npm/docs"
rm -rf "$OUTPUT_DIR/lib/node_modules/npm/changelogs"
rm -rf "$OUTPUT_DIR/lib/node_modules/corepack"

# Linux: official Node 26 binaries link libatomic.so.1 dynamically (NEEDED,
# no RPATH), absent on minimal installs -> bundled node fails to start
# ("libatomic.so.1: cannot open shared object file"). Bundle it next to node
# and point node's RPATH at it, so .deb + AppImage are self-contained.
# Same fix as streamlink-twitch-gui#798. Pinned Debian bookworm libatomic1
# (glibc >= 2.14, well under the 22.04 / 2.35 floor); real file, no symlink
# (scan-packaged-symlinks.mjs).
if [ "$PLATFORM" = "linux" ]; then
  LIBATOMIC_VER="12.2.0-14+deb12u1"
  case "$ARCH" in
    x64)   DEB_ARCH=amd64; TRIPLET=x86_64-linux-gnu
           LIBATOMIC_SHA256=fbd4e154a6b444229ea002cc209df099209c0adc09102e5fd21239a3d2b55e2d ;;
    arm64) DEB_ARCH=arm64; TRIPLET=aarch64-linux-gnu
           LIBATOMIC_SHA256=1693aa13ce2b30d061a519fc28b77b9bab8c8e45804ced5969d99821e1bc2159 ;;
    *) echo "Unsupported linux arch for libatomic bundling: $ARCH"; exit 1 ;;
  esac
  if ! command -v patchelf >/dev/null 2>&1; then
    echo "patchelf is required to bundle libatomic for linux (apt-get install patchelf / brew install patchelf)"
    exit 1
  fi
  DEB="$TEMP_DIR/libatomic1.deb"
  curl -fsSL "https://deb.debian.org/debian/pool/main/g/gcc-12/libatomic1_${LIBATOMIC_VER}_${DEB_ARCH}.deb" -o "$DEB"
  if command -v sha256sum >/dev/null 2>&1; then
    GOT=$(sha256sum "$DEB" | cut -d' ' -f1)
  else
    GOT=$(shasum -a 256 "$DEB" | cut -d' ' -f1)
  fi
  if [ "$GOT" != "$LIBATOMIC_SHA256" ]; then
    echo "libatomic1 sha256 mismatch: got $GOT, want $LIBATOMIC_SHA256"; exit 1
  fi
  mkdir -p "$TEMP_DIR/libatomic"
  (cd "$TEMP_DIR/libatomic" && ar x "$DEB" && tar -xf data.tar.xz)
  cp -L "$TEMP_DIR/libatomic/usr/lib/$TRIPLET/libatomic.so.1" "$OUTPUT_DIR/lib/libatomic.so.1"
  patchelf --set-rpath '$ORIGIN/../lib' "$OUTPUT_DIR/bin/node"
  echo "Bundled libatomic.so.1 ($LIBATOMIC_VER $DEB_ARCH); node RPATH=$(patchelf --print-rpath "$OUTPUT_DIR/bin/node")"
fi

# Create npm symlink
ln -sf "../lib/node_modules/npm/bin/npm-cli.js" "$OUTPUT_DIR/bin/npm"

SIZE=$(du -sh "$OUTPUT_DIR" | cut -f1)
echo "Node.js $NODE_VERSION installed to $OUTPUT_DIR ($SIZE)"
