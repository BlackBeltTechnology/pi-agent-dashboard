// Part of the pi-blackhole fork; not upstream code.
/**
 * @structural-pin no private pi internals is a property of the source text itself, so the scan reads the fork sources
 *
 * B9 / test-plan #E22: no private pi internals in the fork. Source scan of the
 * non-test files of `src/blackhole/` outside `pi-vendor/`, then of `pi-vendor/`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PI = "@earendil-works/pi-coding-agent";

function walk(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out.sort();
}

const rel = (f: string): string => relative(ROOT, f).split(sep).join("/");
const inDir = (f: string, d: string): boolean => rel(f).startsWith(`${d}/`);

/** Strip comments so prose mentioning a forbidden name is not a match. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

const nonTest = walk(ROOT).filter((f) => !inDir(f, "__tests__"));
const outsideVendor = nonTest.filter((f) => !inDir(f, "pi-vendor"));
const vendor = nonTest.filter((f) => inDir(f, "pi-vendor"));

const FORBIDDEN: Array<[string, RegExp]> = [
  [`${PI}/dist/`, /@earendil-works\/pi-coding-agent\/dist\//],
  ["pi prepareCompaction import", /import\s*(?:type\s*)?\{[^}]*\bprepareCompaction\b[^}]*\}\s*from\s*["']@earendil-works\/pi-coding-agent["']/],
  ["AgentSession", /\bAgentSession\b/],
  ["prototype.compact", /prototype\.compact\b/],
  ["_emit", /\b_emit\b/],
  ["_disconnectFromAgent", /\b_disconnectFromAgent\b/],
  [".settingsManager", /\.settingsManager\b/],
];

describe("no private pi internals outside pi-vendor/", () => {
  it("scans a non-empty source set", () => {
    expect(outsideVendor.length).toBeGreaterThan(50);
  });

  it.each(FORBIDDEN)("0 matches for %s", (_name, re) => {
    const hits = outsideVendor
      .filter((f) => re.test(stripComments(readFileSync(f, "utf8"))))
      .map(rel);
    expect(hits).toEqual([]);
  });
});

describe("pi-vendor/ imports only root-exported pi symbols", () => {
  it("never imports a pi subpath", () => {
    const hits: string[] = [];
    for (const f of vendor) {
      const src = stripComments(readFileSync(f, "utf8"));
      for (const m of src.matchAll(/from\s*["'](@earendil-works\/pi-[a-z-]+)(\/[^"']*)?["']/g)) {
        if (m[2]) hits.push(`${rel(f)}: ${m[1]}${m[2]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("imports only names exported from the pi package root", async () => {
    const pi = (await import(PI)) as Record<string, unknown>;
    const missing: string[] = [];
    for (const f of vendor) {
      const src = stripComments(readFileSync(f, "utf8"));
      for (const m of src.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*["']@earendil-works\/pi-coding-agent["']/g)) {
        if (m[1]) continue; // type-only imports are erased
        for (const raw of (m[2] ?? "").split(",")) {
          const spec = raw.trim();
          if (!spec || spec.startsWith("type ")) continue;
          const name = spec.split(/\s+as\s+/)[0]?.trim() ?? "";
          if (!(name in pi)) missing.push(`${rel(f)}: ${name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
