import { type ChildProcess, spawnSync } from "node:child_process";

/**
 * End a `bin/pi-dashboard.mjs` wrapper AND the real server it runs as a child. SIGKILL on the
 * wrapper alone cannot be forwarded, so it leaves the server running after the test.
 * Children first: once the wrapper is gone they are re-parented and can no longer be found.
 */
export function killWrapper(wrapper: ChildProcess): void {
  if (wrapper.pid === undefined || wrapper.exitCode !== null || wrapper.signalCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(wrapper.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    return;
  }
  spawnSync("pkill", ["-KILL", "-P", String(wrapper.pid)], { stdio: "ignore" });
  wrapper.kill("SIGKILL");
}
