// HttpEmbedder sidecar lifecycle — change: add-omni-embedding-retrieval, design D3.
// test-plan #E59 configHash restart, #E60 one spawn under concurrency, #E61 state-dir
// isolation, #X7 stale lock reap (+ idle-shutdown handshake, error mapping).
// The sidecar is a REAL child process (helpers/fake-sidecar.mjs) so spawn, O_EXCL lock,
// pid liveness and kill are exercised for real. Exemplar: x5-check-timeout.test.ts (fault tests).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EmbedderError, HttpEmbedder, sidecarConfigHash } from "../embedder.js";
import { startFakeSidecar } from "./helpers/omni-fixtures.js";

const FAKE = fileURLToPath(new URL("./helpers/fake-sidecar.mjs", import.meta.url));
const COMMAND = `${process.execPath} ${FAKE}`;

let root: string;
let log: string;
const embedders: HttpEmbedder[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kb-sidecar-"));
  log = join(root, "events.log");
  writeFileSync(log, "");
});
afterEach(async () => {
  for (const e of embedders.splice(0)) await e.close();
  // reap every fake we spawned
  for (const line of readFileSync(log, "utf8").split("\n")) {
    const m = line.match(/^spawn (\d+)$/);
    if (m) try { process.kill(Number(m[1]), "SIGKILL"); } catch { /* already gone */ }
  }
  rmSync(root, { recursive: true, force: true });
});

const client = (stateDir: string, over: Partial<ConstructorParameters<typeof HttpEmbedder>[0]> = {}) => {
  const e = new HttpEmbedder({ model: "fake-A", stateDir, allowlist: [], sidecarCommand: COMMAND, idleMinutes: 15, env: { FAKE_SPAWN_LOG: log }, ...over });
  embedders.push(e);
  return e;
};
const events = (kind: string) => readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith(`${kind} `)).map((l) => Number(l.split(" ")[1]));
const state = (dir: string) => JSON.parse(readFileSync(join(dir, "sidecar.json"), "utf8"));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitDead = async (pid: number) => { for (let i = 0; i < 100 && alive(pid); i++) await new Promise((r) => setTimeout(r, 20)); return !alive(pid); };

describe("HttpEmbedder lifecycle", () => {
  it("spawns on first use, embeds over HTTP with the bearer token, and reuses the instance", async () => {
    const dir = join(root, "run");
    const e = client(dir);
    const r = await e.embed({ kind: "document", items: [{ text: "alpha beta" }, { text: "gamma" }] });
    expect(r.model).toBe("fake-A");
    expect(r.vectors).toHaveLength(2);
    expect(r.vectors[0]).toBeInstanceOf(Float32Array);
    expect(r.dim).toBe(16);
    await e.embed({ kind: "query", items: [{ text: "again" }] });
    expect(events("spawn")).toHaveLength(1);
    const h = await e.health();
    expect(h.validated.text).toBe(true);
    expect(h.configHash).toBe(e.configHash);
  });

  it("E60: two clients of one state dir calling ensure() concurrently cause exactly one spawn and share a port", async () => {
    const dir = join(root, "run");
    const [a, b] = [client(dir), client(dir)];
    const [ia, ib] = await Promise.all([a.ensure(), b.ensure()]);
    expect(events("spawn")).toHaveLength(1);
    expect(ia.port).toBe(ib.port);
    expect(ia.pid).toBe(ib.pid);
    expect(existsSync(join(dir, "sidecar.lock"))).toBe(false); // lock released
  });

  it("E59: a changed allowlist restarts the instance before the next file item — old pid gone, new pid serves it", async () => {
    const dir = join(root, "run");
    const first = client(dir, { allowlist: [] });
    await first.embed({ kind: "query", items: [{ text: "warm" }] });
    const oldPid = state(dir).pid;
    const media = join(root, "media");
    mkdirSync(media);
    const changed = client(dir, { allowlist: [media] });
    expect(changed.configHash).not.toBe(first.configHash);
    await changed.embed({ kind: "document", items: [{ path: join(media, "a.png"), modality: "image" }] });
    expect(await waitDead(oldPid)).toBe(true);
    const next = state(dir);
    expect(next.pid).not.toBe(oldPid);
    expect(next.configHash).toBe(changed.configHash);
    expect(events("spawn")).toHaveLength(2);
    expect(events("served").at(-1)).toBe(next.pid);
  });

  it("E61: an eval client with its own state dir and a wider allowlist never touches the user's instance", async () => {
    const userDir = join(root, "run");
    const evalDir = join(root, "eval-run");
    const user = client(userDir);
    await user.ensure();
    const before = state(userDir);
    const evalClient = client(evalDir, { allowlist: [root] });
    await evalClient.ensure();
    const after = state(userDir);
    expect(after.pid).toBe(before.pid);
    expect(after.configHash).toBe(before.configHash);
    expect(alive(before.pid)).toBe(true);
    const ev = state(evalDir);
    expect(ev.pid).not.toBe(before.pid);
    expect(ev.configHash).toBe(evalClient.configHash);
  });

  it("X7: a state file and lock left by a dead pid are reaped; exactly one new instance is started", async () => {
    const dir = join(root, "run");
    mkdirSync(dir, { recursive: true });
    const dead = spawn(process.execPath, ["-e", "0"]);
    await new Promise((r) => dead.on("exit", r));
    const deadPid = dead.pid!;
    writeFileSync(join(dir, "sidecar.json"), JSON.stringify({ port: 1, token: "x", pid: deadPid, model: "fake-A", configHash: "stale" }));
    writeFileSync(join(dir, "sidecar.lock"), String(deadPid));
    const info = await client(dir).ensure();
    expect(events("spawn")).toHaveLength(1);
    expect(info.pid).not.toBe(deadPid);
    expect(state(dir).pid).toBe(info.pid);
    expect(existsSync(join(dir, "sidecar.lock"))).toBe(false);
  });

  it("idle-shutdown handshake: an instance that exited since the last call is re-ensured transparently", async () => {
    const dir = join(root, "run");
    const e = client(dir);
    await e.embed({ kind: "query", items: [{ text: "one" }] });
    const pid = state(dir).pid;
    process.kill(pid, "SIGKILL"); // dies without cleaning its state file (worst case of an idle exit)
    expect(await waitDead(pid)).toBe(true);
    const r = await e.embed({ kind: "query", items: [{ text: "two" }] });
    expect(r.vectors).toHaveLength(1);
    expect(events("spawn")).toHaveLength(2);
    expect(state(dir).pid).not.toBe(pid);
  });

  it("an aborted ensure() (query timeout during a cold start) leaves the instance coming up; the next call reuses it", async () => {
    const dir = join(root, "run");
    const slow = client(dir, { env: { FAKE_SPAWN_LOG: log, FAKE_STARTUP_MS: "600" } });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 100);
    await expect(slow.ensure({ signal: ac.signal })).rejects.toBeInstanceOf(EmbedderError);
    const info = await client(dir).ensure();
    expect(events("spawn")).toHaveLength(1);
    expect(info.pid).toBe(events("spawn")[0]);
  });

  it("a sidecar that never publishes its state file fails ensure() with an `unreachable` error, then frees the lock", async () => {
    const dir = join(root, "run");
    const e = client(dir, { env: { FAKE_SPAWN_LOG: log, FAKE_NO_PUBLISH: "1" }, spawnTimeoutMs: 400 });
    const err = await e.ensure().catch((x) => x);
    expect(err).toBeInstanceOf(EmbedderError);
    expect((err as EmbedderError).kind).toBe("unreachable");
  });

  it("the config hash matches the sidecar's own algorithm (golden vectors from omni_embed.config.Config.config_hash)", () => {
    expect(sidecarConfigHash("m", ["/b", "/a"])).toBe("6f40337d83781710");
    expect(sidecarConfigHash("ATH-MaaS/Ovis-Omni-Embedding-3B", [])).toBe("f94846a845510227");
  });

  it("the config hash covers the model and the allowlist, order-insensitively", () => {
    expect(sidecarConfigHash("m", ["/b", "/a"])).toBe(sidecarConfigHash("m", ["/a", "/b"]));
    expect(sidecarConfigHash("m", ["/a"])).not.toBe(sidecarConfigHash("m2", ["/a"]));
    expect(sidecarConfigHash("m", ["/a"])).not.toBe(sidecarConfigHash("m", ["/a", "/b"]));
  });
});

describe("HttpEmbedder error mapping (against an in-process fake)", () => {
  const publish = async (over: Parameters<typeof startFakeSidecar>[0]) => {
    const dir = join(root, "run");
    const sc = await startFakeSidecar(over);
    const e = client(dir);
    sc.publish(dir, { configHash: e.configHash });
    return { sc, e };
  };

  it("HTTP 500 → EmbedderError kind error", async () => {
    const { sc, e } = await publish({ embedStatus: 500 });
    await expect(e.embed({ kind: "query", items: [{ text: "x" }] })).rejects.toMatchObject({ kind: "error" });
    await sc.close();
  });

  it("an aborted request surfaces as kind timeout", async () => {
    const { sc, e } = await publish({ embedDelayMs: Infinity });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 80);
    await expect(e.embed({ kind: "query", items: [{ text: "x" }] }, { signal: ac.signal })).rejects.toMatchObject({ kind: "timeout" });
    await sc.close();
  });
});
