import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { NOW } from "../../../../tix-api/test-support/fakes.js";
import { World } from "../../../../tix-api/test-support/world.js";
import { start } from "../../../test-support/bin.js";
import { checkAnswer, run, words } from "../../../test-support/run.js";
import { compareVersions, isVersion } from "../update.js";

const HOUR = 3_600_000;
const NOTE = ["note", "T-1", "x", "--json"];
const cacheOf = (world: World): string => join(world.base, "cache", "tix", "latest.json");

function remember(world: World, content: string | object): void {
  mkdirSync(dirname(cacheOf(world)), { recursive: true });
  writeFileSync(cacheOf(world), typeof content === "string" ? content : JSON.stringify(content));
}

/** One run of version 1.4.0 in this process. `asked` counts the background refreshes. */
async function check(world: World, line: string[], env: Record<string, string | undefined> = {}) {
  const asked: (readonly string[])[] = [];
  const ran = await run(world, line, {
    env: { TIX_NO_UPDATE_CHECK: undefined, XDG_CACHE_HOME: join(world.base, "cache"), npm_config_registry: "http://127.0.0.1:9/", ...env },
    exec: { interactive: () => Promise.reject(new Error("no editor")), background: (script, args) => void asked.push([script, ...args]) },
  });
  return { ...ran, asked };
}

it("warns once on stderr about a newer version (E105)", async () => {
  const world = await World.create({ "T-1": {} });
  for (const latest of ["1.5.0", "1.10.0"]) {
    remember(world, { latest, checkedAt: NOW - HOUR });
    for (const line of [NOTE, words("show T-1 --json"), words("show T-9 --json")]) {
      const { code, stderr, asked } = await check(world, line);
      expect([code, asked]).toEqual([line[1] === "T-9" ? 1 : 0, []]);
      expect(stderr).toBe(`warning: tix 1.4.0 is outdated, ${latest} is available; update with \`npm install -g @blackbelt-technology/tix@latest\`\n`);
    }
    expect((await check(world, ["--version"])).stderr).toBe("");
  }
});

it("says nothing when current, or when the file is odd (E105)", async () => {
  const world = await World.create({ "T-1": {} });
  for (const [content, refreshes] of [
    [{ latest: "1.4.0", checkedAt: NOW }, 0],
    [{ latest: "1.3.0", checkedAt: NOW }, 0],
    [{ latest: "1.5.0-rc.1\u001B[31m", checkedAt: NOW }, 1],
    [{ latest: ["1.5.0"], checkedAt: NOW }, 1],
    ["{ torn", 1],
    ["null", 1],
  ] as const) {
    remember(world, content);
    const { code, stderr, asked } = await check(world, words("show T-1 --json"));
    expect([content, code, stderr, asked.length]).toEqual([content, 0, "", refreshes]);
  }
});

it("refreshes a missing or day-old file once, and warns from the old one meanwhile (E105)", async () => {
  const world = await World.create({ "T-1": {} });
  const first = await check(world, NOTE);
  expect([first.stderr, first.asked]).toEqual(["", [[expect.stringMatching(/update-check\.js$/), "http://127.0.0.1:9/", cacheOf(world)]]]);
  expect((await check(world, NOTE)).asked).toEqual([]);
  for (const checkedAt of [NOW - 25 * HOUR, NOW + HOUR]) {
    remember(world, { latest: "1.5.0", checkedAt });
    const old = await check(world, NOTE);
    expect([old.asked.length, old.stderr]).toEqual([1, expect.stringContaining("1.5.0")]);
    expect(JSON.parse(readFileSync(cacheOf(world), "utf8"))).toEqual({ latest: "1.5.0", checkedAt: NOW });
  }
});

it("skips the check in root mode, in CI and on request (E105)", async () => {
  const world = await World.createTree({ "T-1": {} });
  remember(world, { latest: "1.5.0", checkedAt: 0 });
  for (const [line, env] of [
    [["--root", world.root], {}],
    [[`--root=${world.root}`], {}],
    [[], { TIX_ROOT: world.root }],
    [["--root", world.root], { CI: "1" }],
  ] as const) {
    const { stderr, asked } = await check(world, [...words("show T-1"), ...line], env);
    expect([line, stderr, asked]).toEqual([line, "", []]);
  }
  const repo = await World.create({ "T-1": {} });
  remember(repo, { latest: "1.5.0", checkedAt: 0 });
  for (const env of [{ CI: "1" }, { TIX_NO_UPDATE_CHECK: "1" }]) {
    const { stderr, asked } = await check(repo, words("show T-1"), env);
    expect([env, stderr, asked]).toEqual([env, "", []]);
  }
});

it("does without a cache it cannot write", async () => {
  const world = await World.create({ "T-1": {} });
  writeFileSync(join(world.base, "cache"), "a file");
  const { code, stderr, asked } = await check(world, words("show T-1"));
  expect([code, stderr, asked]).toEqual([0, "", []]);
});

it("orders versions as semver does", () => {
  const sorted = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.2.0", "1.10.0", "2.0.0"];
  for (let i = 1; i < sorted.length; i++) {
    expect(compareVersions(sorted[i - 1], sorted[i])).toBeLessThan(0);
    expect(compareVersions(sorted[i], sorted[i - 1])).toBeGreaterThan(0);
  }
  expect(compareVersions("1.0.0+a", "1.0.0+b")).toBe(0);
  for (const text of ["1.0", "v1.0.0", "1.0.0 ", "1.0.0\n", `1.0.0-${"a".repeat(80)}`, 1]) expect(isVersion(text)).toBe(false);
});

// ── real processes ───────────────────────────────────────────────────────────

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

/** A registry on the loopback interface. Without an answer it lets every request hang. */
async function registry(answer?: string): Promise<{ url: string; requests: string[] }> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? "");
    if (answer !== undefined) response.end(answer);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, requests };
}

const real = (world: World, url: string) => start(words("show T-1 --json"), { cwd: world.root, env: { ...world.env(), TIX_NO_UPDATE_CHECK: undefined, CI: undefined, XDG_CACHE_HOME: join(world.base, "cache"), npm_config_registry: url } });

it("asks the registry in the background, and warns from the next command on (E105)", async () => {
  const world = await World.create({ "T-1": {} });
  const { url, requests } = await registry(JSON.stringify({ latest: "99.0.0", next: "100.0.0" }));
  const first = await real(world, url);
  expect([first.code, first.stderr]).toEqual([0, ""]);
  await vi.waitFor(() => expect(JSON.parse(readFileSync(cacheOf(world), "utf8")).latest).toBe("99.0.0"), { timeout: 15_000 });
  expect(requests).toEqual(["/-/package/@blackbelt-technology%2ftix/dist-tags"]);
  const second = await real(world, url);
  expect(checkAnswer(second.stdout, 0).ok).toBe(true);
  expect(second.stderr).toMatch(/^warning: tix \S+ is outdated, 99\.0\.0 is available.*\n$/);
  expect(requests).toHaveLength(1);
});

it("does not wait for a registry that hangs, and stores no odd answer (E105)", async () => {
  const world = await World.create({ "T-1": {} });
  const hanging = await registry();
  const { code, stderr } = await real(world, hanging.url);
  // The request stays open for as long as the server lives, so the command did not wait for it.
  expect([code, stderr]).toEqual([0, ""]);
  await vi.waitFor(() => expect(hanging.requests).toHaveLength(1), { timeout: 15_000 });

  const other = await World.create({ "T-1": {} });
  const odd = await registry(JSON.stringify({ latest: "9.9.9\u001B[2J" }));
  await real(other, odd.url);
  await vi.waitFor(() => expect(odd.requests).toHaveLength(1), { timeout: 15_000 });
  expect(existsSync(cacheOf(other))).toBe(true);
  expect(JSON.parse(readFileSync(cacheOf(other), "utf8"))).not.toHaveProperty("latest");
});
