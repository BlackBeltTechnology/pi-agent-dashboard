/**
 * The registered plugin on real files: live updates, tiers, and what it never does (test-plan E21–E23, E27, E58, F1).
 * @structural-pin reads the plugin package.json manifest and its server sources: the declared route tiers and the absence of writes are the contract under test
 */
import { chmodSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { registerPluginRouteTiers, routeTier } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import Fastify from "fastify";
import { afterEach, expect, it } from "vitest";
import { editFile, removeTempDirs, ticketFile, ticketFolder } from "../../__tests__/fixtures/tickets.js";
import registerPlugin from "../index.js";
import { sleep, until } from "./harness.js";

const PACKAGE = join(import.meta.dirname, "../../..");
const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"))["pi-dashboard-plugin"];
const shutdowns: (() => void)[] = [];
afterEach(() => {
  for (const shutdown of shutdowns.splice(0)) shutdown();
  removeTempDirs();
});

async function registered(cwd: string) {
  const fastify = Fastify();
  const messages: unknown[] = [];
  const guarded: string[] = [];
  const services: Record<string, unknown> = { "host.knownFolderCwds": () => [cwd] };
  await registerPlugin({
    fastify,
    logger: { info() {}, warn() {}, error() {} },
    consume: (name: string) => services[name],
    networkGuard: async (request: { url: string }) => void guarded.push(request.url),
    broadcastToSubscribers: (message: unknown) => void messages.push(message),
    onShutdown: (fn: () => void) => void shutdowns.push(fn),
  } as unknown as ServerPluginContext);
  const get = async (route: string, query: Record<string, string> = {}) => (await fastify.inject({ url: `/api/plugins/ticket-boardui/${route}`, query: { cwd, ...query } })).json();
  return { get, messages, guarded };
}

it("shows a changed ticket and no more", async () => {
  const cwd = ticketFolder({ tickets: { "T-1": {}, "T-2": {} } });
  const { get, messages, guarded } = await registered(cwd);
  expect((await get("board")).cards).toHaveLength(2);
  expect((await get("header")).liveUpdates).toBe(true);
  // The re-scan that follows the attached watch.
  await sleep(100);
  editFile(ticketFile(cwd, "T-1"), "title: A ticket", "title: A new title");
  await until(() => messages.length > 0);
  expect(messages).toEqual([{ type: "ticket_board_changed", cwd, keys: ["T-1"] }]);
  expect((await get("board", { keys: "T-1" })).cards).toMatchObject([{ key: "T-1", title: "A new title" }]);
  expect(guarded).toHaveLength(3);
});

it("E21, E22: works without tix, runs none that the folder holds, and writes nothing", async () => {
  const cwd = ticketFolder({ tickets: { "T-1": {} } });
  for (const name of ["tix", "tix.cmd"]) {
    writeFileSync(join(cwd, name), "#!/bin/sh\ntouch ran\n");
    chmodSync(join(cwd, name), 0o755);
  }
  const files = () => readdirSync(cwd, { recursive: true, encoding: "utf8" }).sort().map((p) => [p, statSync(join(cwd, p)).mtimeMs]);
  const before = files();
  const env = { ...process.env };
  try {
    process.env.PATH = "";
    process.env.TIX_ROOT = "/elsewhere";
    process.env.TIX_PERSON = "Nobody";
    const { get } = await registered(cwd);
    expect((await get("ticket", { key: "T-1" })).show).toMatchObject({ key: "T-1", description: expect.any(String) });
    for (const route of ["summary", "board", "header"]) await get(route);
  } finally {
    process.env = env;
  }
  expect(files()).toEqual(before);
});

it("E27: the four routes are observe-tier by the manifest", () => {
  registerPluginRouteTiers(manifest.id, manifest.routeTiers);
  for (const route of ["summary", "board", "ticket", "header"]) expect(routeTier("GET", `/api/plugins/ticket-boardui/${route}`), route).toBe("observe");
  expect(readFileSync(join(PACKAGE, "../shared/src/route-tiers.ts"), "utf8")).not.toContain("ticket-boardui");
});

// E23, E58: the server cannot open a ticket file, write one, or start a process, because it imports nothing that does.
it("its server code uses file metadata only and the three read operations", () => {
  const allowed: Record<string, string[]> = {
    "node:fs": ["type Stats", "Stats", "lstatSync", "readdirSync", "watch"],
    "node:fs/promises": ["lstat", "realpath"],
  };
  const dir = join(import.meta.dirname, "..");
  const sources = readdirSync(dir).filter((name) => /\.(ts|mjs)$/.test(name)).map((name) => ({ name, source: readFileSync(join(dir, name), "utf8") }));
  const imports = sources.flatMap(({ name, source }) => [...source.matchAll(/^import (?:type )?(.*?) from "([^"]+)";$/gm)].map(([, names, from]) => ({ name, names, from })));
  expect(imports.filter(({ from }) => from.includes("child_process"))).toEqual([]);
  const files = imports.filter(({ from }) => /^(node:)?fs/.test(from));
  expect(files.length).toBeGreaterThan(1);
  for (const { name, names, from } of files) for (const used of names.replace(/[{}]/g, "").split(",")) expect(allowed[from], `${name}: ${used}`).toContain(used.trim());

  const workers = sources.filter(({ name }) => name.endsWith(".mjs")).map(({ source }) => source).join("\n");
  const operations = [...workers.matchAll(/await tickets\.(\w+)\(/g)].map(([, operation]) => operation);
  expect([...new Set(operations)].sort()).toEqual(["board", "preview", "show"]);
  expect([...workers.matchAll(/openTickets\((.*)\)/g)].map(([, options]) => options)).toEqual(['{ root, mode: "tree" }']);
});
