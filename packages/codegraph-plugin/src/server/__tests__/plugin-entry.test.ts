// @vitest-environment node
/**
 * Server entry wiring: consumes `host.knownFolderCwds`, mounts both route scopes on ctx.fastify,
 * and reaches the injected driver (never a real codegraph). See change: add-codegraph-code-plane (5.1).
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerWithDriver } from "../index.js";
import { fakeDriver } from "./helpers/fake-driver.js";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

function ctxFor(known: string[] | undefined) {
  const fastify = Fastify();
  cleanups.push(() => fastify.close());
  const consume = vi.fn((key: string) => (key === "host.knownFolderCwds" && known ? () => known : undefined));
  const ctx = { fastify, consume, logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, sessionManager: { listAll: () => [] } } as unknown as ServerPluginContext;
  return { fastify, ctx, consume };
}

describe("codegraph-plugin server entry", () => {
  it("mounts the global binary route and consumes the host seams", async () => {
    const { fastify, ctx, consume } = ctxFor(undefined);
    registerWithDriver(ctx, fakeDriver());
    expect(consume).toHaveBeenCalledWith("host.knownFolderCwds");
    const res = await fastify.inject({ method: "GET", url: "/api/codegraph/binary" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ available: true });
  });

  it("admits a folder from host.knownFolderCwds and refuses an unknown one", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "cg-entry-")));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const { fastify, ctx } = ctxFor([dir]);
    registerWithDriver(ctx, fakeDriver());
    const ok = await fastify.inject({ method: "GET", url: `/api/codegraph/status?cwd=${encodeURIComponent(dir)}` });
    expect(ok.statusCode).toBe(200);
    const other = realpathSync(mkdtempSync(join(tmpdir(), "cg-entry-other-")));
    cleanups.push(() => rmSync(other, { recursive: true, force: true }));
    const denied = await fastify.inject({ method: "GET", url: `/api/codegraph/status?cwd=${encodeURIComponent(other)}` });
    expect(denied.statusCode).toBe(403);
  });
});
