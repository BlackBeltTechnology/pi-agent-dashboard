/**
 * `POST /api/file/write` with `create:true` and `POST /api/file/delete` — the Agent instructions
 * "Create AGENTS.md" / "Delete file…" surface. Same scope + extension guard as the write endpoint.
 * See change: redesign-settings-ux-and-onboarding (tasks 12.4, 16.4).
 */
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerFileRoutes } from "../routes/file-routes.js";

function makeApp(cwds: string[]): FastifyInstance {
  const app = Fastify({ logger: false });
  registerFileRoutes(app, {
    sessionManager: { listAll: () => cwds.map((cwd) => ({ cwd })) } as any,
    preferencesStore: { getPinnedDirectories: () => [] } as any,
    networkGuard: async () => undefined,
  });
  return app;
}
const post = (app: FastifyInstance, url: string, payload: Record<string, unknown>) => app.inject({ method: "POST", url, payload });

describe("create + delete an instruction file", () => {
  let app: FastifyInstance;
  let cwd: string;
  beforeEach(async () => {
    cwd = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "fcd-cwd-")));
    await fsp.writeFile(path.join(cwd, "AGENTS.md"), "# original\n");
    app = makeApp([cwd]);
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await fsp.rm(cwd, { recursive: true, force: true });
  });

  it("creates a new in-scope AGENTS.md (nested dirs included) and returns its mtime", async () => {
    const target = path.join(cwd, "packages", "server", "AGENTS.md");
    const res = await post(app, "/api/file/write", { cwd, path: target, content: "# server\n", mtime: 0, create: true });
    expect(res.statusCode).toBe(200);
    expect(await fsp.readFile(target, "utf-8")).toBe("# server\n");
    expect(res.json().data.mtime).toBe((await fsp.stat(target)).mtimeMs);
  });

  it("refuses to create over an existing file (409) and leaves it unchanged", async () => {
    const target = path.join(cwd, "AGENTS.md");
    const res = await post(app, "/api/file/write", { cwd, path: target, content: "# clobbered\n", mtime: 0, create: true });
    expect(res.statusCode).toBe(409);
    expect(await fsp.readFile(target, "utf-8")).toBe("# original\n");
  });

  it("refuses to create a non-markdown or out-of-scope file (403)", async () => {
    expect((await post(app, "/api/file/write", { cwd, path: path.join(cwd, "x.txt"), content: "x", mtime: 0, create: true })).statusCode).toBe(403);
    expect((await post(app, "/api/file/write", { cwd, path: "/tmp/outside-fcd.md", content: "x", mtime: 0, create: true })).statusCode).toBe(403);
  });

  it("deletes an in-scope markdown file", async () => {
    const target = path.join(cwd, "AGENTS.md");
    const res = await post(app, "/api/file/delete", { cwd, path: target });
    expect(res.statusCode).toBe(200);
    await expect(fsp.stat(target)).rejects.toThrow();
  });

  it("refuses to delete a non-markdown or out-of-scope file (403) and a missing one (404)", async () => {
    const txt = path.join(cwd, "notes.txt");
    await fsp.writeFile(txt, "keep\n");
    expect((await post(app, "/api/file/delete", { cwd, path: txt })).statusCode).toBe(403);
    expect(await fsp.readFile(txt, "utf-8")).toBe("keep\n");
    expect((await post(app, "/api/file/delete", { cwd, path: "/etc/passwd" })).statusCode).toBe(403);
    expect((await post(app, "/api/file/delete", { cwd, path: path.join(cwd, "gone.md") })).statusCode).toBe(404);
    expect((await post(app, "/api/file/delete", { cwd })).statusCode).toBe(400);
  });
});
