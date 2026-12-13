/**
 * Consolidated runtime tiny satellite tests (merged from 4 files).
 */
import { type AuthCheckLike, buildRuntimeCatalogue, type RuntimeCatalogueSource } from "../auth/runtime-provider-catalogue.js";
import { buildRuntimeDoctorCheck, bundledFallbackIntact } from "../runtime-overlay/runtime-doctor.js";
import { buildRuntimeHealth, redactRuntimeHealth } from "../runtime-overlay/runtime-health.js";
import { createStagerDeps } from "../runtime-overlay/runtime-io.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

describe("runtime-doctor", () => {
/** 9.2 Doctor row "Dashboard runtime". See change: electron-runtime-overlay-updates. */

const overlay = { origin: "overlay" as const, id: "0.9.1", version: "0.9.1", updatable: true, source: "npm" as const };

describe("buildRuntimeDoctorCheck", () => {
  it("healthy overlay → ok, reports origin/version/source/pi version", () => {
    const c = buildRuntimeDoctorCheck({ health: overlay, piVersion: "0.86.1", mismatches: [], bundledIntact: true });
    expect(c).toMatchObject({ name: "Dashboard runtime", section: "runtime", status: "ok" });
    expect(c.message).toContain("overlay 0.9.1");
    expect(c.message).toContain("source npm");
    expect(c.message).toContain("pi 0.86.1");
  });

  it("last failure → warning with id + reason in detail", () => {
    const c = buildRuntimeDoctorCheck({
      health: { ...overlay, lastFailure: { id: "0.9.2", reason: "health timeout" } },
      mismatches: [],
      bundledIntact: true,
    });
    expect(c.status).toBe("warning");
    expect(c.detail).toContain("0.9.2: health timeout");
  });

  it("extension_mismatch sessions → warning listing them", () => {
    const c = buildRuntimeDoctorCheck({
      health: overlay,
      mismatches: [{ sessionId: "s1", runtimeId: "0.9.1", expected: "/a", reported: "/b" }],
      bundledIntact: true,
    });
    expect(c.status).toBe("warning");
    expect(c.detail).toContain("extension_mismatch s1");
  });

  it("bundled fallback missing → error", () => {
    const c = buildRuntimeDoctorCheck({ health: overlay, mismatches: [], bundledIntact: false });
    expect(c.status).toBe("error");
    expect(c.detail).toContain("bundled fallback missing");
  });

  it("bundledFallbackIntact: null outside Electron and for devMonorepo; false when the bundle is absent", () => {
    const base = { PI_DASHBOARD_ELECTRON_INSTANCE: "t", PI_DASHBOARD_RESOURCES_PATH: "/nope" };
    expect(bundledFallbackIntact({})).toBeNull();
    expect(bundledFallbackIntact({ ...base, PI_DASHBOARD_RUNTIME_ORIGIN: "devMonorepo" })).toBeNull();
    expect(bundledFallbackIntact({ ...base, PI_DASHBOARD_RUNTIME_ORIGIN: "overlay" })).toBe(false);
  });

  it("bundledIntact null (not Electron) is not an error", () => {
    const c = buildRuntimeDoctorCheck({
      health: { origin: "npmGlobal", id: "npmGlobal", version: "0.9.1", updatable: false },
      mismatches: [],
      bundledIntact: null,
    });
    expect(c.status).toBe("ok");
  });
});
});

describe("runtime-health", () => {
/**
 * /api/health.runtime block (D10). test-plan E20.
 * See change: electron-runtime-overlay-updates.
 */

type Origin = "bundled" | "overlay" | "local" | "devMonorepo" | "npmGlobal";

function envFor(starter: string, origin: Origin): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { DASHBOARD_STARTER: starter };
  if (starter === "Electron" && origin !== "npmGlobal") {
    env.PI_DASHBOARD_RUNTIME_ORIGIN = origin;
    env.PI_DASHBOARD_RUNTIME_ID = origin === "overlay" ? "0.9.1" : origin === "local" ? "local:/r/co" : origin;
  }
  return env;
}

describe("buildRuntimeHealth (E20)", () => {
  const rows: Array<[string, Origin, boolean]> = [];
  for (const starter of ["Electron", "Standalone", "Bridge"])
    for (const origin of ["bundled", "overlay", "local", "devMonorepo", "npmGlobal"] as const)
      for (const withFailure of [true, false]) rows.push([starter, origin, withFailure]);

  it.each(rows)("starter=%s origin=%s lastFailure=%s", (starter, origin, withFailure) => {
    const rt = buildRuntimeHealth({
      env: envFor(starter, origin),
      serverVersion: "0.9.1",
      readRequest: () => ({ source: "npm", channel: "beta", sourceEpoch: "0b6c1f3e-2d4a-4c5b-9e8f-1a2b3c4d5e6f", sourceSeq: 1 }),
      readState: () => (withFailure ? { lastFailure: { id: "0.9.2", reason: "health timeout" } } : {}),
      localSnapshot: () => ({ gitSha: "abc123", dirty: true }),
    });
    const electron = starter === "Electron";
    const effectiveOrigin: Origin = electron && origin !== "npmGlobal" ? origin : "npmGlobal";
    expect(rt.origin).toBe(effectiveOrigin);
    expect(rt.updatable).toBe(electron && effectiveOrigin !== "devMonorepo" && effectiveOrigin !== "npmGlobal");
    expect(rt.version).toBe("0.9.1");
    if (electron) {
      expect(rt.lastFailure).toEqual(withFailure ? { id: "0.9.2", reason: "health timeout" } : undefined);
      expect(rt.source).toBe("npm");
      expect(rt.channel).toBe("beta");
    } else {
      expect(rt.lastFailure).toBeUndefined();
      expect(rt.source).toBeUndefined();
    }
    if (effectiveOrigin === "local") {
      expect(rt).toMatchObject({ id: "local:/r/co", gitSha: "abc123", dirty: true });
    } else {
      expect(rt.gitSha).toBeUndefined();
    }
  });

  it("never throws on unreadable state files", () => {
    const rt = buildRuntimeHealth({
      env: envFor("Electron", "overlay"),
      serverVersion: "0.9.1",
      readRequest: () => {
        throw new Error("EACCES");
      },
      readState: () => {
        throw new Error("EACCES");
      },
    });
    expect(rt).toMatchObject({ origin: "overlay", id: "0.9.1", updatable: true });
  });
});

describe("redactRuntimeHealth (unauthenticated, non-local /api/health callers)", () => {
  it("drops the local path, git identity and failure details; keeps what the UI badge needs", () => {
    const full = buildRuntimeHealth({
      env: {
        DASHBOARD_STARTER: "Electron",
        PI_DASHBOARD_RUNTIME_ORIGIN: "local",
        PI_DASHBOARD_RUNTIME_ID: "local:/Users/me/secret-co",
        PI_DASHBOARD_ELECTRON_INSTANCE: "tok-1",
      },
      serverVersion: "0.9.1",
      readRequest: () => ({ source: "bundled", sourceEpoch: "0b6c1f3e-2d4a-4c5b-9e8f-1a2b3c4d5e6f", sourceSeq: 1 }),
      readState: () => ({ lastFailure: { id: "local:/Users/me/secret-co", reason: "missing_file /Users/me/secret-co/x" } }),
      localSnapshot: () => ({ gitSha: "abc123", dirty: true }),
    });
    expect(full.owner).toBe("tok-1");
    const red = redactRuntimeHealth(full);
    expect(JSON.stringify(red)).not.toContain("/Users/me");
    expect(red).not.toHaveProperty("gitSha");
    expect(red).not.toHaveProperty("dirty");
    expect(red).not.toHaveProperty("lastFailure");
    expect(red).not.toHaveProperty("owner");
    expect(red).toMatchObject({ origin: "local", id: "local", version: "0.9.1", updatable: true });
  });

  it("keeps a version-shaped overlay id", () => {
    const full = buildRuntimeHealth({
      env: { DASHBOARD_STARTER: "Electron", PI_DASHBOARD_RUNTIME_ORIGIN: "overlay", PI_DASHBOARD_RUNTIME_ID: "0.9.1" },
      serverVersion: "0.9.1",
      readRequest: () => null,
      readState: () => ({}),
    });
    expect(redactRuntimeHealth(full).id).toBe("0.9.1");
  });
});
});

describe("runtime-io-extract", () => {
/**
 * GitHub runtime asset extraction must not follow archive links out of the
 * staging dir: `dir -> /outside` then `dir/file` would write outside it.
 * See change: electron-runtime-overlay-updates (security-hardening).
 */

const tmp: string[] = [];
function mk(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "rt-io-"));
  tmp.push(d);
  return d;
}
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tgzOf(src: string, entries: string[]): string {
  const out = path.join(mk(), "a.tgz");
  execFileSync("tar", ["-czf", out, "-C", src, ...entries]);
  return out;
}

describe("runtime asset extraction", () => {
  it("extracts a plain archive", async () => {
    const src = mk();
    fs.mkdirSync(path.join(src, "server"));
    fs.writeFileSync(path.join(src, "server", "cli.ts"), "x");
    const dest = mk();
    await createStagerDeps().extractTgz(tgzOf(src, ["server"]), dest);
    expect(fs.readFileSync(path.join(dest, "server", "cli.ts"), "utf8")).toBe("x");
  });

  it("refuses a symlink member (no write outside the staging dir)", async () => {
    const outside = mk();
    const src = mk();
    fs.symlinkSync(outside, path.join(src, "escape"));
    const dest = mk();
    await expect(createStagerDeps().extractTgz(tgzOf(src, ["escape"]), dest)).rejects.toThrow(/unsafe_archive/);
    expect(fs.existsSync(path.join(dest, "escape"))).toBe(false);
  });

  it("refuses a hard-link member", async () => {
    const src = mk();
    fs.writeFileSync(path.join(src, "a"), "x");
    fs.linkSync(path.join(src, "a"), path.join(src, "b"));
    await expect(createStagerDeps().extractTgz(tgzOf(src, ["a", "b"]), mk())).rejects.toThrow(/unsafe_archive/);
  });
});
});

describe("runtime-provider-catalogue", () => {
/**
 * `buildRuntimeCatalogue` — the fallback `ProviderInfo[]` derived from the
 * server runtime. Test-plan #E3 #E4 #X2.
 * See change: fix-provider-catalogue-first-run (D1).
 */

function source(
  ids: string[],
  check: (id: string) => Promise<AuthCheckLike | undefined>,
): RuntimeCatalogueSource {
  return {
    getProviders: () => ids.map((id) => ({ id, name: id.toUpperCase() })),
    checkAuth: check,
  };
}

const opts = (over: Partial<Parameters<typeof buildRuntimeCatalogue>[1]> = {}) => ({
  customIds: [] as string[],
  authData: {},
  env: {},
  ...over,
});

describe("buildRuntimeCatalogue", () => {
  it("E3: maps checkAuth results to configured/source/authLabel", async () => {
    const results: Record<string, AuthCheckLike | undefined> = {
      a: undefined,
      b: { type: "oauth", source: "OAuth" },
      c: { type: "api_key", source: "stored credential" },
      d: { type: "api_key", source: "DEEPSEEK_API_KEY" },
    };
    const out = await buildRuntimeCatalogue(
      source(["a", "b", "c", "d"], async (id) => results[id]),
      opts({ authData: { c: { type: "api_key", key: "k" } } }),
    );
    const byId = Object.fromEntries(out.map((e) => [e.id, e]));
    expect(byId.a).toMatchObject({ configured: false });
    expect(byId.a.source).toBeUndefined();
    expect(byId.b.configured).toBe(false);
    expect(byId.c).toMatchObject({ configured: true, source: "stored" });
    expect(byId.d).toMatchObject({ configured: true, source: "environment", authLabel: "DEEPSEEK_API_KEY" });
  });

  it("E4: derives envVar only from an env-shaped, set variable name", async () => {
    const cases: Array<[string, string | undefined, Record<string, string>]> = [
      ["OPENAI_API_KEY", "OPENAI_API_KEY", { OPENAI_API_KEY: "x" }],
      ["OPENAI_API_KEY", undefined, {}],
      ["A_KEY, B_KEY", "B_KEY", { B_KEY: "x" }],
      ["AWS access keys", undefined, { "AWS access keys": "x" }],
      ["9KEY", undefined, { "9KEY": "x" }],
      ["", undefined, {}],
    ];
    for (const [label, expected, env] of cases) {
      const [entry] = await buildRuntimeCatalogue(
        source(["p"], async () => ({ type: "api_key", source: label })),
        opts({ env }),
      );
      expect(entry.envVar, `label=${JSON.stringify(label)}`).toBe(expected);
      if (label === "") expect(entry.authLabel).toBeUndefined();
    }
  });

  it("marks custom ids and carries displayName/hasOAuth", async () => {
    const [entry] = await buildRuntimeCatalogue(
      {
        getProviders: () => [{ id: "my-llm", name: "Mine", auth: { oauth: {} } }],
        checkAuth: async () => undefined,
      },
      opts({ customIds: new Set(["my-llm"]) }),
    );
    expect(entry).toMatchObject({ id: "my-llm", displayName: "Mine", hasOAuth: true, custom: true });
  });

  it("X2: a rejecting checkAuth degrades only that row", async () => {
    const out = await buildRuntimeCatalogue(
      source(["deepseek", "groq"], async (id) => {
        if (id === "deepseek") throw new Error("boom");
        return { type: "api_key", source: "GROQ_API_KEY" };
      }),
      opts({ env: { GROQ_API_KEY: "x" } }),
    );
    expect(out).toHaveLength(2);
    expect(out.find((e) => e.id === "deepseek")?.configured).toBe(false);
    expect(out.find((e) => e.id === "groq")).toMatchObject({ configured: true, envVar: "GROQ_API_KEY" });
  });

  it("returns [] for corrupt auth.json without calling checkAuth", async () => {
    let calls = 0;
    const out = await buildRuntimeCatalogue(
      source(["a"], async () => {
        calls += 1;
        return undefined;
      }),
      opts({ authData: null }),
    );
    expect(out).toEqual([]);
    expect(calls).toBe(0);
  });

  it("returns [] when getProviders throws or the source is missing/incomplete", async () => {
    expect(
      await buildRuntimeCatalogue(
        {
          getProviders: () => {
            throw new Error("x");
          },
          checkAuth: async () => undefined,
        },
        opts(),
      ),
    ).toEqual([]);
    expect(await buildRuntimeCatalogue(undefined, opts())).toEqual([]);
    expect(await buildRuntimeCatalogue({ getProviders: () => [{ id: "a" }] } as never, opts())).toEqual([]);
  });
});
});
