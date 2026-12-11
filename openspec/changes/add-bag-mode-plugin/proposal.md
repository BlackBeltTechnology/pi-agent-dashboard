# Proposal

## Why

Closing a MacBook on battery puts it to sleep even under `caffeinate`, so any pi session running an agent turn stops when the laptop goes into a bag. The only way to stay awake with the lid closed is `pmset -a disablesleep 1`. Without guards, that cooks the machine in a closed bag, drains it to 0 % and leaves the screen unlocked. Tools like Awake, LidAwake and Vorssaint solve this outside the dashboard but do not know which pi sessions are busy. Gábor Flórián's agent skill `backpack-sauna-guard` (Python, mailed 2026-12-10) showed the agent side: reuse Vorssaint's narrow `pmset` rule, undo only what it changed, watch CPU/GPU temperatures with `macmon`, pause heavy commands when hot, and plan builds single-threaded. This change brings those ideas into the plugin, in TypeScript. The dashboard does, so it can keep the Mac awake only while real agent work is running, and stop at the first sign of heat. Linux laptops have the same problem (systemd-logind suspends on lid close by default), and there the fix is cheaper: a logind inhibitor lock needs no root and is released by the kernel when its holder dies.

## What Changes

- New dashboard plugin package `packages/bag-mode-plugin` (id `bag-mode`). It supports macOS and Linux with systemd-logind, through one platform adapter per OS behind the same decision core. On any other host (Windows, Linux without logind) it starts nothing, the chip and toast render nothing, and its settings page only says it is not available on that OS (until `add-platform-scoped-plugin-requirements` lets the host hide it). Windows is a non-goal (see design). It is off by default (`defaultEnabled: false`); turning it off disarms it within 30 s even though the server keeps it loaded until restart (it stays disabled until then, even if turned back on).
- **Arm / disarm**: the user arms Bag mode from a composer status chip. While it is armed and at least one pi session is `streaming`, the plugin turns off system sleep (macOS: `pmset -a disablesleep 1`; Linux: a `block` inhibitor lock on `handle-lid-switch:sleep`). When no session has been busy for the idle grace period, it turns sleep back on.
- **Sleep rule reuse**: if Vorssaint is installed and its passwordless `pmset disablesleep` rule is present, Bag mode uses that rule (or any other matching rule) and needs no install step; otherwise it offers its own helper.
- **Leave a user-set no-sleep alone**: if sleep is already off when Bag mode would turn it off, Bag mode changes nothing and never turns it back on (marker-gated revert, including after reboot).
- **Heat pause**: with `macmon` (optional, Homebrew) on macOS or the hottest thermal zone on Linux, the CPU/GPU temperature is read every 5 s while keeping awake. At CPU ≥ 90 °C / GPU ≥ 85 °C the sessions' tool process groups (builds, tests) are paused with SIGSTOP; they resume at ≤ 75 / ≤ 70 °C; at ≥ 95 / ≥ 92 °C Bag mode stops. pi itself keeps running, and nothing is ever left stopped. If sleep was turned off outside Bag mode, a hard heat stop keeps the paused work paused until the machine cools, because Bag mode cannot make it sleep.
- **Agent skill + `bag-mode` CLI**: a shipped pi skill and a small Node command (`status`, `arm`, `disarm`, `wait`) carry the guard's agent-side advice (single-threaded step plans, cool start, peak report). No Python.
- **Safety stops**, checked every 30 s. The first one to trip disarms the mode and turns normal sleep back on; with the lid closed it also puts the machine to sleep right away (`pmset sleepnow` / logind suspend):
  - battery temperature at or above the limit (default 40 °C)
  - thermal pressure (macOS thermal state `serious` or higher; Linux rule set by the spike, see design D8)
  - battery at or below the floor (default 20 %) while on battery
  - the maximum session duration is reached (default 2 h)
  - all sessions idle for the grace period (default 10 min)
  - a sensor that cannot be read (fail-safe)
- **Lid close**: while the mode is active, closing the lid locks the screen. macOS: the display sleeps immediately, which locks when "require password immediately" is on; the chip warns when it is off. Linux: `loginctl lock-session`.
- **Missing sensor at arm time**: when a required reading (battery temperature or its spike-approved substitute, battery charge) does not exist on the machine, arming is refused and names the sensor, instead of arming and stopping at once.
- **Crash safety**: keeping awake starts a detached watchdog (macOS) / lock holder (Linux) that watches a heartbeat file the server updates every 5 s; the server in turn stops Bag mode if that guard disappears. When the server dies, hangs or exceeds the time cap, it resumes paused work and turns sleep back on (macOS) or releases the lock (Linux). On macOS, server startup and shutdown also turn sleep back on; after a reboot a boot daemon (installed by the helper) reverts before login, and a login agent (written by the plugin) at login. Every revert runs only when Bag mode made the change, and every `sudo` call ignores cached passwords (`sudo -n -k`), so only a passwordless rule can turn sleep off.
- **Privilege**: when no usable rule exists, a one-time, user-run helper install writes `/etc/sudoers.d/pi-bag-mode` for the given user (`--user`) and a boot-revert LaunchDaemon, allowing only `/usr/bin/pmset -a disablesleep 0` and `/usr/bin/pmset -a disablesleep 1`. The plugin never asks for a password and never runs any other command through `sudo`. Until a rule exists, the chip shows "setup required" with the install command. Linux needs no helper: the default polkit policy lets the active local session take the lock; if polkit refuses, arming is refused with the reason.
- **UI**:
  - A composer status chip (states in design D14: setup, not permitted, unavailable, off, armed, awake, cooling, too hot, revert failed, disabled until restart, stopped). Clicking it opens a popover with the readings (temperature, battery, CPU/GPU, time left), the Arm / Disarm / Resume now buttons, the stop reason, and the install command when setup is required.
  - A safety stop also raises a persistent dashboard toast naming the reason, with an "Arm again" action, so a user who opens the laptop later still sees why it slept. The server keeps the last stop, so a tab opened after the stop still shows it; each browser shows it once.
  - A settings page for the limits and heat thresholds (Add-on settings ▸ Bag mode).
- **Required tools**: one per-OS inventory of every tool, file and permission the feature needs (design D9). The plugin probes only the running OS, lists each item (found / missing, path, purpose) in its settings page with "Check again", and refuses arming naming any missing run-time item. The manifest declares no `requires`, because the host cannot yet scope requirements per OS; the follow-up change `add-platform-scoped-plugin-requirements` adds that.
- **Linux spike first**: Linux implementation tasks are gated on a spike on real GNOME and KDE laptops (tasks group 0); its findings may narrow Linux support.
- **Mockup**: `mockups/2026-12-10-bag-mode` (in this change), with the UX plan in `mockups/ui-plan.md`.

## Capabilities

### New Capabilities
- `bag-mode`: keeps a closed macOS or Linux (systemd-logind) laptop awake only while pi sessions are busy, with thermal, battery, time and crash fail-safes, a one-time least-privilege sleep-control helper, and screen lock on lid close.

### Modified Capabilities
_(none)_

## Impact

- New package `packages/bag-mode-plugin` (client chip, settings section, server module, `configSchema.json`, tests, `AGENTS.md`, README).
- It uses the existing plugin host API only: `sessionManager`, `onEvent`, `onSessionEnded`, `onSessionStatusEnded`, `broadcastToSubscribers`, `getPluginConfig`, `onShutdown`, `dataDir`, `networkGuard`, `fastify`, and shared platform helpers (`exec`, `killPidWithGroup`, `processStartedAtAsync`, `whichSync`, local proof). Routes are tiered in the manifest (`routeTiers`, `mcpDenylist`). No server, protocol or shared-type code changes. Repo registration only: `packages/server/package.json` `piDashboard.bundledPlugins`, `repository.directory` in the plugin's `package.json` (checked by `packages/shared/src/__tests__/bundled-plugins-complete.test.ts`), the plugin's `@source` entry in `packages/client/src/generated/plugin-sources.css`, the client workspace dependency for the generated registry, the root `vitest.config.ts` `test.projects` entry (checked by `test-collection-completeness.test.ts`), and the publish workflow.
- System side effect (macOS): a sudoers drop-in file (only when no other usable rule exists, created only by an explicit user action), a user LaunchAgent with a script copy in `~/Library/Application Support/pi-bag-mode/` (written on Arm), and the global `SleepDisabled` power setting toggled while armed. Tool process groups of busy sessions may be paused (SIGSTOP) while hot and are always resumed. Uninstall: first `bag-mode uninstall` (as the user: LaunchAgent, script copies, marker-gated revert), then `sudo uninstall-helper.sh` (only our sudoers file); `docs/bag-mode.md` lists the plain commands for when the package is already gone.
- System side effect (Linux): none persistent. A `systemd-inhibit` child process holds the lock only while armed and busy; `systemd-inhibit --list` shows it.
- Docs: packages/docs-site/src/content/docs/tools/bag-mode.mdx (NEW, registered in `packages/docs-site/src/docs-registry.ts` with spec `bag-mode`)
- Docs: screens (new capture targets for the chip, popover, stop toast and settings page)
- Docs: catalog (new bullet in `docs/user-features.md`, mapped in `packages/docs-site/src/user-features-map.json`)
- Developer docs: `docs/bag-mode.md` (durable decisions, DocScribe) and a `docs/features.md` entry.

## Discipline Skills

- `security-hardening`: the plugin runs only the exact argv a found sudoers rule allows (D10) and sends SIGSTOP/SIGCONT only to process groups under busy local pi processes (D12); a sudoers drop-in grants root for two exact `pmset` argv forms; the install script must validate it (`visudo -cf`) and never widen it. The arm/disarm routes change machine state, so they need the plugin route guard.
- `doubt-driven-review`: `disablesleep` is a global, persistent system setting; the four revert layers (D4) must hold before the plugin ships.
- `observability-instrumentation`: every arm, disarm, sleep toggle and stop is logged with its reason and readings (`[bag-mode]`), and the status route exposes the last stop.
- `security-hardening` (Linux): the lock holder is spawned with a fixed argv (no shell); the polkit outcome is reported, never worked around.
- `review-code`: before commit.
