/**
 * Runtime refresh / reset of the welcome shots against a STUB runner (a tiny node script standing in for the
 * bundled `capture/run.mjs`): argument contract, structured outcomes (ok / no-driver / failed / timeout / busy /
 * missing), bounded output, allowlisted child environment, and the atomic reset. Explicit tmp dirs only.
 * See change: add-welcome-tutorial (task 5.8).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isWelcomeLang, refreshWelcomeShots, resetShotRefreshState, resetWelcomeShots } from "../shot-refresh.js";

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
beforeEach(() => resetShotRefreshState());

function tmp(): string {
  const r = realpathSync(mkdtempSync(join(tmpdir(), "shot-refresh-")));
  roots.push(r);
  return r;
}

function put(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** Dirs with a stub runner whose body is `script` (runs as an ES module; gets process.argv). */
function setup(script?: string): { shippedDir: string; welcomeDir: string } {
  const root = tmp();
  const shippedDir = join(root, "shipped");
  const welcomeDir = join(root, "welcome");
  mkdirSync(welcomeDir, { recursive: true });
  mkdirSync(shippedDir, { recursive: true });
  if (script !== undefined) put(join(shippedDir, "capture", "run.mjs"), script);
  return { shippedDir, welcomeDir };
}

const SUMMARY = {
  ok: true,
  results: [
    { id: "a", lang: "hu", mode: "light", status: "produced", file: "x", bytes: 1 },
    { id: "a", lang: "hu", mode: "dark", status: "produced", file: "y", bytes: 1 },
    { id: "b", lang: "hu", mode: "dark", status: "skipped", reason: "requires-plugin", detail: "d" },
    { id: "c", lang: "hu", mode: "dark", status: "failed", error: "Timeout 20000ms exceeded" },
  ],
};

describe("refreshWelcomeShots", () => {
  it("runs the shipped runner and summarises its last stdout line (noise before it is ignored)", async () => {
    const dirs = setup(`process.stdout.write("noise\\n" + JSON.stringify(${JSON.stringify(SUMMARY)}) + "\\n");`);
    const r = await refreshWelcomeShots({ ...dirs, lang: "hu", port: 8123 });
    expect(r).toMatchObject({ ok: true, lang: "hu", produced: 2, skipped: 1, failed: 1 });
    expect(r.ok && r.failures).toEqual([{ id: "c", mode: "dark", error: "Timeout 20000ms exceeded" }]);
  });

  it("passes --runtime --json --port --out <welcome>/shots --langs <lang> (and nothing user-controlled)", async () => {
    const dirs = setup();
    const probe = join(dirs.welcomeDir, "argv.json");
    put(join(dirs.shippedDir, "capture", "run.mjs"), `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(probe)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() })); process.stdout.write(JSON.stringify({ ok: true, results: [] }));`);
    await refreshWelcomeShots({ ...dirs, lang: "zh-CN", port: 4242 });
    const seen = JSON.parse(readFileSync(probe, "utf8")) as { argv: string[]; cwd: string };
    expect(seen.argv).toEqual(["--runtime", "--json", "--port", "4242", "--out", join(dirs.welcomeDir, "shots"), "--langs", "zh-CN"]);
    expect(realpathSync(seen.cwd)).toBe(dirs.welcomeDir);
  });

  it("gives the child an allowlisted environment: no dashboard secrets", async () => {
    process.env.PI_DASHBOARD_TEST_SECRET = "sekret";
    process.env.PW_CHANNEL = "chrome";
    try {
      const dirs = setup();
      const probe = join(dirs.welcomeDir, "env.json");
      put(join(dirs.shippedDir, "capture", "run.mjs"), `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(probe)}, JSON.stringify(Object.keys(process.env))); process.stdout.write(JSON.stringify({ ok: true, results: [] }));`);
      await refreshWelcomeShots({ ...dirs, lang: "en", port: 1 });
      const keys = JSON.parse(readFileSync(probe, "utf8")) as string[];
      expect(keys).not.toContain("PI_DASHBOARD_TEST_SECRET");
      expect(keys).toContain("PW_CHANNEL");
    } finally {
      delete process.env.PI_DASHBOARD_TEST_SECRET;
      delete process.env.PW_CHANNEL;
    }
  });

  it("reports a missing browser driver as a structured result (exit 3), so the UI can explain it", async () => {
    const dirs = setup(`process.stdout.write(JSON.stringify({ ok: false, code: "no-driver", agentBrowser: true, message: "Playwright is not installed" }) + "\\n"); process.exit(3);`);
    expect(await refreshWelcomeShots({ ...dirs, lang: "en", port: 1 })).toEqual({
      ok: false,
      code: "no-driver",
      agentBrowser: true,
      message: "Playwright is not installed",
    });
  });

  it("hands the child the local-proof code as one `--local-proof-code=` arg (never env), absent when none is given", async () => {
    process.env.PI_LOCAL_PROOF_TEST = "x";
    try {
      const dirs = setup();
      const probe = join(dirs.welcomeDir, "proof.json");
      put(join(dirs.shippedDir, "capture", "run.mjs"), `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(probe)}, JSON.stringify({ argv: process.argv.slice(2), env: JSON.stringify(process.env) })); process.stdout.write(JSON.stringify({ ok: true, results: [] }));`);
      // a base64url code may start with `-` / `--`: the `=` form keeps it one argument
      await refreshWelcomeShots({ ...dirs, lang: "en", port: 1, localProofCode: "--Zz9_-code" });
      const seen = JSON.parse(readFileSync(probe, "utf8")) as { argv: string[]; env: string };
      expect(seen.argv.slice(-1)).toEqual(["--local-proof-code=--Zz9_-code"]);
      expect(seen.env).not.toContain("Zz9_-code");
      await refreshWelcomeShots({ ...dirs, lang: "en", port: 1 });
      expect(JSON.parse(readFileSync(probe, "utf8")).argv.join(" ")).not.toContain("local-proof-code");
    } finally {
      delete process.env.PI_LOCAL_PROOF_TEST;
    }
  });

  it("maps the runner's typed `auth-refused` outcome to a result, scrubbing the code from every returned string", async () => {
    const code = "SECRETcode123";
    const dirs = setup(`process.stdout.write(JSON.stringify({ ok: false, code: "auth-refused", message: "refused ${code} by the dashboard" }) + "\\n"); process.exit(4);`);
    const r = await refreshWelcomeShots({ ...dirs, lang: "en", port: 1, localProofCode: code });
    expect(r).toEqual({ ok: false, code: "auth-refused", message: "refused [redacted] by the dashboard" });
  });

  it("never leaks the code through failure lines or the stderr tail", async () => {
    const code = "SECRETcode123";
    const failed = setup(`process.stdout.write(JSON.stringify({ ok: true, results: [{ id: "a", mode: "dark", status: "failed", error: "goto http://x/auth/local-proof?code=${code} failed" }] }));`);
    const r1 = await refreshWelcomeShots({ ...failed, lang: "en", port: 1, localProofCode: code });
    expect(JSON.stringify(r1)).not.toContain(code);
    const crashed = setup(`console.error("bad arg --local-proof-code=${code}"); process.exit(9);`);
    const r2 = await refreshWelcomeShots({ ...crashed, lang: "en", port: 1, localProofCode: code });
    expect(JSON.stringify(r2)).not.toContain(code);
    expect(r2).toMatchObject({ ok: false, code: "failed" });
  });

  it("a crashing runner is a `failed` result with the last stderr line, not an exception", async () => {
    const dirs = setup(`console.error("boom: cannot launch"); process.exit(7);`);
    const r = await refreshWelcomeShots({ ...dirs, lang: "en", port: 1 });
    expect(r).toMatchObject({ ok: false, code: "failed" });
    expect(!r.ok && r.message).toContain("exit 7");
    expect(!r.ok && r.message).toContain("boom: cannot launch");
  });

  it("kills a runner that outlives the timeout", async () => {
    const dirs = setup(`setInterval(() => {}, 1000);`);
    const r = await refreshWelcomeShots({ ...dirs, lang: "en", port: 1, timeoutMs: 300 });
    expect(r).toMatchObject({ ok: false, code: "timeout" });
  });

  it("bounds the child's output: a runaway runner is stopped", async () => {
    const dirs = setup(`const big = "x".repeat(65536); const t = setInterval(() => process.stdout.write(big), 1);`);
    const r = await refreshWelcomeShots({ ...dirs, lang: "en", port: 1, timeoutMs: 20_000 });
    expect(r).toMatchObject({ ok: false, code: "failed" });
    expect(!r.ok && r.message).toContain("runaway");
  });

  it("is single-flight: a second call while one runs is `busy`; the flag clears afterwards", async () => {
    const dirs = setup(`setTimeout(() => process.stdout.write(JSON.stringify({ ok: true, results: [] })), 400);`);
    const first = refreshWelcomeShots({ ...dirs, lang: "en", port: 1 });
    expect(await refreshWelcomeShots({ ...dirs, lang: "en", port: 1 })).toMatchObject({ ok: false, code: "busy" });
    expect(resetWelcomeShots(dirs)).toMatchObject({ ok: false, code: "busy" });
    expect((await first).ok).toBe(true);
    expect((await refreshWelcomeShots({ ...dirs, lang: "en", port: 1 })).ok).toBe(true);
  });

  it("explains a build without a runner, and a dashboard without the tutorial", async () => {
    const noRunner = setup();
    expect(await refreshWelcomeShots({ ...noRunner, lang: "en", port: 1 })).toMatchObject({ ok: false, code: "runner-missing" });
    const dirs = setup(`process.stdout.write("{}")`);
    rmSync(dirs.welcomeDir, { recursive: true });
    expect(await refreshWelcomeShots({ ...dirs, lang: "en", port: 1 })).toMatchObject({ ok: false, code: "not-installed" });
  });

  it("accepts only the shipped languages", () => {
    expect(["en", "hu", "zh-CN"].every(isWelcomeLang)).toBe(true);
    expect(["fr", "", undefined, "../x"].some(isWelcomeLang)).toBe(false);
  });
});

describe("resetWelcomeShots", () => {
  it("replaces the user's shots with the shipped ones (user-only files go)", () => {
    const { shippedDir, welcomeDir } = setup();
    put(join(shippedDir, "shots", "en", "dark", "a.webp"), "shipped-a");
    put(join(shippedDir, "shots", "en", "light", "a.webp"), "shipped-a-light");
    put(join(welcomeDir, "shots", "en", "dark", "a.webp"), "user-refreshed");
    put(join(welcomeDir, "shots", "hu", "dark", "only-mine.webp"), "mine");
    expect(resetWelcomeShots({ shippedDir, welcomeDir })).toEqual({ ok: true, restored: true, files: 2 });
    expect(readFileSync(join(welcomeDir, "shots", "en", "dark", "a.webp"), "utf8")).toBe("shipped-a");
    expect(existsSync(join(welcomeDir, "shots", "hu"))).toBe(false);
    expect(existsSync(join(welcomeDir, `shots.tmp-${process.pid}`))).toBe(false);
    expect(existsSync(join(welcomeDir, `shots.old-${process.pid}`))).toBe(false);
  });

  it("works when the user has no shots yet", () => {
    const { shippedDir, welcomeDir } = setup();
    put(join(shippedDir, "shots", "en", "dark", "a.webp"), "s");
    expect(resetWelcomeShots({ shippedDir, welcomeDir })).toMatchObject({ ok: true, restored: true });
  });

  it("with no shipped shots, removes the user's shots (figures fall back to placeholders)", () => {
    const { shippedDir, welcomeDir } = setup();
    put(join(welcomeDir, "shots", "en", "dark", "a.webp"), "mine");
    expect(resetWelcomeShots({ shippedDir, welcomeDir })).toEqual({ ok: true, restored: false, files: 0 });
    expect(existsSync(join(welcomeDir, "shots"))).toBe(false);
  });

  it("not installed → a result, not an exception", () => {
    const { shippedDir, welcomeDir } = setup();
    rmSync(welcomeDir, { recursive: true });
    expect(resetWelcomeShots({ shippedDir, welcomeDir })).toMatchObject({ ok: false, code: "not-installed" });
  });
});
