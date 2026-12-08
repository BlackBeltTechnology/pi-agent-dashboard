/**
 * The mock site never takes a tier-3 preview pool port (D5): `serve_mock_site` reads `liveServer.previewOrigins.portPool`
 * from the dashboard config and refuses every port of the pool like any other reserved port; nothing starts.
 * The server half of #E70 (target registration and the reserve-path API refuse pool ports) lives in the server package.
 * See change: serve-live-previews-on-capability-origin (D5; test-plan #E70).
 */
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import frontendMockupLoop from "../extension.js";
import { describeOwner, execText, findPortOwner } from "../mock-site/port-owner.mjs";
import { children, DEFAULT_MOCK_SITE_PORT, FALL_FORWARD_LAST_PORT, forbiddenPorts, resetMockSites, serveDeps } from "../mock-site-serve.js";
import { freePort, launchLog, makeFakeLauncherProject, makeServeTool, portRefused, rmFixtureRoot } from "./mock-site-fake-launcher";

type Tool = { name: string; execute: (id: string, p: any) => Promise<{ content: { text: string }[]; details: any }> };
function serveTool(): Tool {
  const tools = new Map<string, Tool>();
  frontendMockupLoop({ registerTool: (t: Tool) => tools.set(t.name, t), registerCommand() {}, on() {} } as never);
  return tools.get("serve_mock_site")!;
}

let home: string;
let origHome: string | undefined;
const roots: string[] = [];
const writeDashboardConfig = (cfg: object) => {
  const f = path.join(home, ".pi", "dashboard", "config.json");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(cfg));
};
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "pool-ports-"));
  origHome = process.env.HOME;
  process.env.HOME = home;
});
afterEach(() => {
  process.env.HOME = origHome;
  for (const c of children.values()) c.kill("SIGKILL");
  resetMockSites();
  fs.rmSync(home, { recursive: true, force: true });
  for (const r of roots.splice(0)) rmFixtureRoot(r);
  delete process.env.FAKE_LOG;
});

describe("T.E70 — pool ports are forbidden to the mock site", () => {
  it("every pool port (both edges and the middle, 8150 included) is refused as reserved; the ports just outside are not; nothing is started", async () => {
    writeDashboardConfig({ liveServer: { previewOrigins: { portPool: "8100-8199" } } });
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    const tool = serveTool();
    for (const port of [8100, 8150, 8199]) {
      const r = (await tool.execute("t", { dir: root, port })).content[0].text;
      expect(r, `port ${port}`).toContain(`port ${port} is reserved`);
      expect(r).toContain("pick another port");
      expect(children.size).toBe(0);
    }
    // the same refusal as any other reserved port (8000), so a pool port is indistinguishable from the dashboard's own
    const own = (await tool.execute("t", { dir: root, port: 8000 })).content[0].text;
    expect(own).toBe((await tool.execute("t", { dir: root, port: 8150 })).content[0].text.replace("8150", "8000"));
    // just outside the pool the port check passes (a launch is attempted and fails for another reason, or starts)
    for (const port of [8099, 8200]) {
      const bare = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pool-bare-")));
      roots.push(bare);
      const r = (await tool.execute("t", { dir: bare, port })).content[0].text;
      expect(r, `port ${port}`).not.toContain("is reserved");
      expect(r).toContain("no app build config found"); // got past the port gate
    }
    expect(children.size).toBe(0);
    expect(await portRefused(8150)).toBe(true);
  });

  it("no pool configured, or an invalid / oversized one (101+ ports, not a range) → no range is reserved; a valid ≤100-port range is, and the config is re-read at every start", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    const tool = serveTool();
    const probePort = async (port: number) => {
      const bare = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pool-bare-")));
      roots.push(bare);
      return (await tool.execute("t", { dir: bare, port })).content[0].text;
    };
    writeDashboardConfig({});
    expect(await probePort(8150)).not.toContain("is reserved");
    writeDashboardConfig({ liveServer: { previewOrigins: { portPool: "8100-8300" } } }); // 201 ports: invalid, tier 3 off, so nothing is reserved
    expect(await probePort(8150)).not.toContain("is reserved");
    writeDashboardConfig({ liveServer: { previewOrigins: { portPool: "abc" } } });
    expect(await probePort(8150)).not.toContain("is reserved");
    writeDashboardConfig({ liveServer: { previewOrigins: { portPool: "8100-8199" } } }); // config is re-read on every start: live
    expect(await probePort(8150)).toContain("port 8150 is reserved");
    writeDashboardConfig({ liveServer: { previewOrigins: { portPool: "8100-8200" } } }); // 101 ports: the parser rejects it, so nothing is reserved
    expect(await probePort(8150)).not.toContain("is reserved");
  });
});

// ---- harden-mock-site-lifecycle ----
describe("ME5 — port policy: omitted falls forward, explicit fails naming the owner", () => {
  const realInUse = serveDeps.portInUse;
  const realOwner = serveDeps.findPortOwner;
  afterEach(() => { serveDeps.portInUse = realInUse; serveDeps.findPortOwner = realOwner; });
  const simulate = (busy: (p: number) => boolean, owners: Record<number, { pid: number; command: string } | null> = {}) => {
    serveDeps.portInUse = async (p) => busy(p) || (p >= DEFAULT_MOCK_SITE_PORT && p <= FALL_FORWARD_LAST_PORT ? realInUse(p) : realInUse(p));
    serveDeps.findPortOwner = async (p) => owners[p] ?? null;
  };
  const project = () => { const p = makeFakeLauncherProject(); roots.push(p.root); return p; };

  it("the fall-forward range never overlaps forbiddenPorts(), including the default pool and 8000", () => {
    const f = forbiddenPorts({ PI_DASHBOARD_PORT: "8000" } as NodeJS.ProcessEnv, home);
    writeDashboardConfig({ port: 8000, liveServer: { previewOrigins: { portPool: "18600-18699" } } });
    const withPool = forbiddenPorts({} as NodeJS.ProcessEnv, home);
    for (let p = DEFAULT_MOCK_SITE_PORT; p <= FALL_FORWARD_LAST_PORT; p++) { expect(f.has(p), String(p)).toBe(false); expect(withPool.has(p), String(p)).toBe(false); }
    expect(withPool.has(18600) && withPool.has(18699) && withPool.has(8000)).toBe(true);
  });

  it("omitted port + 5299 foreign-busy ⇒ the next free port outside forbiddenPorts(), the result names 5299's owner", async () => {
    writeDashboardConfig({ liveServer: { previewOrigins: { portPool: "5300-5302" } } }); // 5300-5302 are forbidden, so they are skipped silently
    const { root } = project();
    simulate((p) => p === 5299, { 5299: { pid: 4242, command: "node" } });
    const { tool, emitted } = await makeServeTool();
    const r = await tool.execute("t", { dir: root });
    expect(r.details.port).toBeGreaterThanOrEqual(5303);
    expect(r.details.port).toBeLessThanOrEqual(FALL_FORWARD_LAST_PORT);
    expect(r.details.note).toBe(`port 5299 is held by node (pid 4242); using ${r.details.port}`);
    expect(r.content[0].text).toContain("port 5299 is held by node (pid 4242)");
    expect(emitted.map((e) => e.port)).toEqual([r.details.port]); // the probe is emitted for the port actually used, never for 5299
    await tool.execute("t", { dir: root, stop: true, port: r.details.port });
  }, 60_000);

  it("explicit busy port ⇒ owner error, no fall-forward, nothing started, no reservation event", async () => {
    const { root } = project();
    simulate((p) => p === 5306, { 5306: { pid: 777, command: "python3" } });
    const { tool, emitted } = await makeServeTool((p) => { p.pending = Promise.resolve({ base: "/preview/AAAAAAAAAAAAAAAAAAAAAA/" }); });
    const r = await tool.execute("t", { dir: root, port: 5306 });
    expect(r.content[0].text).toContain("port 5306 is busy (held by python3 (pid 777))");
    expect(r.details.local).toBeUndefined();
    expect(children.size).toBe(0);
    expect(emitted).toHaveLength(0);
  });

  it("every port of 5299-5319 busy ⇒ \"no free port\" listing each owner or `owner unknown`; 0 children, 0 reservation events", async () => {
    const { root } = project();
    simulate(() => true, { 5299: { pid: 1, command: "node" } });
    const { tool, emitted } = await makeServeTool((p) => { p.pending = Promise.resolve(null); });
    const r = await tool.execute("t", { dir: root });
    expect(r.content[0].text).toContain("no free port in 5299-5319");
    expect(r.content[0].text).toContain("5299: node (pid 1)");
    expect(r.content[0].text).toContain("5300: owner unknown");
    expect(children.size).toBe(0);
    expect(emitted).toHaveLength(0);
  });
});

describe("MX4 — the port is taken between the free check and the spawn", () => {
  const realInUse = serveDeps.portInUse;
  const realOwner = serveDeps.findPortOwner;
  afterEach(() => { serveDeps.portInUse = realInUse; serveDeps.findPortOwner = realOwner; });
  it("the launcher loses the race (strictPort): discovery re-runs, the next candidate starts, the failed port's signal is aborted and a new probe is emitted for the new port only", async () => {
    const { root, log } = makeFakeLauncherProject();
    roots.push(root);
    process.env.FAKE_LOG = log;
    // A real foreign listener on the first truly free port of the range; the free check LIES about it once.
    let victim = 0;
    for (let p = DEFAULT_MOCK_SITE_PORT; p <= FALL_FORWARD_LAST_PORT && !victim; p++) if (!forbiddenPorts().has(p) && !(await realInUse(p))) victim = p;
    expect(victim).toBeGreaterThan(0);
    const conns = new Set<net.Socket>();
    const foreign = net.createServer((c) => { conns.add(c); c.on("error", () => {}); });
    await new Promise<void>((r) => foreign.listen(victim, "127.0.0.1", () => r()));
    let lied = false;
    serveDeps.portInUse = async (p) => {
      if (p < victim) return true; // everything below the victim is "taken" (skipped without a real check)
      if (p === victim && !lied) { lied = true; return false; }
      return realInUse(p);
    };
    serveDeps.findPortOwner = async (p) => (p === victim ? { pid: 31337, command: "squatter" } : null);
    try {
      const { tool, emitted } = await makeServeTool((p) => { p.pending = Promise.resolve({ base: `/preview/${"B".repeat(22)}/` }); });
      const r = await tool.execute("t", { dir: root });
      expect(r.details.port).toBeGreaterThan(victim);
      expect(r.details.note).toContain(`port ${DEFAULT_MOCK_SITE_PORT} is held by`); // the first skipped port is named
      expect(emitted.map((e) => e.port)).toEqual([victim, r.details.port]);
      expect(emitted[0].signal.aborted).toBe(true);
      expect(emitted[1].signal.aborted).toBe(false);
      expect(launchLog(log)).toHaveLength(2); // the lost attempt and the winner
      await tool.execute("t", { dir: root, stop: true, port: r.details.port });
    } finally {
      for (const c of conns) c.destroy();
      await new Promise<void>((r) => foreign.close(() => r()));
    }
  }, 60_000);
});

describe("MX5 — best-effort owner lookup", () => {
  type Exec = (file: string, args: string[], t: number) => Promise<string | null>;
  const recorder = (answers: Record<string, string | null>): { exec: Exec; calls: [string, string[]][] } => {
    const calls: [string, string[]][] = [];
    return { calls, exec: async (file, args) => { calls.push([file, args]); return answers[file] ?? null; } };
  };
  it("lsof ⇒ pid + command; lsof absent falls back to ss; both absent ⇒ owner unknown", async () => {
    const a = recorder({ lsof: "p123\ncnode\n" });
    expect(await findPortOwner(5299, { platform: "darwin", exec: a.exec })).toEqual({ pid: 123, command: "node" });
    expect(a.calls[0]).toEqual(["lsof", ["-nP", "-iTCP:5299", "-sTCP:LISTEN", "-Fpc"]]); // fixed argv, no shell
    const b = recorder({ ss: 'LISTEN 0 511 127.0.0.1:5299 0.0.0.0:* users:(("node",pid=4321,fd=19))\n' });
    expect(await findPortOwner(5299, { platform: "linux", exec: b.exec })).toEqual({ pid: 4321, command: "node" });
    expect(b.calls.map((c) => c[0])).toEqual(["lsof", "ss"]);
    const none = recorder({});
    const o = await findPortOwner(5299, { platform: "linux", exec: none.exec });
    expect(o).toBeNull();
    expect(describeOwner(o)).toBe("owner unknown");
  });
  it("Windows: netstat parsed by column (localized state text, 0.0.0.0:0 foreign), then tasklist; a missing tasklist still gives the pid", async () => {
    const netstat = [
      "  Proto  Lokale Adresse  Remoteadresse  Status  PID",
      "  TCP    127.0.0.1:52999  127.0.0.1:5299  HERGESTELLT  999",
      "  TCP    127.0.0.1:5299  0.0.0.0:0  ABHÖREN  4321",
    ].join("\r\n");
    const a = recorder({ netstat, tasklist: '"node.exe","4321","Console","1","50,000 K"\r\n' });
    expect(await findPortOwner(5299, { platform: "win32", exec: a.exec })).toEqual({ pid: 4321, command: "node.exe" });
    expect(a.calls[1]).toEqual(["tasklist", ["/FI", "PID eq 4321", "/FO", "CSV", "/NH"]]);
    const b = recorder({ netstat });
    expect(await findPortOwner(5299, { platform: "win32", exec: b.exec })).toEqual({ pid: 4321 });
    expect(describeOwner({ pid: 4321 })).toBe("pid 4321");
  });
  it("a non-numeric port is rejected before any exec; a command that hangs is killed at its timeout", async () => {
    const a = recorder({ lsof: "p1\ncx\n" });
    expect(await findPortOwner("5299; id" as unknown as number, { platform: "darwin", exec: a.exec })).toBeNull();
    expect(await findPortOwner(0, { platform: "darwin", exec: a.exec })).toBeNull();
    expect(a.calls).toHaveLength(0);
    // killed at its own 300 ms timeout → null; a child left to run to its end exits 0 with empty stdout → "" (and outlasts the testTimeout)
    expect(await execText(process.execPath, ["-e", "setTimeout(()=>{}, 30000)"], 300)).toBeNull();
    expect(await freePort()).toBeGreaterThan(0);
  });
});
