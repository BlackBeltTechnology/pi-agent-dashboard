/**
 * Folder home marker: validation, dirId issuance, guarded file route.
 * See change: add-welcome-tutorial (tasks 1.1–1.3; folder-home-marker spec).
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isGuardJurisdiction } from "../../auth/localhost-guard.js";
import { createFolderHomeRegistry, readHomeMarker } from "../../lib/folder-home.js";
import { HOME_FILE_MAX_BYTES, homeContentType, registerFolderHomeRoutes } from "../folder-home-routes.js";

const roots: string[] = [];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function tmp(prefix = "folder-home-"): string {
  const r = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  roots.push(r);
  return r;
}

function write(file: string, content: string | Buffer): void {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, content);
}

/** A folder with a valid marker and an English page. */
function homeDir(marker: unknown = { v: 1, entry: "{lang}/index.html", fallback: "en" }): string {
  const dir = tmp();
  write(join(dir, ".pi", "home.json"), typeof marker === "string" ? marker : JSON.stringify(marker));
  write(join(dir, "en", "index.html"), "<h1>hi</h1>");
  return dir;
}

describe("readHomeMarker", () => {
  it("returns none when there is no marker", async () => {
    expect(await readHomeMarker(tmp())).toEqual({ state: "none" });
  });

  it("accepts a valid marker and applies defaults", async () => {
    const dir = homeDir();
    expect(await readHomeMarker(dir)).toEqual({
      state: "ok",
      marker: { v: 1, entry: "{lang}/index.html", fallback: "en", showPrompt: false },
    });
  });

  it("keeps showPrompt and a null fallback", async () => {
    const dir = tmp();
    write(join(dir, ".pi", "home.json"), JSON.stringify({ v: 1, entry: "index.html", showPrompt: true }));
    write(join(dir, "index.html"), "x");
    expect(await readHomeMarker(dir)).toEqual({
      state: "ok",
      marker: { v: 1, entry: "index.html", fallback: null, showPrompt: true },
    });
  });

  it.each([
    ["malformed JSON", "{nope", "malformed-json"],
    ["non-object", "[1]", "bad-shape"],
    ["missing entry", JSON.stringify({ v: 1 }), "bad-shape"],
    ["wrong showPrompt type", JSON.stringify({ v: 1, entry: "a.html", showPrompt: "yes" }), "bad-shape"],
    ["unsupported version", JSON.stringify({ v: 2, entry: "a.html" }), "unsupported-version"],
    ["parent-dir entry", JSON.stringify({ v: 1, entry: "../x/index.html" }), "entry-escapes"],
    ["escape after the placeholder", JSON.stringify({ v: 1, entry: "{lang}/../../x.html" }), "entry-escapes"],
    ["absolute entry", JSON.stringify({ v: 1, entry: "/etc/passwd" }), "entry-escapes"],
    ["backslash entry", JSON.stringify({ v: 1, entry: "a\\b.html" }), "bad-entry"],
    ["dot-directory entry (never served)", JSON.stringify({ v: 1, entry: ".hidden/index.html" }), "bad-entry"],
    ["dot-segment entry (never served)", JSON.stringify({ v: 1, entry: "./index.html" }), "bad-entry"],
    ["dot-file entry (never served)", JSON.stringify({ v: 1, entry: "{lang}/.page.html" }), "bad-entry"],
    ["node_modules entry (never served)", JSON.stringify({ v: 1, entry: "node_modules/x/index.html" }), "bad-entry"],
    ["path-like fallback", JSON.stringify({ v: 1, entry: "{lang}/i.html", fallback: "../en" }), "bad-fallback"],
    ["no entry file on disk", JSON.stringify({ v: 1, entry: "{lang}/missing.html", fallback: "en" }), "entry-missing"],
  ])("rejects %s", async (_name, content, reason) => {
    const dir = tmp();
    write(join(dir, ".pi", "home.json"), content);
    write(join(dir, "en", "index.html"), "x");
    expect(await readHomeMarker(dir)).toEqual({ state: "invalid", reason });
  });

  it("rejects an entry that is a symlink out of the directory", async () => {
    const outside = tmp("folder-home-outside-");
    write(join(outside, "index.html"), "secret");
    const dir = tmp();
    write(join(dir, ".pi", "home.json"), JSON.stringify({ v: 1, entry: "{lang}/index.html", fallback: "en" }));
    symlinkSync(outside, join(dir, "en"));
    expect(await readHomeMarker(dir)).toEqual({ state: "invalid", reason: "entry-escapes" });
  });

  it("rejects a marker file that is a symlink out of the directory", async () => {
    const outside = tmp("folder-home-outside-");
    write(join(outside, "home.json"), JSON.stringify({ v: 1, entry: "en/index.html" }));
    const dir = tmp();
    mkdirSync(join(dir, ".pi"));
    symlinkSync(join(outside, "home.json"), join(dir, ".pi", "home.json"));
    write(join(dir, "en", "index.html"), "x");
    expect(await readHomeMarker(dir)).toEqual({ state: "invalid", reason: "marker-escapes" });
  });

  it("rejects an oversized marker", async () => {
    const dir = tmp();
    write(join(dir, ".pi", "home.json"), JSON.stringify({ v: 1, entry: "a.html", pad: "x".repeat(9000) }));
    expect(await readHomeMarker(dir)).toEqual({ state: "invalid", reason: "too-large" });
  });
});

describe("registry", () => {
  it("refuses an unknown cwd", async () => {
    const dir = homeDir();
    const reg = createFolderHomeRegistry({ knownCwds: () => [] });
    expect(await reg.lookup(dir)).toBeNull();
  });

  it("issues a stable opaque dirId for a known cwd, with no path in it", async () => {
    const dir = homeDir();
    const reg = createFolderHomeRegistry({ knownCwds: () => [dir] });
    const a = await reg.lookup(dir);
    const b = await reg.lookup(dir);
    expect(a).toMatchObject({ state: "ok", firstParty: false });
    expect(a).toEqual(b);
    const id = (a as { dirId: string }).dirId;
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(id).not.toContain(dir);
    expect((await reg.resolveDir(id))?.cwd).toBe(dir);
  });

  it("does not resolve an id after the folder is no longer known, or for a random id", async () => {
    const dir = homeDir();
    let known = [dir];
    const reg = createFolderHomeRegistry({ knownCwds: () => known });
    const id = ((await reg.lookup(dir)) as { dirId: string }).dirId;
    expect(await reg.resolveDir("AAAAAAAAAAAAAAAAAAAAAA")).toBeNull();
    known = [];
    expect(await reg.resolveDir(id)).toBeNull();
  });

  it("does not resolve an id once the marker went invalid", async () => {
    const dir = homeDir();
    const reg = createFolderHomeRegistry({ knownCwds: () => [dir] });
    const id = ((await reg.lookup(dir)) as { dirId: string }).dirId;
    write(join(dir, ".pi", "home.json"), "{broken");
    expect(await reg.resolveDir(id)).toBeNull();
  });

  it("reports the first-party flag from the injected tier", async () => {
    const dir = homeDir();
    const reg = createFolderHomeRegistry({ knownCwds: () => [dir], isFirstParty: (c) => c === dir });
    expect(await reg.lookup(dir)).toMatchObject({ firstParty: true });
  });

  it("logs a rejection once per (dir, reason)", async () => {
    const dir = homeDir("{broken");
    const onReject = vi.fn();
    const reg = createFolderHomeRegistry({ knownCwds: () => [dir], onReject });
    await reg.lookup(dir);
    await reg.lookup(dir);
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(onReject).toHaveBeenCalledWith(dir, "malformed-json");
    write(join(dir, ".pi", "home.json"), JSON.stringify({ v: 1, entry: "../x" }));
    await reg.lookup(dir);
    expect(onReject).toHaveBeenCalledTimes(2);
  });
});

function build(known: string[], extra: { guard?: () => Promise<unknown>; isWelcomeDir?: (c: string) => boolean } = {}) {
  const app = Fastify();
  apps.push(app);
  const registry = createFolderHomeRegistry({ knownCwds: () => known });
  registerFolderHomeRoutes(app, {
    networkGuard: (extra.guard ?? (async () => {})) as never,
    registry,
    ...(extra.isWelcomeDir ? { isWelcomeDir: extra.isWelcomeDir } : {}),
  });
  return app;
}

async function dirIdOf(app: FastifyInstance, cwd: string): Promise<string> {
  const res = await app.inject({ method: "GET", url: `/api/folder-home?cwd=${encodeURIComponent(cwd)}` });
  return res.json().data.dirId as string;
}

describe("GET /api/folder-home", () => {
  it("returns the validated marker with a dirId", async () => {
    const dir = homeDir();
    const app = build([dir]);
    const res = await app.inject({ method: "GET", url: `/api/folder-home?cwd=${encodeURIComponent(dir)}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      success: true,
      data: { state: "ok", marker: { v: 1, entry: "{lang}/index.html", fallback: "en", showPrompt: false }, firstParty: false },
    });
    expect(res.json().data.dirId).toEqual(expect.any(String));
  });

  it("reports none / invalid without failing", async () => {
    const plain = tmp();
    const bad = homeDir("{broken");
    const app = build([plain, bad]);
    const none = await app.inject({ method: "GET", url: `/api/folder-home?cwd=${encodeURIComponent(plain)}` });
    expect(none.json()).toEqual({ success: true, data: { state: "none" } });
    const inv = await app.inject({ method: "GET", url: `/api/folder-home?cwd=${encodeURIComponent(bad)}` });
    expect(inv.json()).toEqual({ success: true, data: { state: "invalid", reason: "malformed-json" } });
  });

  it("refuses an unknown cwd (403) and a bad cwd (400)", async () => {
    const dir = homeDir();
    const app = build([]);
    expect((await app.inject({ method: "GET", url: `/api/folder-home?cwd=${encodeURIComponent(dir)}` })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/api/folder-home?cwd=relative" })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/api/folder-home" })).statusCode).toBe(400);
  });
});

describe("GET /api/home/:dirId/*", () => {
  it("serves a file with an HTML content type, the sandbox CSP, and no CORS allowance", async () => {
    const dir = homeDir();
    const app = build([dir]);
    const id = await dirIdOf(app, dir);
    const res = await app.inject({ method: "GET", url: `/api/home/${id}/en/index.html`, headers: { origin: "null" } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("<h1>hi</h1>");
    expect(res.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(res.headers["content-security-policy"]).toMatch(/^sandbox/);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers HEAD and refuses other methods", async () => {
    const dir = homeDir();
    const app = build([dir]);
    const id = await dirIdOf(app, dir);
    const head = await app.inject({ method: "HEAD", url: `/api/home/${id}/en/index.html` });
    expect(head.statusCode).toBe(200);
    expect(head.body).toBe("");
    for (const method of ["POST", "PUT", "DELETE", "PATCH"] as const) {
      const res = await app.inject({ method, url: `/api/home/${id}/en/index.html`, payload: "x" });
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(res.body).not.toContain("<h1>");
    }
  });

  it.each([
    ["en/page.html", "text/html; charset=utf-8"],
    ["en/a.js", "text/javascript; charset=utf-8"],
    ["en/a.css", "text/css; charset=utf-8"],
    ["en/a.json", "application/json; charset=utf-8"],
    ["shots/en/light/x.webp", "image/webp"],
    ["shots/a.png", "image/png"],
    ["en/f.woff2", "font/woff2"],
    ["en/blob.bin", "application/octet-stream"],
  ])("types %s as %s", async (name, type) => {
    const dir = homeDir();
    write(join(dir, name), "data");
    const app = build([dir]);
    const id = await dirIdOf(app, dir);
    const res = await app.inject({ method: "GET", url: `/api/home/${id}/${name}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe(type);
    expect(homeContentType(`.${name.split(".").pop()}`)).toBe(type);
  });

  it("404s an unknown dirId", async () => {
    const dir = homeDir();
    const app = build([dir]);
    const res = await app.inject({ method: "GET", url: "/api/home/AAAAAAAAAAAAAAAAAAAAAA/en/index.html" });
    expect(res.statusCode).toBe(404);
  });

  it.each([
    ["../../etc/passwd"],
    ["%2e%2e/%2e%2e/etc/passwd"],
    ["%2e%2e%2f%2e%2e%2fetc%2fpasswd"],
    ["en/%2e%2e/%2e%2e/secret.txt"],
    ["en/..%2f..%2fsecret.txt"],
    ["en%5c..%5csecret.txt"],
    ["en/index.html%00.png"],
  ])("never serves a file outside the directory via %s", async (evil) => {
    const dir = homeDir();
    write(join(dir, "..", "secret.txt"), "TOP-SECRET");
    const app = build([dir]);
    const id = await dirIdOf(app, dir);
    const res = await app.inject({ method: "GET", url: `/api/home/${id}/${evil}` });
    expect(res.body).not.toContain("TOP-SECRET");
    expect(res.body).not.toContain("root:");
    expect(res.statusCode).not.toBe(200);
    rmSync(join(dir, "..", "secret.txt"), { force: true });
  });

  it("denies a symlink that points outside the directory", async () => {
    const outside = tmp("folder-home-outside-");
    write(join(outside, "secret.txt"), "TOP-SECRET");
    const dir = homeDir();
    symlinkSync(join(outside, "secret.txt"), join(dir, "en", "leak.txt"));
    symlinkSync(outside, join(dir, "en", "leakdir"));
    const app = build([dir]);
    const id = await dirIdOf(app, dir);
    for (const p of ["en/leak.txt", "en/leakdir/secret.txt"]) {
      const res = await app.inject({ method: "GET", url: `/api/home/${id}/${p}` });
      expect(res.statusCode).toBe(404);
      expect(res.body).not.toContain("TOP-SECRET");
    }
  });

  it("serves a symlink that stays inside the directory", async () => {
    const dir = homeDir();
    symlinkSync(join(dir, "en", "index.html"), join(dir, "en", "alias.html"));
    const app = build([dir]);
    const id = await dirIdOf(app, dir);
    const res = await app.inject({ method: "GET", url: `/api/home/${id}/en/alias.html` });
    expect(res.statusCode).toBe(200);
  });

  it("404s a missing file, a directory, and an oversized file", async () => {
    const dir = homeDir();
    write(join(dir, "en", "big.bin"), Buffer.alloc(HOME_FILE_MAX_BYTES + 1));
    const app = build([dir]);
    const id = await dirIdOf(app, dir);
    expect((await app.inject({ method: "GET", url: `/api/home/${id}/nope.html` })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/api/home/${id}/en` })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/api/home/${id}/en/big.bin` })).statusCode).toBe(413);
  });

  describe("asset confinement (secrets-shaped paths and files outside the entry subtree)", () => {
    const secretDir = (): string => {
      const dir = homeDir();
      write(join(dir, ".env"), "TOP-SECRET-ENV");
      write(join(dir, ".git", "config"), "TOP-SECRET-GIT");
      write(join(dir, ".npmrc"), "TOP-SECRET-NPM");
      write(join(dir, "node_modules", "x", "index.js"), "TOP-SECRET-NM");
      write(join(dir, "package.json"), "TOP-SECRET-PKG");
      write(join(dir, "src", "secret.ts"), "TOP-SECRET-SRC");
      write(join(dir, "en", ".hidden"), "TOP-SECRET-HID");
      write(join(dir, "en", ".dot", "a.txt"), "TOP-SECRET-DOTDIR");
      write(join(dir, "shots", "en", "light", "x.webp"), "webp-bytes");
      write(join(dir, "en", "chunks", "a.js"), "js-bytes");
      return dir;
    };

    it.each([
      [".env"],
      [".git/config"],
      [".npmrc"],
      [".pi/home.json"],
      ["node_modules/x/index.js"],
      ["package.json"],
      ["src/secret.ts"],
      ["en/.hidden"],
      ["en/.dot/a.txt"],
      ["%2eenv"],
    ])("404s %s", async (p) => {
      const dir = secretDir();
      const app = build([dir]);
      const id = await dirIdOf(app, dir);
      const res = await app.inject({ method: "GET", url: `/api/home/${id}/${p}` });
      expect(res.statusCode).toBe(404);
      expect(res.body).not.toContain("TOP-SECRET");
    });

    it.each([["shots/en/light/x.webp", "webp-bytes"], ["en/chunks/a.js", "js-bytes"], ["en/index.html", "<h1>hi</h1>"]])("still serves %s", async (p, body) => {
      const dir = secretDir();
      const app = build([dir]);
      const id = await dirIdOf(app, dir);
      const res = await app.inject({ method: "GET", url: `/api/home/${id}/${p}` });
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe(body);
    });
  });

  it("runs the network guard first on both routes (unauthenticated tunnel request is denied)", async () => {
    const dir = homeDir();
    const guard = vi.fn(async (_req: unknown, reply: { code(n: number): { send(b: unknown): unknown } }) => {
      return reply.code(403).send({ error: "denied" });
    });
    const app = build([dir], { guard: guard as never });
    const a = await app.inject({ method: "GET", url: `/api/folder-home?cwd=${encodeURIComponent(dir)}` });
    const b = await app.inject({ method: "GET", url: "/api/home/AAAAAAAAAAAAAAAAAAAAAA/en/index.html" });
    expect([a.statusCode, b.statusCode]).toEqual([403, 403]);
    expect(guard).toHaveBeenCalledTimes(2);
  });

  it("lives inside the network guard's jurisdiction", () => {
    expect(isGuardJurisdiction("/api/home/abc/en/index.html")).toBe(true);
    expect(isGuardJurisdiction("/api/folder-home")).toBe(true);
  });
});
