#!/usr/bin/env bash
# Run all QA tests in order, collect results, print summary
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Source nvm for all tests
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

TESTS=(
  "01-install.sh"
  "02-server-start.sh"
  "03-websocket.sh"
  "04-ws-ticket-auth.sh"  # bus-client connect ticket path. See change: add-dashboard-bus-client-scripting.
  "04-terminal.sh"
  "05-git-ops.sh"
  "08-electron-real-launch.sh"  # skips when AppImage absent. See change: expand-electron-qa-coverage.
  "09-image-fit-extension.sh"   # @blackbelt-technology/pi-image-fit install + dep-tree sanity. See change: pi-image-fit-extension.
  "10-faux-model.sh"            # faux prompt round-trip; skips (SKIP: + exit 0) when pi absent. See change: add-faux-model-integration-tests.
  "13-openspec-offline-regen.sh" # offline `npx --no-install openspec init` regen with the pinned 2.5.0, into the project. See change: provision-openspec-cli-in-sessions.
  "14-pi-resources-parity.sh"   # /api/pi-resources p95 budget + companion-file / bundled-command probes. See change: fix-skill-discovery-parity.
  "15-omit-dev-build.sh"        # `npm/pnpm install --omit=dev` client build (#357); arm 2 skips below Node 26. See change: fix-pi-install-node26-and-omit-dev-build.
  "17-bridge-contention.sh"     # duplicate bridge refused terminally for a held session id (#X10). See change: fix-duplicate-bridge-registration.
  "18-server-port-hygiene.sh"   # a losing server leaves no port held (#E1, #E22). See change: fix-worktree-server-autostart-leak.
  "72-preview-pool-lazy-listeners.sh" # default tier-3 pool: zero listeners in 18600-18699 at boot (loopback + wildcard bind) and after a loopback mint; one lazy listener per LAN-IP capability, closed when it ends (#RE14). Skips without lsof/ss; wildcard half needs a non-loopback IPv4. See change: enable-remote-preview-origins-by-default.
  "19-tmux-spawn-injection.sh"  # adversarial workspace names do not execute; pane honours the resolved runtime (#X1-X3, #X6). Skips when tmux absent. See change: select-pi-runtime-install.
  "20-bundled-cli-tools.sh"     # packaged app sessions find rg/fd/jq/uv last on PATH, headless + tmux (#E30, #E31, #E33, #X8). SKIPs without a packaged app, without tmux, or when the machine has its own copies. See change: bundle-agent-cli-tools.
  "21-gateway-rendezvous.sh"    # the HOME rendezvous record survives a SIGKILLed owner and a clean exit (#X5, #X6). Hermetic: own throwaway $HOME. See change: add-pi-gateway-transport-identity.
  "23-gateway-socket-fallback.sh" # an unrepresentable socket path falls back to loopback + token, never discovery (#X17). See change: add-pi-gateway-transport-identity.
  "24-gateway-where.sh"         # /dashboard-where reports endpoint + instance id + pinned (#F7); skips when pi absent. See change: add-pi-gateway-transport-identity.
  "30-gateway-instance-mismatch.sh" # a record naming one instance, another answering: refused, both ids named, no substitute (D14, task 5.4b); skips when pi absent. See change: add-pi-gateway-transport-identity.
  "31-roles-read-api.sh"        # GET /api/roles answerable with ZERO sessions (#X8). See change: add-roles-read-api.
  "76-default-model-restart-no-write.sh" # restart never rewrites pi settings.json for an @alias default (#B6). See change: extract-roles-from-core.
  "77-roles-write-api-sessionless.sh" # role batch write + preset load with ZERO sessions; 0600 on disk (#C19). See change: extract-roles-from-core.
  "78-alias-default-env-escape-hatch.sh" # env=1 keeps the roles bridge out of packages[]: an @planning default falls back to pi default with one log line (#A36). Skips when pi absent. See change: extract-roles-from-core.
  "79-tix-smoke.sh"             # packed tix + tix-api installed globally; init, new, move, attach, push, clone, fetch over a file:// LFS store (#E69). SKIPs without TIX_TARBALLS or a checkout with dependencies. See change: ticket-handler-cli.
  "32-origin-gate.sh"           # header-less mutation allowed, cross-site mutation 403 (#X5). See change: fix-ws-origin-cswsh.
  "34-session-heap-ceiling.sh"  # the configured ceiling binds the spawned pi and nothing below it (#X3, #X6–#X8, #X10, #X12). See change: bound-session-heap-and-gc-telemetry.
  "35-plugin-install-load.sh"   # clean prefix: discovery non-empty + browser enabled + no load error + no path outside the prefix (#X7–#X11). See change: fix-browser-plugin-vendor-specifier-resolution.
  "36-access-grant-dialog.sh"   # kill switch, env YOLO without a browser, ~/.SSH folding, case-sensitive volume (#X12, #X11, #E18, #E19). Hermetic: own temp $HOME + port. See change: add-access-grant-dialog.
  "39-cli-open.sh"              # `pi-dashboard open --print` mints the one-time local-proof URL; server down -> exit 1 (#X15). See change: harden-trust-and-credential-boundaries.
  "52-cli-api-strict-default.sh" # a bare curl to an operate route is refused (403 local_proof_required); `pi-dashboard api POST /api/restart` is admitted and restarts the server (#X7). See change: close-container-loopback-impersonation.
  "53-bridge-session-replacement.sh" # RPC `new_session` re-registers a NEW session id with the dashboard and unregisters the old one (#1175); SKIP when pi absent. See change: fix-session-bridge-registration.
  "41-bridge-opt-out.sh"        # PI_DASHBOARD_BRIDGE / bridge.enabled opt-out inert; dashboard spawns still attach (#X2-X5). Skips when pi absent; X5 when tmux absent. See change: add-bridge-env-opt-out.
  "42-context-mode-settings.sh" # context-mode bridge-internal env scrubbed (headless + tmux), stale projected value dropped, operator export wins (#X8-X12). Skips when pi absent / Windows; MCP-child + store checks need context-mode. See change: add-context-mode-settings-plugin.
  "43-gateway-squatter-proof.sh" # a marked dashboard-spawned session refuses a loopback port squatter (proof only, no frame), logs it off-channel, recovers when the dashboard returns (#X7). Skips off POSIX / without pi. See change: loopback-credential-proof.
  "42-managed-services-podman.sh" # real rootless podman: adopt-after-restart, idle-stop, mounted secret, npx group stop (#X11-X13). Skips off Linux / without podman. See change: add-service-registry-core.
  "44-photocraft.sh"            # pi-photocraft install (no TS loader), real release provisioning cacheHit false->true, exec + MCP handshake, Intel-mac native slice (#E36, #E37). Needs network. See change: add-photocraft-plugin.
  "47-plugin-runtime-dist-only.sh" # runtime delivery on a clean npm-global install: trust grant → delivery runtime, listing, immutable entry, dist/ + bundleHash untouched (#E100). Skips without QA_CANARY_DIR. See change: decouple-plugins-from-core.
  "48-plugin-serveapp-restart.sh" # a serveApp trust grant sets restartRequired and mounts only after a restart (#E82). See change: decouple-plugins-from-core.
  "49-plugin-global-install-dist-only.sh" # global install via /api/packages/install appears live, server-untrusted until a local grant, pid unchanged (#E101). See change: decouple-plugins-from-core.
  "50-plugin-local-uninstall-dist-only.sh" # local-scope install only detected; uninstall of an unloaded plugin drops its row (#E102). Skips when pi absent. See change: decouple-plugins-from-core.
  "51-plugin-failing-server-entry-dist-only.sh" # a throwing server entry: row loaded:false + error, /api/health 200 before and after (#X15). See change: decouple-plugins-from-core.
  "56-custom-provider-startup-model.sh" # a custom-provider --model resolves at pi startup: reachable writes the cache, unreachable is bounded then 'not found' (#X3, #X4). Hermetic: own $HOME + /v1/models stub. Skips when pi/node absent. See change: register-custom-provider-models-at-activation.
  "57-spawn-no-auto-trust.sh"   # a dashboard spawn into an unpinned clone does NOT load its .pi/extensions; pinned does; unpinned again does not (#E72, #E73). Skips when pi absent / dashboard down. See change: harden-agent-tool-guards.
  "55-keychain-linux.sh"        # real @napi-rs/keyring: Secret Service round trip + vault migrated + decodes after restart (#E91); no session bus -> keychain_unavailable, no keyutils entry, plaintext vault readable, write refused (#X13). Skips off Linux / without dbus-run-session, gnome-keyring-daemon, secret-tool. See change: encrypt-credentials-at-rest.
  "59-sudo-askpass-fallback.sh" # real sudo (classic + sudo-rs) calls SUDO_ASKPASS without -A and without a tty; wrong pw => <=3 same-ppid retries; helper exit 1 => no retry; skips off Linux / without the qa-sudo user (#S78). See change: add-sudo-credential-prompt.
  "60-agent-teams-core.sh"      # agent-teams core over real faux pi sessions: restart mid-team re-binds lead + teammate (S76), lead resume by session id (S85), teammate `/new` ends the old member and releases its task (S87). Skips when pi absent / plugin not loaded. See change: add-agent-teams-core.
  "60-agent-teams-inproc-persistence.sh" # in-process teams vs the FAKE subagents extension: server restart keeps children (S103), /reload closes the team lead_reloaded (S104), kill -9 closes lead_ended with no orphan window (S105), package absent leaves session mode intact (S106). Hermetic (own prefix/port 18980). Skips without pi / a checkout with qa/fixtures. See change: add-agent-teams-in-process.
  # 25-gateway-remote-join-perf.sh, 26-gateway-promotion-soak.sh and 38-poll-cost.sh are OPT-IN:
  # 56-mock-site-tarball.sh is OPT-IN too (network npm install; installed-tarball mock site, #X9). See change: add-live-component-mock-site.
  # 61-agent-teams-inproc-perf.sh is OPT-IN too (PI_QA_INPROC_PERF=1: spawn cycles, a soak and a 400 s starvation; S97, S98, S100, S101). Real-upstream rows need QA_SUBAGENTS_PKG_DIR (a >= 0.9.0 package), else they run against the fake with a NOTE. See change: add-agent-teams-in-process.
  # 53-docker-credential-key.sh is OPT-IN too (PI_QA_DOCKER=1: image build + several container starts; #E80-E83, #E85, #X18).
  # one moves ~1 GB through a socket, the others soak for minutes (38: PI_QA_POLL_COST=1).
)

PASSED=0
FAILED=0
RESULTS=()

echo "╔══════════════════════════════════════════════╗"
echo "║           QA Test Suite                      ║"
echo "╚══════════════════════════════════════════════╝"
echo ""

for test in "${TESTS[@]}"; do
  TEST_PATH="$SCRIPT_DIR/$test"
  if [ ! -f "$TEST_PATH" ]; then
    echo "SKIP: $test (not found)"
    RESULTS+=("SKIP  $test")
    continue
  fi

  echo "────────────────────────────────────────────────"
  echo "Running: $test"
  echo "────────────────────────────────────────────────"

  # 08 prints "SKIP: ..." + exit 0 when AppImage absent; render as SKIP
  # in the summary rather than PASS so missing artifacts are visible.
  TEST_OUT=$(bash "$TEST_PATH" 2>&1)
  TEST_RC=$?
  echo "$TEST_OUT"
  if [ "$TEST_RC" -eq 0 ] && echo "$TEST_OUT" | head -1 | grep -q '^SKIP:'; then
    RESULTS+=("SKIP  $test")
  elif [ "$TEST_RC" -eq 0 ]; then
    PASSED=$((PASSED + 1))
    RESULTS+=("PASS  $test")
  else
    FAILED=$((FAILED + 1))
    RESULTS+=("FAIL  $test")
  fi
  echo ""
done

# Cleanup: stop server if running
pi-dashboard stop 2>/dev/null || true

# Print summary
TOTAL=$((PASSED + FAILED))
echo "╔══════════════════════════════════════════════╗"
echo "║           Test Results                       ║"
echo "╠══════════════════════════════════════════════╣"
for result in "${RESULTS[@]}"; do
  printf "║  %-42s ║\n" "$result"
done
echo "╠══════════════════════════════════════════════╣"
printf "║  Total: %-3d  Passed: %-3d  Failed: %-3d      ║\n" "$TOTAL" "$PASSED" "$FAILED"
echo "╚══════════════════════════════════════════════╝"

if [ $FAILED -gt 0 ]; then
  exit 1
fi
exit 0
