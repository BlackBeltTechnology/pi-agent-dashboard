/**
 * Single source of truth for the real-process vitest phase.
 *
 * `vitest.real-process.config.ts` INCLUDES this list; `vitest.config.ts`
 * EXCLUDES it. Every path is relative to `packages/server/` so both configs
 * (and the repo-lint in `packages/shared/src/__tests__/
 * real-process-project-guard.test.ts`) read the same strings.
 *
 * Membership rule: the test spawns a REAL operating-system process under test
 * — a keeper, a mock-pi, a bin wrapper, a signal-forwarding CLI, or a full
 * server — and observes its outcome through the process table, a socket, or a
 * log file. Those tests need CPU the saturated parallel run does not have, so
 * they run alone afterwards at `maxWorkers: 2`.
 *
 * Tests that only `execSync`/`execFileSync` a short git or render CLI are NOT
 * members: nothing is observed through the process table, and they do not
 * starve.
 *
 * See change: isolate-real-process-tests.
 */
export const REAL_PROCESS_TESTS: readonly string[] = [
  // wrapper — spawns a real process tree to prove the boot parent-liveness probe never re-spawns. See change: fix-automation-run-store-eventloop-block.
  "src/__tests__/boot-parent-liveness-no-spawn.test.ts",
  // full-server — spawns the installed `pi --mode rpc` and observes whether a project extension loaded
  // under each `defaultProjectTrust`. See change: harden-agent-tool-guards.
  "src/__tests__/pi-headless-trust-outcome.test.ts",
  // exec — `service exec` spawns a real node child; X6 times heartbeats against it.
  // See change: add-service-registry-core.
  "src/__tests__/cli-service.test.ts",
  // exec — SIGKILLs a real SIGTERM-ignoring child after the grace. See change: harden-path-and-process-guards.
  "src/__tests__/cli-service-exec-signal.test.ts",
  // signal — SIGTERMs a real wrapper → jiti-loaded server, reads boot-state.
  "src/__tests__/cli-signal-forwarding.test.ts",
  "src/__tests__/cli-stop-real.test.ts",
  // wrapper — second bare `pi-dashboard` against a real Electron-started foreground server.
  // See change: fix-cli-control-electron-server.
  "src/__tests__/cli-foreground-real.test.ts",
  // signal — freezes (SIGSTOP) a real dashboard and runs `start` / `status` / a second server against it.
  // See change: harden-dashboard-start-detection.
  "src/__tests__/cli-start-real.test.ts",
  // wrapper — unknown subcommand word exits 2; `--port N api …` reaches `api`. See change: close-container-loopback-impersonation.
  "src/__tests__/cli-unknown-subcommand.test.ts",
  // wrapper — spawns the real `bin/pi-dashboard.mjs` in isolated tmp trees.
  "src/__tests__/cli-version.test.ts",
  // full-server — real `pi` subprocess + bridge extension + live /ws gateway.
  "src/__tests__/faux-session.integration.test.ts",
  // full-server — real `pi --mode rpc` + faux + sim extension; asserts JSONL order and offered tools.
  // See change: add-self-improvement-memory (test-plan F10–F12).
  "src/__tests__/sim-session.integration.test.ts",
  // full-server — spawns a server child on process.execPath, observes the socket bind.
  "src/__tests__/gateway-socket-bind.test.ts",
  // full-server — real child as pi's pid so shutdown awaits its exit while the bridge unregister races in.
  "src/__tests__/manual-close-race.test.ts",
  // full-server — SIGKILLs a real child listener to leave a stale socket, then starts gateway listeners.
  "src/__tests__/pi-gateway-socket-transport.test.ts",
  // signal — spawns a real detached child and kills it through the registry ladder.
  "src/__tests__/headless-shutdown-fallback.test.ts",
  // wrapper — spawns the published CLI bin entry to exercise jiti resolution.
  "src/__tests__/pi-dashboard-bin-wrapper.test.ts",
  // keeper + mock-pi — real keeper.cjs driving a hung mock-pi child.
  "src/__tests__/session-kill-e2e.test.ts",
  // signal — real detached children exercising the SIGTERM → SIGKILL ladder.
  "src/__tests__/shutdown-terminates-any-strategy.test.ts",
  // loader — spawns node with the real jiti-register loader to exercise jsdom/DOMPurify loading.
  "src/lib/__tests__/purify-jiti.test.ts",
  // loader — #X1 parses a hostile `.eml` in a real node child and kills it on a hang.
  // See change: bump-runtime-security-advisories.
  "src/lib/__tests__/eml.test.ts",
  // keeper — real keeper + SIGTERM-trapping mock-pi, observed via the process table.
  "src/rpc-keeper/__tests__/keeper-shutdown-kills-pi.test.ts",
  // keeper — real keeper + mock-pi; E5 polls the rotated child log file.
  "src/rpc-keeper/__tests__/keeper.test.ts",
  // exec — two node children race `rotateSecretsOnce` on one HOME.
  // See change: close-container-loopback-impersonation.
  "src/__tests__/secret-rotation-concurrent.test.ts",
  // exec — E54 spawns a real node child and reads its env through a file.
  "src/services/__tests__/secrets.test.ts",
  // exec — X6: two real node children race credential key creation on one HOME.
  // See change: encrypt-credentials-at-rest.
  "src/__tests__/credential-key-concurrent.test.ts",
  // exec — a real detached child writes through its inherited append stdout across a log rotation.
  // See change: harden-log-retention-and-meta-writes.
  "src/__tests__/server-log-rotation.test.ts",
];
