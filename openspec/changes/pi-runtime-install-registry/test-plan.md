# Test Plan — pi-runtime-install-registry

Stage: design   Generated: 2026-12-15

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | One path derives both entries | EP | L1 | automated | folder with package.json + dist/cli.js + dist/index.js | derivePiInstall | spawnEntry, moduleEntry and version returned |
| E2 | One path derives both entries | EP | L1 | automated | `dist/index.js` path | derivePiInstall | same package dir, spawnEntry = dist/cli.js |
| E3 | One path derives both entries | EP | L1 | automated | `~/x/pi` | derivePiInstall | `~` expanded to home before checks |
| E4 | One path derives both entries | BVA | L1 | automated | `./rel/pi` | derivePiInstall | rejected, message names absolute path or `~/` |
| E5 | One path derives both entries | EP | L1 | automated | folder with no pi package | derivePiInstall | rejected, reason "No pi found there" |
| E6 | Below-floor can be listed not selected | BVA | L1 | automated | version 1.6.2, floor 1.8.0 | add then select | listed with tooOld; select returns 400, no override written |
| E7 | Saved selection is always a selected row | decision-table | L1 | automated | saved pin matches added install / matches none / absent | open picker | row selected / "Current" row selected / Built-in selected |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Selecting does not write | state-transition | L3 | automated | saved = Built-in, pending = other row | press Discard | saved row selected, zero POSTs |
| F2 | No picker-local Apply | state-transition | L3 | automated | any row selected | render + press Save | no Apply button or confirm dialog; one POST /api/pi/runtime |
| F3 | Splitting lanes explicit | decision-table | L1 | automated | saved spawn and import in different package dirs | open picker | Advanced expanded, difference shown |
| F4 | Saved selection survives reload | state-convergence | L3 | automated | add fixture pi folder, select, Save | reload page | row still selected; tool-overrides.json holds both entries |
| F5 | Layout matches approved mock | visual/subjective | — | manual-only | picker in light and dark theme | reviewer compares to mock | [judgment: matches accepted mock, no overflow at 375px] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Both consumers written in one transaction | fault-injection (abort) | L1 | automated | persist throws | POST /api/pi/runtime | 500 envelope; neither override changed |
| X2 | Registry writes network-guarded | decision-table | L1 | automated | request from non-allowed network | POST /api/pi/installs | rejected like /api/pi/runtime |
| X3 | Registered install deleted from disk | fault-injection (abort) | L1 | automated | added path removed | GET /api/pi/installs | row marked missing and not selectable |
| X4 | Windows shim | visual/subjective | — | manual-only | `pi.cmd` on a Windows host | add then select | row shows version or "unknown"; new session starts |

## Coverage summary

- Requirements covered: 9/9
- Scenarios by class: edge 7 · perf 0 · frontend 5 · error 4
- Scenarios by level: L1 11 · L3 3 · manual 2
- Scenarios by disposition: automated 14 · manual-only 2

## New infra needed

- none
