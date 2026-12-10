/**
 * Welcome screenshot routes: request validation, the guard runs first, results pass through as `data`.
 * The capture itself is covered in `welcome/__tests__/shot-refresh.test.ts` (stub runner).
 * See change: add-welcome-tutorial (task 5.8).
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { WELCOME_LOCAL_PROOF_ENV } from "@blackbelt-technology/pi-dashboard-shared/welcome-shots.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetShotRefreshState } from "../../welcome/shot-refresh.js";
import { registerWelcomeShotsRoutes } from "../welcome-shots-routes.js";

const apps: FastifyInstance[] = [];
const roots: string[] = [];
afterEach(async () => {
  while (apps.length) await apps.pop()?.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  resetShotRefreshState();
});

function put(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function build(runner?: string, guard: () => Promise<unknown> = async () => {}, mintLocalProofCode?: () => string) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "welcome-shots-routes-")));
  roots.push(root);
  const dirs = { shippedDir: join(root, "shipped"), welcomeDir: join(root, "welcome") };
  mkdirSync(dirs.welcomeDir, { recursive: true });
  if (runner) put(join(dirs.shippedDir, "capture", "run.mjs"), runner);
  put(join(dirs.shippedDir, "shots", "en", "dark", "a.webp"), "shipped");
  const app = Fastify();
  apps.push(app);
  registerWelcomeShotsRoutes(app, { networkGuard: guard as never, port: () => 4321, dirs, timeoutMs: 10_000, ...(mintLocalProofCode ? { mintLocalProofCode } : {}) });
  return { app, dirs };
}

describe("POST /api/welcome-shots/refresh", () => {
  it("returns the runner's summary under data (language defaults to en)", async () => {
    const { app } = build(`process.stdout.write(JSON.stringify({ ok: true, results: [{ id: "a", mode: "dark", status: "produced" }] }));`);
    const res = await app.inject({ method: "POST", url: "/api/welcome-shots/refresh" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true, data: { ok: true, lang: "en", produced: 1, skipped: 0, failed: 0, failures: [] } });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("explains a missing driver as data (200), not as an HTTP error", async () => {
    const { app } = build(`process.stdout.write(JSON.stringify({ ok: false, code: "no-driver", agentBrowser: false, message: "Playwright is not installed" })); process.exit(3);`);
    const res = await app.inject({ method: "POST", url: "/api/welcome-shots/refresh", payload: { lang: "hu" } });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ ok: false, code: "no-driver" });
  });

  it("mints a fresh single-use local-proof code per refresh and hands it to the runner (not in the reply)", async () => {
    const mint = vi.fn().mockReturnValueOnce("code-one").mockReturnValueOnce("code-two");
    const { app, dirs } = build(
      `import { appendFileSync } from "node:fs"; appendFileSync(process.cwd() + "/proof.txt", "env=" + process.env.${WELCOME_LOCAL_PROOF_ENV} + " argv=" + process.argv.slice(2).join(" ") + "\\n"); process.stdout.write(JSON.stringify({ ok: true, results: [] }));`,
      undefined,
      mint,
    );
    const first = await app.inject({ method: "POST", url: "/api/welcome-shots/refresh" });
    await app.inject({ method: "POST", url: "/api/welcome-shots/refresh" });
    const lines = readFileSync(join(dirs.welcomeDir, "proof.txt"), "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^env=code-one argv=/);
    expect(lines[1]).toMatch(/^env=code-two argv=/);
    expect(lines.join("\n")).not.toMatch(/argv=.*code-/);
    expect(mint).toHaveBeenCalledTimes(2);
    expect(first.body).not.toContain("code-one");
  });

  it("a refused refresh (no runner in this build) mints nothing", async () => {
    const mint = vi.fn(() => "code");
    const { app } = build(undefined, undefined, mint);
    const res = await app.inject({ method: "POST", url: "/api/welcome-shots/refresh" });
    expect(res.json().data).toMatchObject({ ok: false, code: "runner-missing" });
    expect(mint).not.toHaveBeenCalled();
  });

  it("a runner that reports auth-refused is a 200 with a typed code the client turns into a notice", async () => {
    const { app } = build(`process.stdout.write(JSON.stringify({ ok: false, code: "auth-refused", message: "no proof" })); process.exit(4);`);
    const res = await app.inject({ method: "POST", url: "/api/welcome-shots/refresh" });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ ok: false, code: "auth-refused", message: "no proof" });
  });

  it("rejects a language outside the shipped set (never reaches the child)", async () => {
    const { app } = build(`process.stdout.write("{}")`);
    for (const lang of ["fr", "en; rm -rf /", 7, null]) {
      const res = await app.inject({ method: "POST", url: "/api/welcome-shots/refresh", payload: { lang } });
      expect(res.statusCode, String(lang)).toBe(400);
      expect(res.json().success).toBe(false);
    }
  });

  it("runs the network guard first (a refusing guard stops the request)", async () => {
    const run = vi.fn();
    const { app } = build(`process.stdout.write("{}")`, async () => {
      run();
      throw Object.assign(new Error("denied"), { statusCode: 403 });
    });
    const res = await app.inject({ method: "POST", url: "/api/welcome-shots/refresh", payload: { lang: "en" } });
    expect(res.statusCode).toBe(403);
    expect(run).toHaveBeenCalled();
  });
});

describe("POST /api/welcome-shots/reset", () => {
  it("restores the shipped shots", async () => {
    const { app, dirs } = build();
    put(join(dirs.welcomeDir, "shots", "en", "dark", "a.webp"), "refreshed");
    const res = await app.inject({ method: "POST", url: "/api/welcome-shots/reset" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true, data: { ok: true, restored: true, files: 1 } });
  });

  it("runs the network guard first", async () => {
    const { app } = build(undefined, async () => {
      throw Object.assign(new Error("denied"), { statusCode: 401 });
    });
    expect((await app.inject({ method: "POST", url: "/api/welcome-shots/reset" })).statusCode).toBe(401);
  });
});
