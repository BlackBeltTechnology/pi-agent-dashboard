// Part of the pi-blackhole fork; not upstream code.
/**
 * @structural-pin provenance is a property of the source text itself (headers, NOTICE, FORK.md kept-LOC count, ported test list)
 *
 * Provenance of the pi-blackhole fork (tasks 1.1–1.3; test-plan #E24–#E26).
 *
 * File-scan assertions over `src/blackhole/`: every `.ts` carries one of the
 * three headers, NOTICE names both sources, the kept-LOC total in `FORK.md`
 * matches a re-count, the dropped modules are absent, and the ported share of
 * the upstream kept-module tests is at least 95%. Every upstream path changed since
 * the previous tag has one disposition row (adopt-pi-blackhole-0-6 #E2).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { UPSTREAM_DELTA } from "./upstream-delta.js";
import { UPSTREAM_KEPT_TESTS } from "./upstream-test-list.js";

const BLACKHOLE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE_ROOT = join(BLACKHOLE_ROOT, "..", "..");
const TESTS_DIR = join(BLACKHOLE_ROOT, "__tests__");

const FORKED_HEADER = /^\/\/ Forked from pi-blackhole v0\.6\.0 \S+ \(MIT, © 2026 k0valik\)\.$/;
const PI_VENDORED_HEADER =
  /^\/\/ Copied from @earendil-works\/pi-coding-agent \d+\.\d+\.\d+ \S+ \(MIT\)\.$/;
const NEW_FILE_HEADER = /^\/\/ Part of the pi-blackhole fork; not upstream code\.$/;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules") continue;
      out.push(...walk(full));
    } else if (entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out.sort();
}

const rel = (file: string): string => relative(BLACKHOLE_ROOT, file).split(sep).join("/");
const isTestFile = (file: string): boolean => rel(file).startsWith("__tests__/");
const firstLine = (file: string): string => readFileSync(file, "utf8").split("\n", 1)[0] ?? "";
/** `wc -l` of the file without its header line. */
const locWithoutHeader = (file: string): number =>
  readFileSync(file, "utf8").split("\n").length - 1 - 1;

const allFiles = walk(BLACKHOLE_ROOT);
const forkMd = readFileSync(join(BLACKHOLE_ROOT, "FORK.md"), "utf8");

describe("provenance headers", () => {
  it("every .ts under src/blackhole starts with the forked, pi-vendored or new-file header", () => {
    expect(allFiles.length).toBeGreaterThan(0);
    const bad = allFiles
      .filter((f) => {
        const line = firstLine(f);
        return !(FORKED_HEADER.test(line) || PI_VENDORED_HEADER.test(line) || NEW_FILE_HEADER.test(line));
      })
      .map(rel);
    expect(bad).toEqual([]);
  });

  it("pi-vendored headers appear only under pi-vendor/", () => {
    const bad = allFiles
      .filter((f) => PI_VENDORED_HEADER.test(firstLine(f)) && !rel(f).startsWith("pi-vendor/"))
      .map(rel);
    expect(bad).toEqual([]);
  });

  it("NOTICE names pi-blackhole and pi", () => {
    const notice = readFileSync(join(PACKAGE_ROOT, "NOTICE"), "utf8");
    expect(notice).toContain("pi-blackhole");
    expect(notice).toContain("k0valik");
    expect(notice).toContain("@earendil-works/pi-coding-agent");
  });
});

describe("kept LOC and drop list", () => {
  it("non-test LOC of forked-header files equals the FORK.md kept total", () => {
    const recount = allFiles
      .filter((f) => !isTestFile(f) && FORKED_HEADER.test(firstLine(f)))
      .reduce((sum, f) => sum + locWithoutHeader(f), 0);
    const match = /^Kept total: (\d+)\s*$/m.exec(forkMd);
    expect(match, "FORK.md must contain a line `Kept total: <n>`").not.toBeNull();
    expect(recount).toBe(Number(match?.[1]));
  });

  it("the B2 drop list is absent", () => {
    const present = ["pi-base", "changelog", "om/status-bar.ts", "om/inline-compaction.ts", "core/settings.ts"].filter(
      (p) => existsSync(join(BLACKHOLE_ROOT, p)),
    );
    expect(present).toEqual([]);
  });
});

describe("upstream test port", () => {
  const ported = UPSTREAM_KEPT_TESTS.filter((name) => existsSync(join(TESTS_DIR, name)));
  const missing = UPSTREAM_KEPT_TESTS.filter((name) => !ported.includes(name));

  it("lists 167 upstream kept-module tests", () => {
    expect(UPSTREAM_KEPT_TESTS).toHaveLength(167);
  });

  it("ports at least 95% (>= 159 of 167)", () => {
    expect(ported.length).toBeGreaterThanOrEqual(159);
    expect(ported.length / UPSTREAM_KEPT_TESTS.length).toBeGreaterThanOrEqual(0.95);
  });

  it("lists every missing upstream test in FORK.md with a reason", () => {
    const section = forkMd.split(/^#{2,3} Not ported tests\s*$/m)[1]?.split(/^#{1,3} /m)[0] ?? "";
    const unlisted = missing.filter((name) => {
      const line = section.split("\n").find((l) => l.includes(`\`${name}\``));
      // a table row: | `name` | reason | — the reason cell must be non-trivial.
      const reason = line?.split("|")[2]?.trim() ?? "";
      return reason.length < 10;
    });
    expect(unlisted).toEqual([]);
  });
});

describe("upstream delta", () => {
  const DISPOSITION = /^(adopted|adapted \(.{5,}\)|n\/a \(.{5,}\))$/;

  /** Paths without exactly one table row that ends in a valid disposition. */
  function unaccounted(markdown: string): string[] {
    const section = markdown.split(/^## Upstream delta.*$/m)[1]?.split(/^## /m)[0] ?? "";
    const rows = section.split("\n").map((line) => line.split("|").map((cell) => cell.trim()));
    return UPSTREAM_DELTA.filter((path) => {
      const own = rows.filter((cells) => cells[1] === `\`${path}\``);
      return own.length !== 1 || !DISPOSITION.test(own[0]?.[3] ?? "");
    });
  }

  it("every upstream path changed since the previous tag has one row with a valid disposition", () => {
    expect(new Set(UPSTREAM_DELTA).size).toBe(64);
    expect(unaccounted(forkMd)).toEqual([]);
  });

  it("a removed row or a bare `n/a` is reported by path", () => {
    const target = "src/om/inline-compaction.ts";
    const row = forkMd.split("\n").find((line) => line.startsWith(`| \`${target}\` | modified |`)) as string;
    expect(unaccounted(forkMd.replace(`${row}\n`, ""))).toEqual([target]);
    expect(unaccounted(forkMd.replace(row, `| \`${target}\` | modified | n/a |`))).toEqual([target]);
  });
});
