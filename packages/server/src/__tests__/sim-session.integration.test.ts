/**
 * Self-Improvement Memory against a REAL `pi --mode rpc` subprocess driven by
 * the faux provider (test-plan F10–F12). No dashboard server: the sim
 * extension and the faux fixture are loaded with `-e`, the session JSONL is
 * read from a tmp `--session-dir`, and the extension's own handlers are
 * observed through its opt-in `PI_SIM_TRACE` log.
 *
 * Skips when the `pi` binary is absent. See change: add-self-improvement-memory.
 * @structural-pin no source text is asserted: the `.ts` paths are entry points spawned as processes; the reads are JSON / JSONL files the test itself produced.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");
const PI_BIN = path.join(REPO_ROOT, "node_modules/.bin/pi");
const SIM_EXT = path.join(REPO_ROOT, "packages/sim-extension/src/extension.ts");
const FAUX = path.join(REPO_ROOT, "qa/fixtures/faux-provider.ext.ts");
const RELOAD_EXT = path.join(__dirname, "fixtures/sim-reload.ext.ts");

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred: () => boolean, timeoutMs = 25_000): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (pred()) return true;
    await delay(100);
  }
  return pred();
}

interface Entry {
  type: string;
  customType?: string;
  message?: { role: string; content: Array<{ type: string; text?: string; name?: string }> };
}

class SimSession {
  child: ChildProcess;
  out = "";
  readonly repo: string;
  readonly sessions: string;
  readonly trace: string;
  readonly agent: string;
  constructor() {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sim-int-")));
    this.repo = path.join(base, "p");
    fs.mkdirSync(path.join(this.repo, ".pi/skills/x"), { recursive: true });
    fs.writeFileSync(path.join(this.repo, ".pi/skills/x/SKILL.md"), "hello\n");
    execFileSync("git", ["init", "-q"], { cwd: this.repo });
    this.sessions = path.join(base, "sessions");
    this.trace = path.join(base, "trace.jsonl");
    this.agent = path.join(base, "home", ".pi", "agent");
    fs.mkdirSync(this.agent, { recursive: true });
    this.child = spawn(
      PI_BIN,
      ["--mode", "rpc", "-ne", "-e", SIM_EXT, "-e", FAUX, "-e", RELOAD_EXT, "--model", "faux/faux-1", "--session-dir", this.sessions],
      {
        cwd: this.repo,
        env: {
          ...process.env,
          HOME: path.join(base, "home"),
          PI_CODING_AGENT_DIR: this.agent,
          PI_SIM_TRACE: this.trace,
          FAUX_TPS: "1000",
        },
        stdio: ["pipe", "pipe", "ignore"],
      },
    );
    this.child.stdout?.on("data", (d) => (this.out += d));
  }
  send(o: Record<string, unknown>) {
    this.child.stdin?.write(`${JSON.stringify(o)}\n`);
  }
  prompt(message: string) {
    this.send({ type: "prompt", message });
  }
  agentEnds(): number {
    return this.out.split("\n").filter((l) => l.includes('"type":"agent_end"')).length;
  }
  entries(): Entry[] {
    const files = fs.existsSync(this.sessions) ? fs.readdirSync(this.sessions).filter((f) => f.endsWith(".jsonl")) : [];
    if (!files.length) return [];
    return fs
      .readFileSync(path.join(this.sessions, files[0]), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Entry);
  }
  traces(): Array<{ ev: string; [k: string]: unknown }> {
    return fs.existsSync(this.trace)
      ? fs.readFileSync(this.trace, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
      : [];
  }
  /** Assistant texts in JSONL order. */
  assistantTexts(): string[] {
    return this.entries()
      .filter((e) => e.type === "message" && e.message?.role === "assistant")
      .map((e) => e.message!.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
  }
  simContexts(): Entry[] {
    return this.entries().filter((e) => e.type === "custom_message" && e.customType === "sim-context");
  }
  stop() {
    if (!this.child.killed) this.child.kill("SIGKILL");
  }
}

const offered = (text: string): string[] => (text.match(/SIM_TOOLS\[([^\]]*)\]/)?.[1] ?? "").split(",").filter(Boolean);

const suite = fs.existsSync(PI_BIN) ? describe : describe.skip;

suite("sim extension in a real pi session", () => {
  const open: SimSession[] = [];
  afterEach(() => {
    for (const s of open.splice(0)) s.stop();
  });
  const start = async () => {
    const s = new SimSession();
    open.push(s);
    await waitFor(() => s.traces().some((t) => t.ev === "session_start"), 20_000);
    return s;
  };

  it("F10 sim-context lands after the edit's tool result; sim is offered only from request 2", async () => {
    const s = await start();
    s.prompt("[[faux:sim-harness-edit]] edit the skill");
    expect(await waitFor(() => s.agentEnds() >= 1)).toBe(true);
    await waitFor(() => s.simContexts().length > 0, 5_000);
    const es = s.entries();
    const resultIdx = es.findIndex((e) => e.type === "message" && e.message?.role === "toolResult");
    const ctxIdx = es.findIndex((e) => e.type === "custom_message" && e.customType === "sim-context");
    const nextAssistant = es.findIndex((e, i) => i > resultIdx && e.type === "message" && e.message?.role === "assistant");
    expect(resultIdx).toBeGreaterThan(0);
    expect(ctxIdx).toBeGreaterThan(resultIdx);
    expect(ctxIdx).toBeLessThan(nextAssistant);
    const [req1, req2] = s.assistantTexts();
    expect(offered(req1)).toContain("edit");
    expect(offered(req1)).not.toContain("sim");
    expect(offered(req2)).toContain("sim");
  }, 60_000);

  it("F11 abort while the steer is queued: agent_end reconciles and SIM reaches the model exactly once", async () => {
    const s = await start();
    s.prompt("[[faux:sim-harness-edit-slow]] edit then sleep");
    const draftDir = path.join(s.agent, "sim/state");
    expect(await waitFor(() => fs.existsSync(draftDir) && s.traces().some((t) => t.ev === "deliver"))).toBe(true);
    await delay(300);
    s.send({ type: "abort" });
    expect(await waitFor(() => s.traces().some((t) => t.ev === "agent_end"))).toBe(true);
    await delay(500);
    s.prompt("[[faux:sim-harness-edit]] edit again");
    expect(await waitFor(() => s.agentEnds() >= 2)).toBe(true);
    await waitFor(() => s.traces().filter((t) => t.ev === "agent_end").length >= 2, 5_000);
    // pi 1.6 persists the queued steer even on abort (design D4 probe), so the
    // second edit must NOT deliver again; had the steer been discarded, the
    // reconcile would have dropped it and the second edit would deliver.
    // Either way the model sees SIM exactly once.
    expect(s.simContexts()).toHaveLength(1);
    const deliveries = s.traces().filter((t) => t.ev === "deliver").length;
    const dropped = s.traces().filter((t) => t.ev === "agent_end").flatMap((t) => t.pendingDropped as string[]);
    expect(deliveries).toBe(1 + dropped.length);
  }, 60_000);

  it("F12 after /reload: no second sim-context, sim still offered", async () => {
    const s = await start();
    s.prompt("[[faux:sim-harness-edit]] edit the skill");
    expect(await waitFor(() => s.agentEnds() >= 1)).toBe(true);
    await waitFor(() => s.simContexts().length === 1, 5_000);
    s.prompt("/sim-test-reload");
    expect(await waitFor(() => s.traces().some((t) => t.ev === "session_start" && t.reason === "reload"))).toBe(true);
    s.prompt("[[faux:sim-harness-edit]] edit again");
    expect(await waitFor(() => s.agentEnds() >= 2)).toBe(true);
    await delay(500);
    expect(s.simContexts()).toHaveLength(1);
    const texts = s.assistantTexts();
    expect(offered(texts[texts.length - 2])).toContain("sim");
    expect(offered(texts[texts.length - 1])).toContain("sim");
  }, 60_000);
});
