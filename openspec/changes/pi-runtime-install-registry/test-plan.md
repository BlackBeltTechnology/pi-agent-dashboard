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
| X4 | One path derives both entries (Windows) | EP | L2 | automated | real npm `pi.cmd` shim and package folder on Windows | add, select, Save | both entries derived; spawned session reports that version |
| X5 | Registry persists; one path derives both (Linux/macOS) | EP + state-transition | L2 | automated | real npm global, nvm, symlinked bin | add, select, restart server | both entries resolve after restart; no-pi folder rejected |
| X6 | Built-in default under Electron | state-transition | electron | automated | packaged app + user-added npm global pi | select added, Save; then select Built-in | added pi resolved; Built-in returns to bundled pi in Resources |

## Coverage summary

- Requirements covered: 9/9
- Scenarios by class: edge 7 · perf 0 · frontend 5 · error 6
- Scenarios by level: L1 11 · L2 2 · L3 3 · electron 1 · manual 1
- Scenarios by disposition: automated 17 · manual-only 1

## New infra needed

- A Windows VM (qa/packer, VMware) or Windows CI runner for X4; an Electron build for X6.
