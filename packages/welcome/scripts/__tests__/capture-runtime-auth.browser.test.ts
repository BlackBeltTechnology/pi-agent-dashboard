// @vitest-environment node
/**
 * Runtime "Refresh screenshots" against a dashboard that enforces the DEFAULT trust posture
 * (`requireLocalProof: true`): the REAL capture runner (`capture/run.ts`, real Chromium) against a real Fastify
 * app wearing the server's REAL universal network guard hook, REAL local-proof routes (`POST /api/local-proof`
 * mint, `GET /auth/local-proof` redeem -> httpOnly `pi_dash_local` cookie) and the real `needsLocalProof`
 * verdict on `/api/health`. Mirrors the real server's shape: the SPA shell is outside the guard's jurisdiction
 * (served to anyone), its data calls under `/api/` are refused for a bare-loopback caller, so a cookie-less
 * browser renders an "Offline" shell with no anchors (verified against a live default-posture dashboard).
 *
 * Proves: with the single-use local-proof code the runner redeems it ONCE, carries the cookie into every capture
 * context and produces shots; without it (or with a spent / bogus code) it fails FAST with the typed outcome
 * `auth-refused` — no navigation, no per-shot anchor timeouts, never `{ok:true, produced:0}`; strict off (the
 * docker-harness posture) needs no code. Self-skips when no Chromium is installed.
 * See change: add-welcome-tutorial (review finding B1).
 * @structural-pin reads written WebP bytes and HTTP status / outcome codes; no source text is asserted.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { LOCAL_PROOF_REQUIRED } from "@blackbelt-technology/pi-dashboard-shared/local-proof-signal.js";
import { WELCOME_LOCAL_PROOF_ENV } from "@blackbelt-technology/pi-dashboard-shared/welcome-shots.js";
import fastifyCookie from "@fastify/cookie";
import Fastify, { type FastifyInstance } from "fastify";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalTrustContext, LocalProofCodeStore } from "../../../server/src/auth/local-proof";
import { createNetworkGuardHook, needsLocalProof } from "../../../server/src/auth/localhost-guard";
import { registerLocalProofRoutes } from "../../../server/src/routes/local-proof-routes";
import type { CaptureOptions } from "../../capture/capture-core";
import { main, runCapture } from "../../capture/run";
import { TOUR_ANCHORS } from "../../src/tour-anchors";

async function chromiumAvailable(): Promise<boolean> {
  try {
    const b = await chromium.launch();
    await b.close();
    return true;
  } catch {
    return false;
  }
}
const hasChromium = await chromiumAvailable();
const ANCHOR = Date.UTC(2026, 5, 20, 10, 0, 0);
const TOKEN = "welcome-capture-test-token";
/** Setup-free, fixture-free entries: a runtime refresh skips `{project}` routes. */
const ONLY = ["directory-card", "anatomy-mobile"];

/** Shell: always shows the app bar; anchors only once a guarded `/api/` data call succeeds, else "Offline". */
const SHELL = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:14px sans-serif}[data-tour]{min-height:24px;padding:2px 8px}</style></head><body>
<div data-testid="header-app-bar">bar</div><div id="root">Offline</div>
<script>
  const anchors = ${JSON.stringify(TOUR_ANCHORS)};
  fetch("/api/standin/data").then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    document.getElementById("root").innerHTML = anchors.map((a) => '<div data-tour="' + a + '">' + a + "</div>").join("");
  }).catch(() => {});
</script></body></html>`;

let strict = true;
let shellHits = 0;
let app: FastifyInstance;
let baseUrl: string;
let codes: LocalProofCodeStore;
let tmp: string;

beforeAll(async () => {
  if (!hasChromium) return;
  tmp = mkdtempSync(path.join(tmpdir(), "welcome-capture-auth-"));
  const ctx = createLocalTrustContext(TOKEN, () => strict);
  codes = new LocalProofCodeStore();
  app = Fastify();
  await app.register(fastifyCookie);
  app.decorateRequest("isAuthenticated", false);
  registerLocalProofRoutes(app, { codes, ctx });
  app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: [], localToken: TOKEN, localTrust: ctx }));
  // An unmatched-tier `/api/*` route is `operate` (fail closed): refused to a bare-loopback caller under strict.
  app.get("/api/standin/data", async () => ({ ok: true }));
  app.get("/api/plugins", async () => ({ plugins: [{ id: "goal", status: { loaded: true } }] }));
  app.get("/api/health", async (request) => ({ ok: true, ...(needsLocalProof(request, ctx) ? { localProof: LOCAL_PROOF_REQUIRED } : {}) }));
  // The SPA shell + deep links: outside the guard's jurisdiction, served to anyone.
  app.setNotFoundHandler(async (_request, reply) => {
    shellHits += 1;
    return reply.type("text/html").send(SHELL);
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await app?.close();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

const mintCode = (): string => codes.mint();
const opts = (over: Partial<CaptureOptions> & { localProofCode?: string }): CaptureOptions =>
  ({
    baseUrl,
    outDir: path.join(tmp, "shots"),
    langs: ["en"],
    modes: ["light", "dark"],
    only: ONLY,
    project: undefined,
    anchorMs: ANCHOR,
    json: false,
    summaryFile: undefined,
    detect: false,
    ...over,
  }) as CaptureOptions;

describe.skipIf(!hasChromium)("runtime capture against a requireLocalProof dashboard", () => {
  it("the guard really refuses a bare browser: the shell loads but shows no anchors", async () => {
    strict = true;
    const b = await chromium.launch();
    try {
      const page = await (await b.newContext()).newPage();
      await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
      await page.getByTestId("header-app-bar").waitFor({ state: "visible" });
      await page.waitForTimeout(500);
      expect(await page.locator("[data-tour]").count()).toBe(0);
    } finally {
      await b.close();
    }
  }, 60_000);

  it("with the single-use code: redeems once, carries the proof cookie into every context, produces shots", async () => {
    strict = true;
    const outcome = await runCapture(opts({ localProofCode: mintCode() }), () => {}, { anchorTimeoutMs: 3_000 });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.summary.produced).toBeGreaterThan(0);
    expect(outcome.summary.failed).toBe(0);
    expect(existsSync(path.join(tmp, "shots", "en", "light", "directory-card.webp"))).toBe(true);
    expect(existsSync(path.join(tmp, "shots", "en", "dark", "directory-card.webp"))).toBe(true);
  }, 120_000);

  it("the production path: the code arrives through the env var (not argv), the runner's `main` scrubs it, shots are produced", async () => {
    strict = true;
    const summaryFile = path.join(tmp, "summary-env.json");
    process.env[WELCOME_LOCAL_PROOF_ENV] = mintCode();
    try {
      const exit = await main(["--runtime", "--json", "--base", baseUrl, "--out", path.join(tmp, "shots-env"), "--langs", "en", "--only", ONLY.join(","), "--anchor", String(ANCHOR), "--summary", summaryFile]);
      expect(exit).toBe(0);
      // Gone from this process's env before the browser launched (a launched browser would inherit it).
      expect(process.env[WELCOME_LOCAL_PROOF_ENV]).toBeUndefined();
    } finally {
      delete process.env[WELCOME_LOCAL_PROOF_ENV];
    }
    const summary = JSON.parse(readFileSync(summaryFile, "utf8")) as { ok: boolean; produced: number; failed: number };
    expect(summary).toMatchObject({ ok: true, failed: 0 });
    expect(summary.produced).toBeGreaterThan(0);
    expect(existsSync(path.join(tmp, "shots-env", "en", "light", "directory-card.webp"))).toBe(true);
  }, 120_000);

  it("`main` without the env var is auth-refused (exit 4), and a code on argv is NOT a channel", async () => {
    strict = true;
    delete process.env[WELCOME_LOCAL_PROOF_ENV];
    const code = mintCode();
    const exit = await main(["--runtime", "--json", "--base", baseUrl, "--out", path.join(tmp, "shots-argv"), "--langs", "en", "--only", ONLY.join(","), "--anchor", String(ANCHOR), `--local-proof-code=${code}`]);
    expect(exit).toBe(4);
    expect(codes.redeem(code)).toBe(true); // never redeemed by the runner: argv is ignored
  }, 60_000);

  it("without a code: fails fast with auth-refused, never reaches the shell, never {ok:true, produced:0}", async () => {
    strict = true;
    shellHits = 0;
    const outcome = await runCapture(opts({}), () => {}, { anchorTimeoutMs: 3_000 });
    expect(outcome).toMatchObject({ ok: false, code: "auth-refused" });
    if (outcome.ok || outcome.code !== "auth-refused") return;
    expect(outcome.message).toMatch(/local-proof|requireLocalProof/i);
    expect(shellHits).toBe(0);
  }, 60_000);

  it("a spent or bogus code is auth-refused too, and the code never appears in the message", async () => {
    strict = true;
    const spent = mintCode();
    expect(codes.redeem(spent)).toBe(true);
    for (const code of [spent, "bogus-code-value"]) {
      const outcome = await runCapture(opts({ localProofCode: code }), () => {}, { anchorTimeoutMs: 3_000 });
      expect(outcome).toMatchObject({ ok: false, code: "auth-refused" });
      if (!outcome.ok && outcome.code === "auth-refused") expect(outcome.message).not.toContain(code);
    }
  }, 60_000);

  it("strict off (docker-harness posture): no code needed, shots are produced", async () => {
    strict = false;
    const outcome = await runCapture(opts({ outDir: path.join(tmp, "shots-open") }), () => {}, { anchorTimeoutMs: 3_000 });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.summary.produced).toBeGreaterThan(0);
    expect(outcome.summary.failed).toBe(0);
  }, 120_000);
});
