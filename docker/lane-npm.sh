#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# npm shim for the plugin E2E lane (change: externalize-flows-and-subagents, test-plan #F8).
#
# test-up.sh (PI_E2E_PLUGIN_LANE=runtime) stages this as `<lane>/bin/npm`; test-entrypoint.sh sets pi's
# `npmCommand` (settings.json) to it, so the dashboard's package operations (`POST /api/packages/update`) resolve a
# "newer published version" of a lane plugin WITHOUT a registry. A spec drops, per package, into $PI_LANE_UPDATE_DIR
# (default ~/.pi/lane-update):
#     <name with / -> __>.version   the version `npm view` reports
#     <name with / -> __>.tgz       the packed v+1 tarball `npm install` extracts over the managed install
# Anything else (or no drop) is delegated to the real npm untouched.
# ---------------------------------------------------------------------------
set -euo pipefail
UPDATE_DIR="${PI_LANE_UPDATE_DIR:-$HOME/.pi/lane-update}"
ORIG=("$@")
REAL_NPM="${PI_LANE_REAL_NPM:-}"
if [ -z "$REAL_NPM" ]; then
  while IFS= read -r cand; do
    [ "$(cd "$(dirname "$cand")" && pwd)/$(basename "$cand")" = "$(cd "$(dirname "$0")" && pwd)/$(basename "$0")" ] || { REAL_NPM="$cand"; break; }
  done < <(type -ap npm)
fi

name_of() { # <spec> -> package name without @version / @latest
  local s="$1" rest
  if [[ "$s" == @*/* ]]; then rest="${s#@}"; printf '@%s' "${rest%%@*}"; else printf '%s' "${s%%@*}"; fi
}
key_of() { printf '%s' "$1" | sed 's#/#__#g'; }

case "${1:-}" in
  view)
    name="$(name_of "${2:-}")"
    f="$UPDATE_DIR/$(key_of "$name").version"
    if [ -f "$f" ]; then printf '"%s"\n' "$(cat "$f")"; exit 0; fi
    ;;
  install)
    shift
    specs=(); prefix=""
    while [ $# -gt 0 ]; do
      case "$1" in
        --prefix) prefix="$2"; shift 2 ;;
        -*) shift ;;
        *) specs+=("$1"); shift ;;
      esac
    done
    all=1
    [ -n "$prefix" ] && [ "${#specs[@]}" -gt 0 ] || all=0
    for s in "${specs[@]}"; do [ -f "$UPDATE_DIR/$(key_of "$(name_of "$s")").tgz" ] || all=0; done
    if [ "$all" = "1" ]; then
      for s in "${specs[@]}"; do
        n="$(name_of "$s")"
        mkdir -p "$prefix/node_modules/$n"
        tar -xzf "$UPDATE_DIR/$(key_of "$n").tgz" -C "$prefix/node_modules/$n" --strip-components=1
      done
      exit 0
    fi
    ;;
esac
exec "$REAL_NPM" "${ORIG[@]}"
