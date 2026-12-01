/**
 * `/api/browse` with files / hidden / ext: forbidden-subject filtering for non-local callers.
 * See change: add-provider-env-config (test-plan E37).
 */
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerFileRoutes } from "../routes/file-routes.js";

const REMOTE = "192.168.1.5";
let tmp: string;
let home: string;
let app: FastifyInstance;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

async function boot(confineRemote: boolean) {
  app = Fastify({ logger: false });
  registerFileRoutes(app, {
    sessionManager: { listAll: () => [] } as never,
    preferencesStore: { getPinnedDirectories: () => [], getWorkspaces: () => [] } as never,
    networkGuard: async () => undefined,
    browseRootSources: { worktreeRoots: () => [], projectGrants: () => [] },
    browseConfineRemote: confineRemote,
  });
  await app.ready();
}

beforeEach(async () => {
  tmp = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "browse-files-route-")));
  home = path.join(tmp, "home");
  for (const d of [".ssh", ".pi", ".config/gh", ".config/gcloud", "Project"]) {
    await fsp.mkdir(path.join(home, d), { recursive: true });
  }
  await fsp.symlink(path.join(home, ".ssh"), path.join(home, "innocent"));
  await fsp.writeFile(path.join(home, "note.txt"), "");
  process.env.HOME = home;
  process.env.USERPROFILE = home;
});

afterEach(async () => {
  await app.close();
  process.env.HOME = saved.HOME;
  process.env.USERPROFILE = saved.USERPROFILE;
  await fsp.rm(tmp, { recursive: true, force: true });
});

const list = async (qs: string, remote = true) => {
  const res = await app.inject({
    method: "GET",
    url: `/api/browse?${qs}`,
    remoteAddress: remote ? REMOTE : "127.0.0.1",
  });
  return res;
};
const names = (res: { json(): any }) => (res.json().data.entries as { name: string }[]).map((e) => e.name);

describe("E37 non-local forbidden-subject filtering", () => {
  beforeEach(() => boot(false));

  it("hidden=1 drops .ssh, .pi and a symlink into ~/.ssh", async () => {
    const res = await list(`path=${encodeURIComponent(home)}&hidden=1`);
    const n = names(res);
    expect(n).not.toContain(".ssh");
    expect(n).not.toContain(".pi");
    expect(n).not.toContain("innocent");
    expect(n).toContain(".config");
    expect(n).toContain("Project");
  });

  it("files=1 alone also filters", async () => {
    const n = names(await list(`path=${encodeURIComponent(home)}&files=1`));
    expect(n).not.toContain("innocent");
    expect(n).toContain("note.txt");
  });

  it("~/.config/gh is skipped inside .config", async () => {
    const n = names(await list(`path=${encodeURIComponent(path.join(home, ".config"))}&hidden=1`));
    expect(n).toEqual(["gcloud"]);
  });

  it("default non-local listing is unchanged (symlink-to-dir is not listed either way)", async () => {
    const n = names(await list(`path=${encodeURIComponent(home)}`));
    expect(n).toEqual(["Project"]);
  });

  it("local caller sees everything with hidden=1", async () => {
    const n = names(await list(`path=${encodeURIComponent(home)}&hidden=1`, false));
    expect(n).toContain(".ssh");
    expect(n).toContain(".pi");
  });

  it("local default listing still excludes dot entries", async () => {
    expect(names(await list(`path=${encodeURIComponent(home)}`, false))).not.toContain(".ssh");
  });
});

describe("confinement unchanged with new flags", () => {
  beforeEach(() => boot(true));
  it("remote outside the shared roots is 403 with files, hidden and ext", async () => {
    const res = await list(`path=${encodeURIComponent(tmp)}&files=1&hidden=1&ext=json&detect=1`);
    expect(res.statusCode).toBe(403);
  });
});
