#!/usr/bin/env bash
#
# Start a built AppImage the way a user does: run the file itself, NOT unpacked
# (`--appimage-extract` bypasses the launcher and hides its missing libraries).
#
# Runs in a clean container as a normal user whose home is outside /tmp (the
# server refuses port 8000 for a home under /tmp), under Xvfb, and waits for
# /api/health. The container is --privileged because FUSE mounts need it.
#
# Usage: appimage-start-test.sh <file.AppImage> <fuse3|fuse>
#   fuse3  Ubuntu 24.04 with only `fuse3`: proves libfuse.so.2 is not needed.
#   fuse   Ubuntu 22.04 with only `fuse`:  proves FUSE 2 mount tools work.
# Exit 0: /api/health answered within 90 s. 1: it did not (launcher output is
# printed). 2: usage, or the container does not match the case.
#
# See change: add-linux-install-methods (D2).
set -euo pipefail

APPIMAGE="${1:-}"
FUSE_PKG="${2:-}"
case "$FUSE_PKG" in
  fuse3) IMAGE=ubuntu:24.04 ;;
  fuse)  IMAGE=ubuntu:22.04 ;;
  *)     IMAGE="" ;;
esac
if [ -z "$IMAGE" ] || [ ! -f "$APPIMAGE" ]; then
  echo "usage: appimage-start-test.sh <file.AppImage> <fuse3|fuse>" >&2
  exit 2
fi
ART_DIR="$(cd "$(dirname "$APPIMAGE")" && pwd)"

echo "Starting $(basename "$APPIMAGE") on $IMAGE with only '$FUSE_PKG'"
docker run --rm -i --privileged --shm-size=1g \
  -v "$ART_DIR":/art:ro \
  -e APPIMAGE_NAME="$(basename "$APPIMAGE")" \
  -e FUSE_PKG="$FUSE_PKG" \
  "$IMAGE" bash -s <<'CONTAINER'
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
# Ubuntu 24.04 renamed libasound2; the old name is ambiguous there.
if [ "$FUSE_PKG" = fuse3 ]; then ALSA=libasound2t64; else ALSA=libasound2; fi
{
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends "$FUSE_PKG" "$ALSA" \
    libgtk-3-0 libnss3 libgbm1 libxss1 libxtst6 libsecret-1-0 \
    xvfb xauth ca-certificates curl
} >/tmp/apt.log 2>&1 || { cat /tmp/apt.log; exit 2; }

# The case only proves something on a system that lacks the other FUSE version.
ldconfig -p >/tmp/libs.txt
if grep -qE '[[:space:]]libz\.so ' /tmp/libs.txt; then
  echo "::error::development library libz.so is present: the test proves nothing"; exit 2
fi
if [ "$FUSE_PKG" = fuse3 ]; then
  if grep -q 'libfuse\.so\.2' /tmp/libs.txt; then
    echo "::error::libfuse.so.2 is present: the test proves nothing"; exit 2
  fi
elif command -v fusermount3 >/dev/null; then
  echo "::error::fusermount3 is present: the test proves nothing"; exit 2
fi

useradd -m tester
install -o tester -g tester -m 755 "/art/$APPIMAGE_NAME" /home/tester/app.AppImage
cat >/home/tester/run.sh <<'USER'
set -uo pipefail
cd "$HOME"
mkdir -p .pi/dashboard
touch .pi/dashboard/first-run-done
xvfb-run -a ./app.AppImage >launcher.log 2>&1 &
APP_PID=$!
T0=$SECONDS
while [ $((SECONDS - T0)) -lt 90 ]; do
  if curl -fsS --max-time 2 -o /dev/null http://localhost:8000/api/health 2>/dev/null; then
    echo "Reached /api/health after $((SECONDS - T0))s"
    exit 0
  fi
  if ! kill -0 "$APP_PID" 2>/dev/null; then
    wait "$APP_PID"
    echo "::error::AppImage exited with status $? before /api/health answered"
    break
  fi
  sleep 1
done
echo "::error::AppImage did not reach /api/health"
echo "--- launcher output ---"
cat launcher.log
echo "--- server.log ---"
cat .pi/dashboard/server.log 2>/dev/null || echo "(none)"
exit 1
USER
# </dev/null: this script itself arrives on stdin.
runuser -u tester -- env HOME=/home/tester bash /home/tester/run.sh </dev/null
CONTAINER
