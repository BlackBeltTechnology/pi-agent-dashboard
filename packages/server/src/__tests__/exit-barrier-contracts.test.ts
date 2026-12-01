/**
 * Static contracts that keep the exit barrier un-bypassable. Pins test-plan
 * #T7 and #T8. See change: settle-server-credential-writes-on-exit.
 *
 * @structural-pin ownership/placement guard: cli.ts is the sole SIGTERM owner and starts the daemon on import, and no stop() harness can observe that the gate closes before flows abort; a second exit-forcing owner or a raw process.exit is a source-level fact
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), "utf8");

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(full));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}
const rel = (f: string) => path.relative(SRC, f).split(path.sep).join("/");

describe("T7: no second exit-forcing signal owner can pre-empt the barrier", () => {
  it("server.ts keeps installHandlers: false for the home rendezvous", () => {
    expect(read("server.ts")).toMatch(/installHandlers:\s*false/);
  });

  it("home-lock-release.ts is imported only by home-rendezvous.ts", () => {
    const importers = sources(SRC)
      .filter((f) => /home-lock-release(\.js)?["']/.test(fs.readFileSync(f, "utf8")))
      .map(rel);
    expect(importers).toEqual(["lifecycle/home-rendezvous.ts"]);
  });

  it('cli.ts is the only `process.on("SIGTERM"` owner outside lifecycle/', () => {
    const owners = sources(SRC)
      .filter((f) => /process\.on\(\s*["']SIGTERM["']/.test(fs.readFileSync(f, "utf8")))
      .map(rel)
      .filter((f) => !f.startsWith("lifecycle/"));
    expect(owners).toEqual(["cli.ts"]);
  });
});

describe("T8: every runtime-phase exit goes through settleThenExit", () => {
  it("system-routes.ts has no process.exit call", () => {
    const code = read("routes/system-routes.ts")
      .split("\n")
      .filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*"))
      .join("\n");
    expect(code).not.toMatch(/process\.exit\(/);
    expect(code.match(/scheduleExit\(/g)?.length).toBe(3);
  });

  it("the signal handler wiring in cli.ts uses createExitSignalHandler, not process.exit", () => {
    const cli = read("cli.ts");
    const start = cli.indexOf("createExitSignalHandler({");
    expect(start).toBeGreaterThan(0);
    expect(cli.slice(start, start + 400)).not.toMatch(/process\.exit\(/);
    expect(cli).toMatch(/process\.on\("SIGTERM", onExitSignal\)/);
    expect(cli).toMatch(/process\.on\("SIGINT", onExitSignal\)/);
  });

  it("server.stop() closes the gate and settles before aborting flows", () => {
    const server = read("server.ts");
    const stop = server.slice(server.indexOf("async stop(opts"));
    const close = stop.indexOf("exitBarrier.closeGate()");
    const settle = stop.indexOf("await exitBarrier.settle()");
    const abort = stop.indexOf("abortAllFlows()");
    expect(close).toBeGreaterThan(0);
    expect(settle).toBeGreaterThan(close);
    expect(abort).toBeGreaterThan(settle);
  });
});
