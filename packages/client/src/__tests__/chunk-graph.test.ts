/**
 * Build guard on the emitted chunks: no import cycle between them (a chunk that runs before its dependency leaves a
 * blank page) and exactly one copy of React (two copies break every hook). Rolldown reports neither.
 *
 * Reads files only, on purpose: with no local import this test runs on every pull request, whatever it changes.
 * Build-conditional: the real build is checked when `dist/` exists (CI builds first).
 *
 * See change: upgrade-build-toolchain (design D4, test-plan #E1, #E10).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Chunks = Record<string, string>;

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dist");
const hasBuild = existsSync(path.join(distDir, "assets"));

function readChunks(dir: string): Chunks {
  const files = readdirSync(path.join(distDir, dir)).filter((f) => f.endsWith(".js"));
  return Object.fromEntries(files.map((f) => [f, readFileSync(path.join(distDir, dir, f), "utf8")]));
}

/** Static imports only: `import"./x.js"` / `from"./x.js"`. A dynamic `import("./x.js")` runs later and is no cycle. */
function staticImports(chunks: Chunks, file: string): string[] {
  const found = [...chunks[file].matchAll(/(?:\bimport|\bfrom)\s*["']\.\/([^"']+\.js)["']/g)].map((m) => m[1]);
  return [...new Set(found)].filter((f) => f in chunks);
}

/** Every chunk reachable from `start` through static imports (`start` itself only when a cycle leads back to it). */
function reachable(chunks: Chunks, start: string): Set<string> {
  const seen = new Set<string>();
  const queue = staticImports(chunks, start);
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...staticImports(chunks, file));
  }
  return seen;
}

/** Groups of chunks that import each other, each group sorted. */
function findCycles(chunks: Chunks): string[][] {
  const reach = new Map(Object.keys(chunks).map((f) => [f, reachable(chunks, f)]));
  const cycles = new Map<string, string[]>();
  for (const [file, seen] of reach) {
    if (!seen.has(file)) continue;
    const members = [...seen].filter((other) => reach.get(other)?.has(file)).sort();
    cycles.set(members.join(), members);
  }
  return [...cycles.values()];
}

/** Only React's core file has this text; `react-dom` and the JSX runtime do not. */
const REACT_CORE_MARKER = "takes an object of state variables";
const countReact = (chunks: Chunks): number =>
  Object.values(chunks).reduce((n, code) => n + code.split(REACT_CORE_MARKER).length - 1, 0);

describe("chunk import cycles (#E1)", () => {
  it.skipIf(!hasBuild)("the client build has none", () => {
    const chunks = readChunks("assets");
    expect(Object.keys(chunks).length).toBeGreaterThan(1);
    expect(findCycles(chunks)).toEqual([]);
  });

  it.each<[string, Chunks, string[][]]>([
    ["two chunks", { "a.js": 'import{x}from"./b.js";', "b.js": 'import"./a.js";', "c.js": 'import"./a.js";' }, [["a.js", "b.js"]]],
    ["three chunks", { "a.js": 'import"./b.js";', "b.js": 'export*from"./c.js";', "c.js": 'import{y}from"./a.js";' }, [["a.js", "b.js", "c.js"]]],
    ["a dynamic import back to the importer", { "a.js": 'import"./b.js";', "b.js": 'const l=()=>import("./a.js");' }, []],
  ])("fixture: %s", (_name, chunks, cycles) => {
    expect(findCycles(chunks)).toEqual(cycles);
  });
});

describe("one copy of React (#E10)", () => {
  it.skipIf(!hasBuild)("the client build has exactly one, across assets/ and host/", () => {
    expect(countReact(readChunks("assets")) + countReact(readChunks("host"))).toBe(1);
  });

  it("fixture: two copies in one chunk are counted", () => {
    const copy = `throw Error("${REACT_CORE_MARKER} to update");`;
    expect(countReact({ "a.js": copy + copy })).toBe(2);
  });
});
