/**
 * Settings routes (test-plan #E51-#E59, #X2, #X3): GET/PUT via fastify `inject` against a temp config file.
 * See change: add-context-manager-skill-search (tasks 9.3-9.13).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { PiResourcesResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PINNED } from "../../shared/skills-settings.js";
import { ROUTE, type RouteDeps, registerRoutes } from "../index.js";

let dir: string;
let file: string;
let app: FastifyInstance;
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const allow: RouteDeps["networkGuard"] = async () => {};

async function boot(extra: Partial<RouteDeps> = {}): Promise<void> {
  app = Fastify();
  await registerRoutes(app, { logger, networkGuard: allow, filePath: () => file, env: {}, ...extra });
  await app.ready();
}
const put = (body: unknown) => app.inject({ method: "PUT", url: ROUTE, payload: body as object });
const get = () => app.inject({ method: "GET", url: ROUTE });
const writeFile = (text: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const readJson = (): unknown => JSON.parse(fs.readFileSync(file, "utf8"));

beforeEach(() => {
  vi.clearAllMocks();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sss-routes-"));
  file = path.join(dir, "dashboard", "context_manager.json");
});
afterEach(async () => {
  await app?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("PUT", () => {
  it("keeps every other key and adds skills (E51)", async () => {
    await boot();
    writeFile(JSON.stringify({ enabled: false, git: { searchWaitMs: 40 } }));
    expect((await put({ enabled: true })).statusCode).toBe(200);
    expect(readJson()).toEqual({ enabled: false, git: { searchWaitMs: 40 }, skills: { enabled: true } });
  });

  it("creates the file holding only skills (E52)", async () => {
    await boot();
    expect((await put({ enabled: true })).statusCode).toBe(200);
    expect(readJson()).toEqual({ skills: { enabled: true } });
  });

  it("refuses a corrupt file with 409 naming it, leaving the bytes; GET shows defaults with corrupt (E53)", async () => {
    await boot();
    writeFile('{"enabled": tru');
    const res = await put({ enabled: true });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "conflict", file });
    expect(fs.readFileSync(file, "utf8")).toBe('{"enabled": tru');
    const g = await get();
    expect(g.statusCode).toBe(200);
    expect(g.json()).toMatchObject({ corrupt: true, enabled: false, hint: true, pinned: [...DEFAULT_PINNED] });
  });

  it.each([{ path: "/etc/x", enabled: true }, { cwd: "/tmp", enabled: true }])("rejects a body with a path or cwd field and writes nothing (E54) %j", async (body) => {
    await boot();
    const res = await put(body);
    expect(res.statusCode).toBe(400);
    expect(res.json().errors.map((e: { key: string }) => e.key)).toContain(Object.keys(body)[0]);
    expect(fs.existsSync(file)).toBe(false);
  });

  const n64 = "a".repeat(64);
  const fifty = Array.from({ length: 50 }, (_, i) => `skill-${i}`);
  it.each([
    ["64-char name", { pinned: [n64] }, 200],
    ["50 entries", { pinned: fifty }, 200],
    ["65-char name", { pinned: [`${n64}a`] }, 400],
    ["path traversal", { pinned: ["ok-name", "../etc/passwd"] }, 400],
    ["double hyphen", { pinned: ["a--b"] }, 400],
    ["leading hyphen", { pinned: ["-a"] }, 400],
    ["trailing hyphen", { pinned: ["a-"] }, 400],
    ["uppercase", { pinned: ["A"] }, 400],
    ["duplicate", { pinned: ["a", "a"] }, 400],
    ["51 entries", { pinned: [...fifty, "extra"] }, 400],
    ["non-boolean enabled", { enabled: "yes" }, 400],
  ])("validates %s (E55)", async (_label, body, status) => {
    await boot();
    writeFile(JSON.stringify({ skills: { hint: false } }));
    const before = fs.readFileSync(file, "utf8");
    const res = await put(body);
    expect(res.statusCode).toBe(status);
    if (status === 400) {
      const keys = Object.keys(body);
      expect(res.json().errors.map((e: { key: string }) => e.key)).toEqual(expect.arrayContaining([keys[0]]));
      expect(fs.readFileSync(file, "utf8")).toBe(before);
    }
  });

  it("removes an omitted key, restoring its default (E56)", async () => {
    await boot();
    writeFile(JSON.stringify({ skills: { pinned: ["a"] } }));
    expect((await put({ enabled: true })).statusCode).toBe(200);
    expect((readJson() as { skills: Record<string, unknown> }).skills).not.toHaveProperty("pinned");
  });

  it("refuses a non-loopback client without authorisation and writes nothing (E57)", async () => {
    await boot({
      networkGuard: async (_req, reply) => {
        reply.code(403).send({ error: "forbidden" });
      },
    });
    const res = await put({ enabled: true });
    expect(res.statusCode).toBe(403);
    expect(fs.existsSync(file)).toBe(false);
    expect((await get()).statusCode).toBe(403);
  });

  it("two concurrent PUTs leave one complete body and no temp file (X3)", async () => {
    await boot();
    const a = { pinned: ["alpha-one"] };
    const b = { pinned: ["beta-two", "beta-three"] };
    const [ra, rb] = await Promise.all([put(a), put(b)]);
    expect([ra.statusCode, rb.statusCode]).toEqual([200, 200]);
    const skills = (readJson() as { skills: unknown }).skills;
    expect([a, b]).toContainEqual(skills);
    expect(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });
});

const resources = (): PiResourcesResult =>
  ({
    global: { skills: [{ name: "web-scraper", description: "scrape", filePath: "/g/web-scraper/SKILL.md", type: "skill", enabled: true }, { name: "Bad_Name", description: "bad", filePath: "/g/bad/SKILL.md", type: "skill", enabled: true }] },
    local: { skills: [{ name: "release-cut", description: "cut", filePath: "/p/release-cut/SKILL.md", type: "skill", enabled: true }] },
    packages: [
      { name: "pkg-user", scope: "user", resources: { skills: [{ name: "browser", description: "drive a browser", filePath: "/u/browser/SKILL.md", type: "skill", enabled: true }] } },
      { name: "pkg-local", scope: "local", resources: { skills: [{ name: "local-only", description: "x", filePath: "/l/SKILL.md", type: "skill", enabled: true }] } },
    ],
  }) as unknown as PiResourcesResult;

describe("GET", () => {
  it("offers global-scope skills, flags invalid names, never project skills (E58)", async () => {
    await boot({ getPiResources: async () => resources(), isPiExtensionInstalled: async () => true });
    const body = (await get()).json();
    const names = body.picker.skills.map((s: { name: string }) => s.name);
    expect(names).toEqual(expect.arrayContaining(["web-scraper", "browser", "Bad_Name"]));
    expect(names).not.toContain("release-cut");
    expect(names).not.toContain("local-only");
    const bad = body.picker.skills.find((s: { name: string }) => s.name === "Bad_Name");
    expect(bad).toMatchObject({ valid: false, reason: "invalid_characters" });
    expect(body.picker.scanFailed).toBe(false);
    expect(body.contextManagerInstalled).toBe(true);
  });

  it("reports the server env override and its value (E59)", async () => {
    await boot({ env: { PI_CONTEXT_MANAGER_SKILLS: "0" } });
    expect((await get()).json().envOverride).toEqual({ set: true, value: "0" });
  });

  it("degrades to null install state and an empty picker when host functions are absent or reject (X2)", async () => {
    await boot();
    const absent = (await get()).json();
    expect(absent.contextManagerInstalled).toBeNull();
    expect(absent.picker).toEqual({ skills: [], scanFailed: true });
    await app.close();
    await boot({
      isPiExtensionInstalled: async () => {
        throw new Error("boom");
      },
      getPiResources: async () => {
        throw new Error("boom");
      },
    });
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ contextManagerInstalled: null, picker: { skills: [], scanFailed: true } });
  });

  it("reports DEFAULT flags and the built-in pinned list for an empty file", async () => {
    await boot();
    const b = (await get()).json();
    expect(b).toMatchObject({ exists: false, corrupt: false, enabled: false, hint: true, pinned: [...DEFAULT_PINNED], isDefault: { enabled: true, pinned: true, hint: true } });
    expect(fs.existsSync(file)).toBe(false); // a read creates nothing
  });
});
