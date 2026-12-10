# Test Plan — add-bag-mode-plugin

Stage: design   Generated: 2026-12-10

Levels from `.pi/openspec-pipeline.json` `tests.levels`: L1 = vitest under `packages/bag-mode-plugin/src/**/__tests__/` (component tests `.test.tsx`, as other plugins do); L2 = `qa/tests/*.sh` process smoke; L3 = Playwright `tests/e2e/*.spec.ts` against the Linux docker harness (no logind there, so only the unsupported-host UI is reachable in L3). Real-Mac and real-Linux-laptop behaviour (lid, sleep, reboot, Login Items, polkit) has no automatable harness here → `manual-only`, run as the L2 checks of tasks 8.1 / 9.7 and the spike 0.1.

No clarification markers: every Triple below is filled from the spec and design. Linux sensor rules that the spike decides (substitute zone, trip-point rule, zone type list) are covered by manual-only spike rows S-rows and folded once task 0.2 fixes them.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Bounded limits | BVA | L1 | automated | battery temperature limit 34, 35, 40, 45, 46 °C | config read through the clamp | applied 35, 35, 40, 45, 45 |
| E2 | Bounded limits | BVA | L1 | automated | battery floor 9, 10, 50, 51 %; max duration 14, 15, 480, 481 min; idle grace 0, 1, 60, 61 min | config read | applied 10, 10, 50, 50; 15, 15, 480, 480; 1, 1, 60, 60 |
| E3 | Bounded limits / Inverted heat thresholds | decision table | L1 | automated | (pause 90, resume 88), (pause 92, stop 85), (stop 99) | config read | resume 85; pause 82 and resume ≤ 77 with stop 85 kept; stop 98 — stop never raised |
| E4 | Out-of-range value written by hand | EP | L1 | automated | raw `config.json` plugin object `{ tempLimitC: 60 }` (no Ajv) | `getPluginConfig()` read on a tick | `decide()` receives 45 |
| E5 | Safety stops / Overheating | BVA | L1 | automated | limit 40 °C; battery readings 39.9, 40.0, 40.2 °C while awake | 30 s tick | no stop; stop "temperature 40.0 °C ≥ 40 °C"; stop "temperature 40.2 °C ≥ 40 °C" |
| E6 | Safety stops / Low battery, Charging | decision table | L1 | automated | floor 20 %; (19 %, on battery), (20 %, on battery), (21 %, on battery), (15 %, charging) | tick | stop "battery 19 % ≤ 20 %"; stop at 20 %; none; none |
| E7 | Safety stops / Thermal pressure | EP | L1 | automated | thermal `nominal`, `fair`, `serious`, `critical`, `not-applicable`, `null` | tick | none, none, stop "thermal pressure", stop, none, stop "sensor unavailable" |
| E8 | Safety stops / Time limit | BVA | L1 | automated | max 120 min; awake for 119:59 and 120:00 | tick | none; stop "time limit" |
| E9 | Keep awake only while busy / Work done | BVA | L1 | automated | idle grace 10 min; last busy 9:59 and 10:00 ago | tick | still awake; stop "work done", no toast |
| E10 | Heat pause before stop / Build pauses | BVA | L1 | automated | pause 90 °C; CPU 89.9, 90.0, 90.4; GPU 84.9, 85.0 | 5 s sample | no pause; pause; pause; no pause; pause |
| E11 | Heat pause / Resume when cooled; Linux GPU null | decision table | L1 | automated | paused; (CPU 75, GPU 70), (CPU 75, GPU 71), (CPU 76, GPU 60), (CPU 74, GPU null) | sample | resume; hold; hold; resume |
| E12 | Heat pause / Hard stop | BVA | L1 | automated | stop 95 °C, GPU stop 92; CPU 94.9 / 95.0 / 95.3; GPU 92 | sample, marker present | none; stop "CPU 95.0 °C ≥ 95 °C"; stop; stop "GPU 92.0 °C ≥ 92 °C" with SIGCONT + revert |
| E13 | Hold hot work (outside) / GPU still hot | decision table | L1 | automated | outside mode, held after a GPU hard stop; CPU 70, GPU 80 | sample | groups stay paused, state `too-hot-outside` |
| E14 | Hold hot work / Other stop while paused outside | state-transition | L1 | automated | outside mode, 2 groups paused, battery floor trips | tick, then samples CPU 74 / GPU 69 | no SIGCONT until the cool sample; then SIGCONT both, disarm, toast notes sleep left as user set it |
| E15 | Process selection / Build pauses (npm leader) | decision table | L1 | automated | recorded `ps -axo pid=,ppid=,pgid=` tree: pi 100 (pgid 100), MCP 101 (pgid 100), `npm` 200 (pgid 200, started during bash call A), `node` helper 300 (pgid 300, started before any bash call), dashboard server 400 (pgid 400, child of pi), nested `pi` 500 (pgid 500, a known session pid) | heat pause selection | only pgid 200 selected |
| E16 | Process selection / Process identity changed | EP | L1 | automated | session pid 100, `pidRecordedAt` T; process start T+3 s; T−3 h; namespace hostId mismatch; `originDeviceId` set; pidNamespace `null` | selection | skipped; selected; skipped; skipped; skipped |
| E17 | Process selection / parallel + hooked calls | state-transition | L1 | automated | bash call starts at T (event), group leader starts at T+40 s (hooked), a second call ends at T+50 | selection at T+60 while call A runs | group selected (no upper bound); call A's end clears its window |
| E18 | Silent waits / Long non-bash tool | decision table | L1 | automated | streaming session; (running `subagent` call, no event 15 min), (running `ask_user`, no event 15 min), (no call, event 2 min ago) | tick with idle grace 10 | busy; not busy → "work done"; busy |
| E19 | Busy = local and alive / Remote session | decision table | L1 | automated | streaming sessions: remote host; local with pi gone; local alive with bridge dropped | tick while armed | not busy; not busy; busy |
| E20 | Reuse existing rule (D10) | decision table | L1 | automated | recorded `sudo -n -k -l` outputs: Vorssaint plain narrow + app present; same without app; ours `-a` narrow; `NOPASSWD: ALL`; `pmset disablesleep *`; only `disablesleep 1`; password-required admin rule; listing refused (`listpw=always`) | `checkPermission` | `vorssaint`/plain; `other`/plain; `bag-mode`/`-a`; `broad`/`-a` warned; `broad`; not usable → setup; setup; setup "listing needs a password", no `pmset` spawned |
| E21 | Least privilege / Cached sudo password | EP | L1 | automated | fake `sudo` on PATH recording argv | every disable, enable, listing call | every call starts with `sudo -n -k`; argv is one of the four allowed forms only |
| E22 | Leave user-set no-sleep alone / No-sleep already on | state-transition | L1 | automated | `pmset -g` with `SleepDisabled 1`; and output without a `SleepDisabled` line | arm + busy | no disable call and no marker; line absent = 0 → marker then disable |
| E23 | Narrow helper rule / Standard user | EP | L2 | automated | `install-helper.sh --user alice --marker /Users/alice/.pi/dashboard/plugin-data/bag-mode/marker` run against a temp root (`DESTDIR`), and `--user root`, `--user %admin`, `--user ALL`, marker with `<` / newline / outside the home | script run | sudoers line names `alice` with exactly the two `-a` argv, `visudo -cf` passes, plist has the escaped marker; the bad inputs exit non-zero before writing anything |
| E24 | Required tools / only running OS | EP | L1 | automated | fake fs/which for darwin; for linux | `probeTools` | darwin list has no Linux row and vice versa |
| E25 | Required tools / Tool present but unusable | EP | L1 | automated | `macmon` on PATH, sample output garbled | probe | row missing with note, arming allowed, heat stage off |
| E26 | Required tools / Run tool missing | EP | L1 | automated | Linux, `systemd-inhibit` absent; `pkcheck` absent | probe + arm | state `unavailable` naming the tool; arm refused |
| E27 | Required tools / probes never change state | invariant | L1 | automated | fake exec recording every argv | probe + Check again | no `pmset … disablesleep`, no `systemd-inhibit`, no `launchctl bootstrap` among recorded calls |
| E28 | State list | EP | L1 | automated | each D14 state | status route + chip render | every state has a distinct word, icon and pill tone; no state uses colour only |
| E29 | Platform gating / Unsupported host | decision table | L1 | automated | fake platform: win32; linux without `/run/systemd/seats`; linux WSL (`osrelease` contains `microsoft`); darwin; linux+logind | server entry | first three: only `GET status` registered, `unsupported: true`, no timer, no spawn; last two: full routes |
| E30 | Agent guidance / Peak per step | EP | L1 | automated | status samples CPU 60, 88, 70 after `peak/reset` | `bag-mode peak` | prints `cpu=88.0` and the GPU peak |
| E31 | Arm while already active | state-transition | L1 | automated | state `awake` with marker | `POST arm` | no LaunchAgent bootstrap, no revert, state unchanged |
| E32 | Arm again from toast in too-hot-outside | state-transition | L1 | automated | state `too-hot-outside`, groups held | `POST arm` | pending disarm cancelled, groups still held until cool, state `cooling` |
| E33 | Second dashboard on the same account | EP | L1 | automated | `guard.pid` of another live process, fresh heartbeat | server start | state `unavailable` "active in another dashboard"; marker/heartbeat files untouched |
| E34 | No automatic re-arm after a safety stop | state-transition | L1 | automated | state `stopped` (temperature) | a session starts streaming; 3 ticks | no disable call, state stays `stopped` with the reason |
| E35 | Lock on lid close / Lid already closed | state-transition | L1 | automated | keeping awake; lid readings open→closed; and closed at the moment keeping awake starts | 5 s sample | `lockScreen` action once per transition; once at start; none while it stays closed |
| E36 | Linux sleep control without privilege | EP | L1 | automated | Linux adapter with fake spawn | disable, then enable | spawn argv exactly `systemd-inhibit --what=handle-lid-switch:sleep --mode=block --who=pi-dashboard --why=… /bin/sh <dataDir>/bin/linux-hold.sh <dataDir>`, `detached: true`, no shell; enable = `killProcessGroup` on that group; no file outside `<dataDir>` written |
### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Status visibility / Live update | state-convergence | L1 | automated | chip mounted with state `awake` | `bag_mode_status` push with a temperature stop | chip `data-state="stopped"`, word "Stopped", no reload |
| F2 | Chip popover (D6) | state-transition | L1 | automated | chip in `off` | click chip, click Arm, press Escape | popover `role=dialog` opens; `POST arm` sent; popover closes and focus returns to the chip |
| F3 | Setup required | EP | L1 | automated | status `setup` with install command containing spaces | open popover | Arm disabled; command shown shell-quoted with `--user` and `--marker`; copy button present |
| F4 | Safety stop toast / seen after wake | state-convergence | L1 | automated | status fetched on mount has `lastStop` safety, id `s1`; empty `localStorage` | toaster mounts | exactly one warning toast "Bag mode stopped: temperature 40.2 °C ≥ 40 °C", `noAutoDismiss`; `bag-mode:toasted` = `s1` |
| F5 | Toast shown once per browser | state-convergence | L1 | automated | `localStorage` already holds `s1` | second mount + broadcast of the same stop | no toast |
| F6 | No toast for finished work | EP | L1 | automated | stops `work-done`, `user`, `armed but unused`, `sleep turned on outside` | broadcast | no toast |
| F7 | Arm again from the toast | state-transition | L1 | automated | toast raised | activate "Arm again" | `POST arm` sent once; toast closed |
| F8 | Heat pause UI | state-transition | L1 | automated | status `cooling`, 2 paused | open popover, click "Resume now" | facts show CPU/GPU and "2 … process groups"; `POST resume` sent |
| F9 | Settings / out-of-range | BVA | L1 | automated | settings page, battery temperature field | type 60 | field error "Use a value from 35 to 45.", Save does not commit |
| F10 | Settings / heat threshold ordering | decision table | L1 | automated | CPU pause 90 | set resume 88 | field error on resume; Save blocked |
| F11 | Settings / Required tools + Check again | state-transition | L1 | automated | tools with `sysadminctl` missing | click "Check again" | `POST tools/check` sent; list re-renders from the response |
| F12 | Unsupported host UI | EP | L3 | automated | docker harness (Linux, no logind), plugin enabled | open `/settings/plugins/bag-mode` and a session view | section shows "Bag mode is not available on Linux"; no Bag mode chip in the Context lane |
| F13 | Weak screen lock warning | EP | L1 | automated | status `awake`, `weakLock: true` | open popover | warning notice present; chip shows the "!" mark with its accessible label |
| F14 | Phone layout / chip order | EP | L1 | automated | registry with quota (600) and bag-mode (500) claims | render Context lane | Bag mode group renders before Quota |
| F15 | Visual design, dark + light, phone | visual/subjective | — | manual-only | mock `2026-12-10-bag-mode` vs implementation | human compares | [judgment: matches the accepted mock] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Crash safety / Server crash while keeping awake (macOS watchdog) | fault-injection (abort) | L1 | automated | `watchdog.sh` run against a temp dataDir with a fake `sudo`/`pmset`/`ioreg` on PATH; heartbeat stops being touched | wait 25 s | fake `pmset -a disablesleep 0` called once via `sudo -n -k`; marker deleted; paused groups (a real stopped `sleep` group) continue; script exits |
| X2 | Server hangs while paused | fault-injection (delay) | L1 | automated | same, heartbeat frozen while the "server" pid stays alive | wait 25 s | same outcome as X1 (heartbeat, not pid, decides) |
| X3 | Revert failed | fault-injection (abort) | L1 | automated | fake `sudo` exits 1 | watchdog revert | marker kept; watchdog keeps running and retries after 30 s; server state `revert-failed` with the manual command |
| X4 | Cap with fresh heartbeat | state-transition | L1 | automated | cap file in the past, heartbeat fresh, marker + paused present | watchdog loop | revert runs, `paused` untouched; with no marker (outside mode) nothing happens |
| X5 | Invalid paused lines | fault-injection (bad input) | L1 | automated | `paused` with `0`, `1`, `-1`, `abc`, `123`, wrong boot id | watchdog SIGCONT pass | only 123 signalled; wrong boot id → nothing signalled |
| X6 | Restart after an unclean exit | state-transition | L1 | automated | leftover marker (current boot), leftover paused (other boot), live old guard in `guard.pid` | server start | old guard stopped (identity checked), revert run, marker deleted, stale paused discarded, state `off` |
| X7 | Previous-boot marker with boot daemon | state-transition | L1 | automated | marker boot id ≠ current; boot daemon plist present; `SleepDisabled 1` (user set) | server start / login agent run | marker deleted, no revert call |
| X8 | Graceful stop | fault-injection | L1 | automated | marker + 1 paused group | `onShutdown` callback | synchronous: revert via `execFileSync`, SIGCONT, watchdog stopped, `mac-after.sh` spawned detached; no `pmset sleepnow` inside the callback |
| X9 | Guard process gone | fault-injection (abort) | L1 | automated | guard pid dies once; dies twice within 10 min; dies after a stall (marker gone, cap not passed); after the cap passed | 5 s sample | respawn; stop "watchdog" with SIGCONT (also outside mode); stop "watchdog (stall)"; stop "time cap" |
| X10 | Disabled while keeping awake | state-transition | L1 | automated | fake `getPluginConfig` flips `enabled` to `false`, then back to `true`; second variant: revert fails | ticks + `POST arm` | revert + SIGCONT, timers cleared, guard stopped, `arm` → 409 even after re-enable; variant: retry and guard kept |
| X11 | Malformed config | fault-injection | L1 | automated | `getPluginConfig()` returns `{}` | tick | no latch, logged, Bag mode keeps running |
| X12 | Unreadable sensor | fault-injection | L1 | automated | `ioreg` output empty / garbled while awake | tick | stop "sensor unavailable" |
| X13 | Temperature-source failure rules (D12) | decision table | L1 | automated | macmon fails: (awake, nothing paused), (paused, normal mode), (held, outside mode); Linux CPU zone fails (awake) | sample | heat stage off, no stop; stop "sensor unavailable" then SIGCONT; hold, state "sensor lost"; stop "sensor unavailable" |
| X14 | Login item blocked / no GUI domain | fault-injection | L1 | automated | fake `launchctl print-disabled` lists the label as disabled; `launchctl print gui/<uid>` domain missing | `POST arm` | arm refused with the Login Items fix; arm refused "needs a logged-in desktop session" |
| X15 | Login agent loaded once | state-transition | L1 | automated | fake `launchctl print` exit 0 (already loaded) | `POST arm` | no `bootstrap` call; script copy refreshed in place |
| X16 | Disable verified by pmset -g | fault-injection | L1 | automated | fake `sudo` exits 0 but `pmset -g` still shows sleep enabled | disable | treated as failure: marker removed, guard stopped, state `setup` "rule did not take effect" |
| X17 | Lock refused by polkit | fault-injection | L1 | automated | fake `pkcheck` exit 1 with "Not authorized" | `POST arm` on Linux | arm refused, state `not-permitted` with the message, no `systemd-inhibit` spawned |
| X18 | Linux holder lifecycle | fault-injection (abort) | L1 | automated | `linux-hold.sh` with fake `systemd-inhibit` parent, stale heartbeat | wait 25 s | SIGCONT paused, `setsid -f linux-after.sh <PPID>` started, holder exits |
| X19 | CLI exit codes | fault-injection | L1 | automated | fake HTTP server: unreachable; 401; status without temperature source; temps above `--cpu` for `--max-wait 2` | `bag-mode status` / `wait` | exit 3; exit 3; exit 4; exit 2 |
| X20 | CLI local proof | EP | L1 | automated | fake HTTP server checking `X-Pi-Local-Proof` | `bag-mode arm` | header present and valid for `POST /api/plugins/bag-mode/arm` |
| X21 | Route tiers | EP | L1 | automated | manifest | manifest validation + `mcp-manifest-completeness` | every route declared with a tier; all in `mcpDenylist` |
| X22 | Uninstall keeps a user-set no-sleep | state-transition | L1 | automated | no marker; LaunchAgent present | `POST uninstall` | agent booted out and deleted, script copies removed, no `pmset` call |

### Manual-only (real hardware, post-merge L2 checks and spike)

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | Keep awake / Lid closed while working (macOS) | hardware | — | manual-only | real Mac on battery, helper installed, long agent turn | arm, close lid 5 min | turn keeps running; display locked; `pmset -g` shows `SleepDisabled 1` |
| M2 | Server crash (macOS) | hardware | — | manual-only | as M1 | `kill -9` the server | `SleepDisabled` gone from `pmset -g` within 30 s; closed lid sleeps |
| M3 | Stop with the lid closed / Clamshell desk use | hardware | — | manual-only | lid closed, (no external display), (external display + power) | trigger a temperature stop by lowering the limit | first: Mac sleeps right away; second: stays awake |
| M4 | Reboot inside the bag | hardware | — | manual-only | marker present, boot daemon installed | reboot, wait at login window 2 min | `pmset -g` (over SSH) shows sleep enabled before login |
| M5 | Login item blocked (macOS 13+) | hardware | — | manual-only | switch the item off in Login Items | Arm | refused with the fix; confirms `launchctl print-disabled` reflects the switch |
| M6 | Vorssaint rule form | hardware | — | manual-only | Mac with Vorssaint closed-lid mode set up | `sudo -n -k -l` | recorded output; plugin classifies it as `vorssaint` |
| M7 | Heat pause in a bag | hardware | — | manual-only | `macmon` installed, `npm test` loop in a session | close lid in a bag until CPU ≥ 90 °C | build paused, pi keeps streaming, resumes when cool |
| M8 | Linux S1–S6 (GNOME, KDE) | spike | — | manual-only | task 0.1 setup | lid close, polkit contexts, sensors, lock | answers recorded in `spike-linux.md` |
| M9 | Linux crash / suspend after stop | hardware | — | manual-only | GNOME laptop, armed and busy | `kill -9` server; separately a temperature stop with lid closed | lock gone within 30 s; laptop suspends after the stop |

---

## Coverage summary

- Requirements covered: 20/20 (every `### Requirement` of `specs/bag-mode/spec.md` has at least one row)
- Scenarios by class: edge 36 · perf 0 · frontend 15 · error 22 · manual (hardware/spike) 9
- Scenarios by level: L1 70 · L2 1 · L3 1 · — 10
- Scenarios by disposition: automated 72 · manual-only 10

## New infra needed

- none (shell scripts are exercised from vitest with fake binaries on `PATH` and a temp data dir; real-hardware checks stay manual-only)
