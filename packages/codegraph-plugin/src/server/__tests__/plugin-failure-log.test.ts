// @vitest-environment node
/**
 * A failed driver writer is logged exactly once: by the driver's `onFailure` (wired in `registerPlugin`), never again by the
 * job route continuation. Non-driver job errors (`job-failed`) are still logged by the route. See change: codegraph-project-config-wizard.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import type { DriverOptions } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeDriver } from "./helpers/fake-driver.js";

const h = vi.hoisted(() => ({ make: undefined as undefined | ((o: unknown) => unknown) }));
vi.mock("@blackbelt-technology/pi-dashboard-codegraph-driver", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  createDriver: (o: unknown) => h.make?.(o),
}));

import registerPlugin from "../index.js";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

async function run(indexImpl: (o: DriverOptions) => Promise<unknown>) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cg-faillog-")));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const fastify = Fastify();
  cleanups.push(() => fastify.close());
  const error = vi.fn();
  h.make = (o) => fakeDriver({ index: vi.fn(async () => indexImpl(o as DriverOptions)) as never });
  const ctx = {
    fastify,
    consume: (k: string) => (k === "host.knownFolderCwds" ? () => [dir] : undefined),
    logger: { info: vi.fn(), warn: vi.fn(), error },
    sessionManager: { listAll: () => [] },
  } as unknown as ServerPluginContext;
  await registerPlugin(ctx);
  await fastify.inject({ method: "POST", url: `/api/codegraph/index?cwd=${encodeURIComponent(dir)}` });
  await new Promise((r) => setTimeout(r, 20));
  return { error, dir };
}

describe("failed job logging (one log per failure)", () => {
  it("a failed driver writer produces exactly one logger.error call", async () => {
    const { error, dir } = await run(async (o) => {
      // The real driver reports through `onFailure` and returns the same error to the job.
      o.onFailure?.({ type: "failure", at: "now", cwd: "/x", op: "index", code: "exit-nonzero", exitCode: 1, stderr: "boom" });
      return { kind: "error", code: "exit-nonzero", reason: "boom" };
    });
    expect(dir).toBeTruthy();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("a non-driver job error (the job threw) is still logged once by the route", async () => {
    const { error } = await run(async () => {
      throw new Error("kaboom");
    });
    expect(error).toHaveBeenCalledTimes(1);
  });
});
