# Spec Delta

## Purpose
Keep a closed macOS or Linux (systemd-logind) laptop awake so busy pi sessions can finish in a bag, and only then, with fail-safe stops for heat, battery, time, idleness, unreadable sensors and a crashed server, so the machine is never left sleepless or hot.

## ADDED Requirements

### Requirement: Platform and opt-in gating
The plugin SHALL be active only on macOS and on Linux hosts running systemd-logind, and only when the user has enabled it. On any other platform it SHALL start no timer and no process, register only a status route that reports it is unsupported, render nothing in the composer and raise no toast, and its own settings section SHALL show only a "not available on <OS>" notice (the host's page chrome stays). Its default enabled state SHALL be off.

#### Scenario: Unsupported host
- **WHEN** the dashboard server runs on Windows, or on Linux without systemd-logind, with the plugin installed and enabled
- **THEN** the plugin starts no timer or process, never invokes `pmset`, `ioreg` or `systemd-inhibit`, `GET /api/plugins/bag-mode/status` reports `unsupported: true`, no chip renders, and its settings section shows only "Bag mode is not available on Windows"

#### Scenario: Linux host with logind
- **WHEN** the dashboard server runs on Linux and systemd-logind is running
- **THEN** the plugin registers its routes and UI and uses the Linux adapter

#### Scenario: Second dashboard on the same account
- **WHEN** another dashboard of the same user already runs Bag mode with a live guard
- **THEN** this dashboard shows Bag mode as unavailable ("active in another dashboard") and touches none of its files

#### Scenario: Fresh install
- **WHEN** the plugin is installed and the user has changed nothing
- **THEN** Bag mode is disarmed and system sleep settings are untouched

#### Scenario: Disabled while keeping awake
- **WHEN** the user turns the plugin off in Settings while Bag mode keeps the machine awake
- **THEN** within 30 s Bag mode turns sleep back on (when it turned it off), resumes paused groups, and — once that revert succeeded — stops its timers and helper processes (a failed revert keeps retrying with its watchdog), although the server keeps the plugin loaded until restart; `POST …/arm` then answers 409 "disabled" until the server restarts, even if the plugin is turned back on

### Requirement: Least-privilege sleep control
On macOS the plugin SHALL change system sleep only by running, through `sudo -n`, the two `pmset disablesleep 1` / `0` commands in the exact form the chosen sudoers rule allows, and SHALL never run any other command through `sudo`. The plugin SHALL never prompt for, store or forward a password. When no usable rule exists, arming SHALL be refused and the UI SHALL show a "setup required" state with the exact install command.

#### Scenario: Helper not installed
- **WHEN** the user arms Bag mode and `sudo -n` is not permitted to run the two commands
- **THEN** arming is refused, sleep is untouched, and the chip shows "setup required" with the install command

#### Scenario: Helper installed
- **WHEN** the permission check passes
- **THEN** the user can arm Bag mode

#### Scenario: Cached sudo password
- **WHEN** the user typed their sudo password in a terminal a minute ago and only a password-required admin rule exists
- **THEN** the plugin still reports "setup required" and never turns sleep off, because every call ignores cached credentials

#### Scenario: Listing refused by sudo policy
- **WHEN** sudo is configured with `listpw=always`, so the rule listing needs a password
- **THEN** the plugin reports "setup required" with that reason and runs no `pmset` command to find out

#### Scenario: Broad sudo rule
- **WHEN** the user's sudoers allows `NOPASSWD: ALL` and no narrow rule exists
- **THEN** arming is allowed, the tools list warns that the rule allows more than Bag mode needs, and the plugin still runs only the two `pmset disablesleep` commands

### Requirement: Narrow helper rule
The plugin's own install helper SHALL install a sudoers rule for the user named with `--user` that permits exactly `/usr/bin/pmset -a disablesleep 1` and `/usr/bin/pmset -a disablesleep 0`, validated before it is put in place.

#### Scenario: Standard user account
- **WHEN** an administrator runs `sudo install-helper.sh --user alice` for the standard (non-admin) account `alice`
- **THEN** the rule names `alice`, not the administrator, and `alice` can arm Bag mode without a password

### Requirement: Linux sleep control without privilege
On Linux the plugin SHALL keep the machine awake only by holding a systemd-logind inhibitor lock in `block` mode on `handle-lid-switch` and `sleep`, taken as the dashboard user through a child process started with a fixed argument list. It SHALL NOT change any persistent system setting, write any system file or ask for a password. Releasing the lock SHALL be the only way it turns sleep back on.

#### Scenario: Lock taken while busy
- **WHEN** Bag mode is armed on Linux and a session starts streaming
- **THEN** `systemd-inhibit --list` shows one `block` lock on `handle-lid-switch:sleep` owned by the dashboard user

### Requirement: Linux lock refusal
When polkit refuses the Linux lock, arming SHALL be refused and the UI SHALL show "not permitted" with the refusal message.

#### Scenario: Lock refused by polkit
- **WHEN** the dashboard server does not run in an active local session and the user arms Bag mode
- **THEN** arming is refused, no lock exists, and the chip shows "not permitted" with the polkit message

### Requirement: Keep awake only while sessions are busy
While Bag mode is armed, the plugin SHALL turn system sleep off when at least one pi session is busy (agent turn running). It SHALL turn sleep back on once no session has been busy for the idle grace period (default 10 minutes). Once that happens, Bag mode is disarmed.

#### Scenario: Agent starts while armed
- **WHEN** Bag mode is armed and a local session whose pi process is running becomes `streaming`
- **THEN** system sleep is disabled within one check interval

#### Scenario: Work finished
- **WHEN** no session has been `streaming` for the idle grace period
- **THEN** system sleep is re-enabled, Bag mode becomes disarmed, and the stop reason is "work done"

#### Scenario: Long non-bash tool call
- **WHEN** the only streaming session runs a subagent tool call that produces no event for longer than the idle grace period
- **THEN** the session still counts as busy while that call is running

#### Scenario: Waiting for a human answer
- **WHEN** the only streaming session waits on an `ask_user` question with no running bash call and no event for the idle grace period
- **THEN** Bag mode ends with "work done" and sleep is turned back on

#### Scenario: Arm while already active
- **WHEN** Bag mode is keeping the Mac awake and `POST …/arm` arrives again (another tab, an agent)
- **THEN** nothing changes: no agent reload, no revert, and the current state is returned

#### Scenario: Armed but unused
- **WHEN** Bag mode is armed and no local session becomes busy for 60 minutes
- **THEN** Bag mode disarms with the reason "armed but unused" and raises no toast

#### Scenario: Remote session streaming
- **WHEN** Bag mode is armed and the only streaming session runs on another host, or its pi process on this machine is gone
- **THEN** system sleep stays enabled

#### Scenario: Bridge dropped but pi still working
- **WHEN** a local session's bridge socket drops while its pi process keeps running the agent turn
- **THEN** the session still counts as busy until the server ends it after the reconnect grace

#### Scenario: Armed with nothing running
- **WHEN** Bag mode is armed and no session is busy
- **THEN** system sleep stays enabled

### Requirement: Safety stops
While sleep is disabled, the plugin SHALL check its sensors every 30 s and, on the first breach, re-enable sleep, disarm and record the reason. The stops are: temperature limit, thermal state `serious`+, battery floor on battery, maximum duration, and unreadable sensor.

#### Scenario: Overheating in the bag
- **WHEN** sleep is disabled and the battery temperature reads 40.2 °C with a 40 °C limit
- **THEN** sleep is re-enabled at that check, Bag mode disarms, and the reason "temperature 40.2 °C ≥ 40 °C" is shown

#### Scenario: Thermal pressure
- **WHEN** macOS reports thermal state `serious`
- **THEN** sleep is re-enabled and the reason "thermal pressure" is recorded

#### Scenario: Low battery
- **WHEN** the Mac is on battery at 19 % with a 20 % floor
- **THEN** sleep is re-enabled and the reason "battery 19 % ≤ 20 %" is recorded

#### Scenario: Charging below the floor
- **WHEN** the battery is at 15 % but external power is connected
- **THEN** the battery floor stop does not trip

#### Scenario: Time limit
- **WHEN** sleep has been disabled for the maximum duration
- **THEN** sleep is re-enabled with the reason "time limit"

#### Scenario: Stop with the lid closed
- **WHEN** any stop turns sleep back on while the lid is closed and no external display is connected
- **THEN** the machine is put to sleep right away (macOS `pmset sleepnow`, Linux suspend through logind) instead of waiting for a lid event

#### Scenario: Clamshell desk use
- **WHEN** a stop turns sleep back on while the lid is closed and an external display is connected
- **THEN** the machine is not put to sleep

#### Scenario: Linux without trip points
- **WHEN** the Linux CPU thermal zones expose no usable trip points
- **THEN** the thermal-pressure stop is not evaluated, no "sensor unavailable" stop trips for it, and the CPU hard stop still applies

#### Scenario: Sensor missing at arm time
- **WHEN** the machine exposes no usable temperature sensor (no battery temperature and no approved substitute) and the user arms Bag mode
- **THEN** arming is refused, the chip names the missing sensor, and sleep is untouched

#### Scenario: Unreadable sensor
- **WHEN** an existing battery-temperature or thermal-state sensor cannot be read or parsed
- **THEN** sleep is re-enabled with the reason "sensor unavailable"

### Requirement: Bounded limits
The safety limits SHALL be configurable only within bounds: battery temperature 35–45 °C, battery floor 10–50 %, maximum duration 15 min–8 h, idle grace 1–60 min, CPU pause 80–92 °C, CPU resume 60–85 °C, CPU stop 85–98 °C, with CPU resume at least 5 °C below pause and pause at least 3 °C below stop. A substitute Linux temperature sensor SHALL have its own bounds, set by the Linux spike.

#### Scenario: Out-of-range setting
- **WHEN** a config write sets the temperature limit to 60 °C
- **THEN** the value is rejected or clamped to 45 °C and never applied above the bound

#### Scenario: Out-of-range value written to the config file by hand
- **WHEN** `config.json` is edited by hand to a battery temperature limit of 60 °C
- **THEN** the plugin applies 45 °C, because bounds are re-applied on every read

#### Scenario: Inverted heat thresholds
- **WHEN** a config write sets CPU resume 88 °C with CPU pause 90 °C
- **THEN** the settings field shows an error and the server clamps resume to 85 °C, so resume stays at least 5 °C below pause

### Requirement: No automatic re-arm after a safety stop
After a safety stop, Bag mode SHALL stay disarmed until the user arms it again. New busy sessions SHALL NOT disable sleep in the meantime.

#### Scenario: Busy session after a heat stop
- **WHEN** a temperature stop has tripped and a session starts streaming again
- **THEN** sleep stays enabled and the chip still shows the stop reason

### Requirement: Crash and restart safety
The plugin SHALL guarantee that system sleep is re-enabled whenever the dashboard server stops, crashes, hangs or restarts while sleep is disabled by the plugin, independently of the server process being alive. After a reboot it SHALL be re-enabled at boot when the install helper's boot daemon is present, and otherwise at the next login.

#### Scenario: Server crash while keeping awake
- **WHEN** the dashboard server process is killed with SIGKILL while sleep is disabled
- **THEN** system sleep is re-enabled within 30 seconds without the server running

#### Scenario: Server crash on Linux
- **WHEN** the dashboard server process is killed with SIGKILL on Linux while the lock is held
- **THEN** the lock is gone within 30 seconds and no plugin process is left running

#### Scenario: Graceful stop
- **WHEN** the dashboard server shuts down while sleep is disabled
- **THEN** system sleep is re-enabled and the watchdog exits

#### Scenario: Reboot while keeping awake
- **WHEN** the Mac reboots while sleep is disabled by the plugin and the user logs in
- **THEN** system sleep is re-enabled without the dashboard running, at the latest at that login

#### Scenario: Restart after an unclean exit
- **WHEN** the server starts and finds the marker from a previous run
- **THEN** sleep is re-enabled, the marker is cleared and Bag mode is disarmed

### Requirement: Lock on lid close
While Bag mode keeps the machine awake (including when sleep was turned off outside Bag mode) and the lid closes or is already closed, the plugin SHALL lock the screen within 5 s: on macOS by putting the display to sleep immediately, on Linux by locking the dashboard user's session through logind. On macOS the UI SHALL warn when macOS does not require a password immediately after display sleep, because the screen would then stay unlocked.

#### Scenario: Lid closed while working
- **WHEN** the lid state changes from open to closed while Bag mode keeps the Mac awake
- **THEN** the display is put to sleep within 5 s

#### Scenario: Lid already closed
- **WHEN** keeping awake starts while the lid is already closed
- **THEN** the screen is locked at once

#### Scenario: Lid closed on Linux
- **WHEN** logind reports the lid closed while the lock is held
- **THEN** the session is locked within one check interval

#### Scenario: Weak lock setting
- **WHEN** the macOS screen-lock delay is not "immediate"
- **THEN** the chip shows a warning that the screen will not lock on lid close

### Requirement: Status visibility
The plugin SHALL show its current state in the dashboard UI, using one state list for the chip, popover, toast and status route. When it is active, the UI SHALL also show the latest battery temperature, battery percent and remaining time. State changes SHALL reach connected browsers without a page reload.

#### Scenario: Live update
- **WHEN** a safety stop trips while a browser is open
- **THEN** the chip changes to "stopped" with the reason without reloading the page

### Requirement: State list
The states SHALL be: setup required (macOS), not permitted (Linux), unavailable (a needed tool or sensor missing, or an unsupported host), disarmed, armed, keeping awake (marked when sleep was turned off outside Bag mode), cooling (heat pause), too hot with sleep off outside Bag mode, revert failed, disabled until restart, and stopped with reason.

#### Scenario: Revert failed
- **WHEN** turning sleep back on fails (for example the sudoers rule was removed meanwhile)
- **THEN** the state is "revert failed", the popover shows the manual command, the marker is kept, the revert is retried every 30 s, and the watchdog and login agent stay in place

### Requirement: Required tools are probed and shown
The plugin SHALL keep one per-OS inventory of every tool, file and permission it needs, SHALL probe only the running OS's inventory without changing any state, and SHALL show each item with found or missing, its resolved path and its purpose in its settings page. A missing item needed to run SHALL refuse arming and be named in the chip popover.

#### Scenario: All tools present
- **WHEN** every inventory item of the running OS is found
- **THEN** the settings page lists them as found with their paths and arming is allowed

#### Scenario: Run tool missing
- **WHEN** `systemd-inhibit` is not on PATH on a Linux host with logind
- **THEN** arming is refused, the popover names `systemd-inhibit` and what it is for, and the settings list shows it as missing

#### Scenario: Tool present but unusable
- **WHEN** `macmon` is on PATH but its sample cannot be parsed
- **THEN** the `macmon` item is reported missing with a note, the heat pause stage is off, and arming is still allowed

#### Scenario: Optional tool missing
- **WHEN** `sysadminctl` is missing on macOS
- **THEN** arming is allowed, the weak-lock check is skipped, and the settings list shows the item as missing with what is lost

#### Scenario: Only the running OS is listed
- **WHEN** the server runs on macOS
- **THEN** no Linux item appears in the status or the settings list

#### Scenario: Check again
- **WHEN** the user installs a missing tool and activates "Check again"
- **THEN** the inventory is probed again and the list and arming state update without a restart

### Requirement: Reuse an existing sleep rule
On macOS the plugin SHALL use an existing passwordless sudoers rule that allows both `pmset disablesleep 0` and `1` in one form (with or without `-a`) before asking the user to install its own. It SHALL prefer Vorssaint's rule only when the Vorssaint app is installed, SHALL run only the argv the chosen rule allows, and SHALL show which rule it uses.

#### Scenario: Vorssaint installed with its rule
- **WHEN** `/Applications/Vorssaint.app` exists and `sudo -n -l` allows `/usr/bin/pmset disablesleep 0` and `1`
- **THEN** arming needs no install step, the plugin runs `sudo -n -k /usr/bin/pmset disablesleep 1|0`, and the tools list shows "Sleep permission: Vorssaint's rule"

#### Scenario: Vorssaint not installed
- **WHEN** Vorssaint is not installed and no rule matches
- **THEN** nothing Vorssaint-specific is shown and the chip shows "setup required" with the bag-mode install command

### Requirement: Leave a user-set no-sleep alone
When system sleep is already disabled outside Bag mode at the moment Bag mode would disable it, the plugin SHALL NOT change the setting and SHALL NOT turn it back on in any revert path, including after a crash or a reboot.

#### Scenario: No-sleep already on
- **WHEN** `pmset -g` shows `SleepDisabled 1` before Bag mode keeps the Mac awake
- **THEN** no disable command runs, no marker is written, the chip shows "already on, set outside Bag mode", and a later stop leaves `SleepDisabled 1`

#### Scenario: Reboot after Bag mode changed it
- **WHEN** the Mac reboots while the marker exists
- **THEN** the login agent turns sleep back on and removes the marker

#### Scenario: Uninstall keeps a user-set no-sleep
- **WHEN** the user runs `bag-mode uninstall` and no marker exists
- **THEN** it removes Bag mode's user files (login agent, script copies) and does not turn sleep back on

#### Scenario: Login item blocked
- **WHEN** the user has switched off Bag mode's background item in System Settings ▸ General ▸ Login Items and arms Bag mode
- **THEN** the login agent's self-test fails and arming is refused with that fix

#### Scenario: Reboot inside the bag with the helper installed
- **WHEN** the Mac reboots while the marker exists and the boot-revert daemon from the install helper is present
- **THEN** sleep is turned back on at boot, before anyone logs in, and the daemon changes nothing in the user's files

#### Scenario: Symlinked marker path
- **WHEN** a component of the marker path is a symlink or not owned by the user
- **THEN** the boot daemon does nothing

#### Scenario: Reboot without the boot daemon
- **WHEN** Bag mode uses Vorssaint's rule and the install helper was never run
- **THEN** the tools list warns that a reboot would keep sleep off until someone logs in, and arming is still allowed

#### Scenario: Reboot without the marker
- **WHEN** the Mac reboots and no marker exists
- **THEN** the login agent changes nothing

### Requirement: Heat pause before stop
While keeping awake with a CPU/GPU temperature source, the plugin SHALL pause the tool process groups of busy local pi sessions at the pause threshold, resume them at the resume threshold, and stop Bag mode at the hard threshold. It SHALL never pause a pi process itself, SHALL resume every paused group before it disarms, and SHALL leave no group stopped after a shutdown, a server crash or hang, or a restart.

#### Scenario: Build pauses when hot
- **WHEN** keeping awake, a session's bash tool runs `npm test` (its own process group, led by `npm` after the shell execs it), and the CPU reads 90.4 °C with a 90 °C pause threshold
- **THEN** that group receives SIGSTOP within 5 s, pi keeps streaming, and the chip shows "Cooling" with 1 paused

#### Scenario: Resume when cooled
- **WHEN** groups are paused and CPU ≤ 75 °C and GPU ≤ 70 °C
- **THEN** every paused group receives SIGCONT and the chip returns to "Awake"

#### Scenario: Hard stop
- **WHEN** Bag mode turned sleep off and the CPU reads 95.3 °C with a 95 °C stop threshold
- **THEN** paused groups receive SIGCONT, sleep is turned back on, the machine is put to sleep when the lid is closed, Bag mode disarms with "CPU 95.3 °C ≥ 95 °C", and the toast is raised

#### Scenario: Hard stop while sleep is off outside Bag mode
- **WHEN** sleep was turned off outside Bag mode and the CPU reads 95.3 °C
- **THEN** paused groups stay paused, the state is "too hot, sleep is off outside Bag mode", the toast says so, and the groups resume only when the CPU is back at or below the resume threshold

#### Scenario: Other stop while paused outside Bag mode
- **WHEN** sleep was turned off outside Bag mode, groups are paused for heat, and the battery floor trips
- **THEN** the groups stay paused until the CPU and GPU are at or below their resume thresholds, are then resumed, and Bag mode disarms

#### Scenario: Dashboard server is never paused
- **WHEN** the dashboard server was autostarted by a pi session as a detached child and that session's tools are paused
- **THEN** the server's process group is not paused, and neither is pi's own group or a helper pi started outside a bash tool call

#### Scenario: Nested pi is never paused
- **WHEN** a bash tool call starts another `pi` process and the CPU reaches the pause threshold
- **THEN** the group containing that pi process is not paused

#### Scenario: Process identity changed
- **WHEN** a session's recorded pi pid now belongs to a process with a different start time
- **THEN** none of that process's descendants are paused

#### Scenario: Crash while paused
- **WHEN** the server is killed with SIGKILL while groups are paused
- **THEN** the watchdog (macOS) or lock holder (Linux) sends SIGCONT to every recorded group within 30 s

#### Scenario: Guard process gone
- **WHEN** the watchdog or lock holder exits while Bag mode keeps the machine awake
- **THEN** the server starts a new one; if it is lost again within 10 minutes, Bag mode stops with the reason "watchdog" and does not keep the machine awake without a guard

#### Scenario: Server hangs while paused
- **WHEN** the server process stays alive but stops updating its heartbeat for 20 s
- **THEN** the watchdog or lock holder resumes every recorded group and turns sleep back on as for a crash

#### Scenario: No temperature source
- **WHEN** `macmon` is missing on macOS
- **THEN** the heat pause stage is off, the tools list says so, and the battery-temperature and thermal-state stops still apply

### Requirement: Hold hot work when sleep is off outside Bag mode
While sleep was turned off outside Bag mode and Bag mode is still running, groups paused for heat SHALL stay paused until the CPU and GPU are at or below their resume thresholds, even when a stop trips or the temperature source fails, and Bag mode SHALL disarm only after resuming them. A shutdown, a runtime disable or a lost guard SHALL resume them at once, because Bag mode can no longer watch the heat.

#### Scenario: GPU still hot
- **WHEN** sleep is off outside Bag mode, groups are held after a GPU hard stop, and the CPU reads 70 °C while the GPU reads 80 °C
- **THEN** the groups stay paused until the GPU is at or below its resume threshold too

#### Scenario: Sensor lost while holding
- **WHEN** groups are held in this mode and the temperature source stops answering
- **THEN** the groups stay paused, the state says "sensor lost", and only "Resume now" or a cool reading resumes them

#### Scenario: Resume now while held
- **WHEN** groups are held in "too hot, sleep is off outside Bag mode" and the user activates "Resume now"
- **THEN** the groups are resumed and Bag mode disarms, because a stop already tripped

#### Scenario: Hard stop outside Bag mode keeps work paused
- **WHEN** sleep was turned off outside Bag mode, groups are paused, and the CPU reaches the stop threshold
- **THEN** the groups stay paused, the state is "too hot, sleep is off outside Bag mode", and they resume only once the CPU and GPU are at or below their resume thresholds

### Requirement: Agent guidance skill
The plugin package SHALL ship a pi skill and a `bag-mode` command (Node, no Python) so an agent asked to work with the laptop in a bag can check and arm Bag mode, wait for a cool start, and plan heavy work as single-threaded steps.

#### Scenario: Agent told the laptop is in a bag
- **WHEN** the user tells a pi session "the laptop is in my bag" and Bag mode is off
- **THEN** the skill runs `bag-mode status`, arms Bag mode with `bag-mode arm`, and plans builds and tests one module at a time with single-worker flags

#### Scenario: Peak per step
- **WHEN** the agent runs `bag-mode peak --reset`, runs a build, then runs `bag-mode peak`
- **THEN** the second command prints the highest CPU and GPU readings seen since the reset

#### Scenario: Wait while Bag mode is off
- **WHEN** Bag mode is off and the agent runs `bag-mode wait`
- **THEN** the command uses fresh temperature samples and exits 0 once the machine is cool enough

#### Scenario: Cool start
- **WHEN** the agent runs `bag-mode wait --cpu 70 --gpu 65 --max-wait 900` and the CPU stays above 70 °C for 15 minutes
- **THEN** the command exits 2 and the skill asks the user before continuing

### Requirement: Safety stop toast
A safety stop SHALL raise one persistent dashboard toast that names the reason and offers an "Arm again" action. A "work done" stop or a user disarm SHALL NOT raise it.

#### Scenario: Stop toast seen after wake
- **WHEN** a temperature stop tripped while the lid was closed and the user opens a dashboard tab afterwards
- **THEN** one toast reads "Bag mode stopped: temperature 40.2 °C ≥ 40 °C" and stays until it is closed or acted on

#### Scenario: Toast shown once per browser
- **WHEN** the stop toast was raised in one tab and the user then opens another tab of the same browser or reloads
- **THEN** the toast is not raised again for that stop

#### Scenario: Arm again from the toast
- **WHEN** the user activates the toast's "Arm again" action
- **THEN** Bag mode is armed exactly as from the chip, and the toast closes

#### Scenario: No toast for finished work
- **WHEN** Bag mode disarms with the reason "work done"
- **THEN** no toast is raised and the chip shows the reason
