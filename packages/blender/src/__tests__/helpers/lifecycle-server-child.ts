// Child process for the shutdown tests (E57): the real `runMcpServer` (signal / disconnect handlers) with a
// real Supervisor over the fake host, the Sculta child from `SCULTA_BIN` and the renderer from `JOLTEON_BIN`
// (both set by the test in this process's env). `supervisor.shutdown()` is wrapped: when it resolves, it
// writes `{rendererAlive}` (any pid in the fake renderer log still alive) to LIFECYCLE_MARKER.
// See change: add-sculta-modelling (task 3.28).
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import { fileURLToPath } from "node:url";
import { isProcessAlive } from "@blackbelt-technology/pi-dashboard-shared/platform/process.js";
import { runMcpServer } from "../../bin/blender.js";
import { Supervisor } from "../../host/supervisor.js";

// Not imported from fake-host-kit.ts: that module imports `vitest`, which throws outside a vitest worker.
const FAKE_HOST = fileURLToPath(new URL("./fake-host.mjs", import.meta.url));
const marker = process.env.LIFECYCLE_MARKER as string;
const rendererLog = process.env.LIFECYCLE_RENDERER_LOG as string;

const supervisor = new Supervisor({
  probe: async () => ({ mode: "native", node: process.version }),
  provision: async () => ({ version: "0.0.5", source: "cache", dir: "/nonexistent/runtime", bytes: 1, licence: "GPL-2.0-or-later" }),
  repair: async () => false,
  spawnHost: (flags) => spawn(process.execPath, [...flags, FAKE_HOST], { stdio: ["ignore", "ignore", "pipe", "ipc"], serialization: "advanced" }),
  now: () => Date.now(),
  nonce: () => randomBytes(8).toString("hex"),
  idleMs: 600_000,
  bootTimeoutMs: 20_000,
});
const shutdown = supervisor.shutdown.bind(supervisor);
supervisor.shutdown = async () => {
  await shutdown();
  const pids = fs.existsSync(rendererLog)
    ? fs
        .readFileSync(rendererLog, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => (JSON.parse(l) as { pid: number }).pid)
    : [];
  fs.writeFileSync(marker, JSON.stringify({ rendererAlive: pids.some((p) => isProcessAlive(p)), rendererPids: pids }));
};

void runMcpServer(process.env.LIFECYCLE_ROOT, { supervisor }).then((code) => process.exit(code));
