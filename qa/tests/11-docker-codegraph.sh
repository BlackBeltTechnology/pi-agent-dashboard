#!/usr/bin/env bash
# Test (change: add-codegraph-code-plane, test-plan C4/C5): the docker image carries `codegraph` ONLY when
# built with the opt-in build arg, and never phones home.
#  C4  default build            -> no `codegraph` on PATH (the code plane is a clean no-op)
#  C5  --build-arg ...ENABLED=1 -> pinned `codegraph` resolves on PATH, telemetry is off, and it runs with
#                                  NO network (so there is no outbound telemetry to observe).
set -euo pipefail

echo "=== Test: docker image — opt-in CodeGraph ==="

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "SKIP: docker is not available"
  exit 0
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OFF_TAG="pi-dashboard-codegraph-off:test"
ON_TAG="pi-dashboard-codegraph-on:test"

# The `base` stage carries the CodeGraph step — the cheapest build that validates it.
docker build --target base -t "${OFF_TAG}" -f "${REPO_ROOT}/docker/Dockerfile" "${REPO_ROOT}"
docker build --target base --build-arg CODEGRAPH_ENABLED=1 -t "${ON_TAG}" -f "${REPO_ROOT}/docker/Dockerfile" "${REPO_ROOT}"

# C4: default image has no codegraph.
if docker run --rm "${OFF_TAG}" sh -c 'command -v codegraph' >/dev/null 2>&1; then
  echo "FAIL (C4): the default image must not carry codegraph"
  exit 1
fi
echo "PASS (C4): default image has no codegraph"

# C5: opt-in image resolves the pinned binary, telemetry disabled, runs with the network cut.
ver="$(docker run --rm --network none "${ON_TAG}" codegraph version 2>&1 | head -1)"
echo "codegraph version: ${ver}"
echo "${ver}" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+' || { echo "FAIL (C5): codegraph version did not report a semver"; exit 1; }

env_tel="$(docker run --rm "${ON_TAG}" sh -c 'echo "${CODEGRAPH_TELEMETRY:-}"')"
[ "${env_tel}" = "0" ] || { echo "FAIL (C5): CODEGRAPH_TELEMETRY is '${env_tel}', expected 0"; exit 1; }

status="$(docker run --rm --network none "${ON_TAG}" codegraph telemetry status 2>&1 || true)"
echo "${status}" | grep -qi 'disabled' || { echo "FAIL (C5): telemetry is not reported disabled: ${status}"; exit 1; }

echo "PASS (C5): opt-in image resolves codegraph on PATH; telemetry disabled; works with no network"
