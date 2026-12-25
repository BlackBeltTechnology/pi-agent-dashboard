#!/bin/sh
# One-off (test-plan #E4): every "$B/…" asset render.sh inlines must exist.
cd "$(git rev-parse --show-toplevel)" || exit 2
B=packages/pi-forms-bpmn/.pi/skills/bpmn-package-explorer/assets/bpmn-js
paths=$(grep -oE '\$B/[A-Za-z0-9./_-]+' packages/eng-disciplines/.pi/skills/rebuild-package-diagrams/scripts/render.sh | sort -u | sed 's|^\$B/||')
[ -n "$paths" ] || { echo "no \$B paths found in render.sh"; exit 2; }
rc=0
for p in $paths; do if [ -s "$B/$p" ]; then echo "ok   $p"; else echo "FAIL $p"; rc=1; fi; done
exit $rc
