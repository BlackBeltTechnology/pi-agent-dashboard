/**
 * Folder home file route: the size cap is enforced on the OPENED handle (`fh.stat()`) and the read itself is
 * bounded, so a file that grows between a path-level stat and the read (TOCTOU) can never be buffered whole.
 * The open handle is faked here (the real guard still decides the path); real-file behaviour is in
 * `folder-home-routes.test.ts`.
 * See change: add-welcome-tutorial (audit item 5).
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFolderHomeRegistry } from "../../lib/folder-home.js";
import { HOME_FILE_MAX_BYTES, registerFolderHomeRoutes } from "../folder-home-routes.js";

const fake = vi.hoisted(() => ({ handle: null as null | Record<string, unknown> }));
vi.mock("../../lib/dashboard-state-guard.js", async (importActual) => {
  const actual = await importActual<typeof import("../../lib/dashboard-state-guard.js")>();
  return {
    ...actual,
    openStateChecked: (...args: Parameters<typeof actual.openStateChecked>) => (fake.handle ? Promise.resolve(fake.handle) : actual.openStateChecked(...args)),
  };
});

const roots: string[] = [];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  fake.handle = null;
  for (const a of apps.splice(0)) await a.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

async function serve(): Promise<{ app: FastifyInstance; id: string }> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "home-size-cap-")));
  roots.push(dir);
  mkdirSync(join(dir, ".pi"), { recursive: true });
  mkdirSync(join(dir, "en"), { recursive: true });
  writeFileSync(join(dir, ".pi", "home.json"), JSON.stringify({ v: 1, entry: "{lang}/index.html", fallback: "en" }));
  writeFileSync(join(dir, "en", "index.html"), "<h1>hi</h1>");
  writeFileSync(join(dir, "en", "a.bin"), "tiny");
  const app = Fastify();
  apps.push(app);
  const registry = createFolderHomeRegistry({ knownCwds: () => [dir] });
  registerFolderHomeRoutes(app, { networkGuard: (async () => {}) as never, registry });
  const res = await app.inject({ method: "GET", url: `/api/folder-home?cwd=${encodeURIComponent(dir)}` });
  return { app, id: res.json().data.dirId as string };
}

/** A handle whose `stat()` says `statSize` and whose reads then yield `actualBytes` in total. */
function handle(statSize: number, actualBytes: number, isFile = true) {
  let served = 0;
  const reads = vi.fn(async (buf: Buffer) => {
    const n = Math.min(buf.length, actualBytes - served);
    buf.fill(0x61, 0, n);
    served += n;
    return { bytesRead: n, buffer: buf };
  });
  return {
    stat: vi.fn(async () => ({ isFile: () => isFile, size: statSize })),
    read: reads,
    readFile: vi.fn(async () => {
      throw new Error("unbounded readFile must not be used");
    }),
    close: vi.fn(async () => undefined),
  };
}

describe("GET /api/home/:dirId/* size cap on the opened handle", () => {
  it("413s from the handle's stat without reading when the opened file is already over the cap", async () => {
    const { app, id } = await serve();
    const h = handle(HOME_FILE_MAX_BYTES + 1, HOME_FILE_MAX_BYTES + 1);
    fake.handle = h;
    const res = await app.inject({ method: "GET", url: `/api/home/${id}/en/a.bin` });
    expect(res.statusCode).toBe(413);
    expect(h.read).not.toHaveBeenCalled();
    expect(h.close).toHaveBeenCalled();
  });

  it("413s when the file grew after the stat (stat said small, the stream is over the cap) and never buffers it whole", async () => {
    const { app, id } = await serve();
    const h = handle(4, HOME_FILE_MAX_BYTES * 3);
    fake.handle = h;
    const res = await app.inject({ method: "GET", url: `/api/home/${id}/en/a.bin` });
    expect(res.statusCode).toBe(413);
    // the read stopped just past the cap, not at the (3x) end of the data
    const bytes = h.read.mock.calls.reduce((n, c) => n + (c[0] as Buffer).length, 0);
    expect(bytes).toBeLessThan(HOME_FILE_MAX_BYTES * 2);
    expect(h.close).toHaveBeenCalled();
  });

  it("serves a file whose bytes equal its stat size", async () => {
    const { app, id } = await serve();
    fake.handle = handle(1000, 1000);
    const res = await app.inject({ method: "GET", url: `/api/home/${id}/en/a.bin` });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.length).toBe(1000);
  });

  it("a non-regular handle is a 404", async () => {
    const { app, id } = await serve();
    fake.handle = handle(0, 0, false);
    expect((await app.inject({ method: "GET", url: `/api/home/${id}/en/a.bin` })).statusCode).toBe(404);
  });
});
