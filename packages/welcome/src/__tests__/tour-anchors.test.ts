// @vitest-environment node
/**
 * Anchor-existence lint (welcome-capture-builder: "Stable tour anchors in the client"): every id of
 * `TOUR_ANCHORS` is a `data-tour` attribute somewhere in dashboard source, and every `data-tour` in
 * dashboard source is listed. A renamed/removed anchor fails here, not in a nightly capture.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ANATOMY_PARTS, SHOT_TARGETS, TOUR_ANCHORS } from "../tour-anchors";

const packages = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** Non-test TypeScript sources of every package's `src` dir (welcome itself excluded: it lists, it does not render, anchors). */
function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "__tests__" || name === "dist") continue;
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
    }
  };
  for (const pkg of readdirSync(packages)) {
    if (pkg === "welcome") continue;
    const src = path.join(packages, pkg, "src");
    try {
      if (statSync(src).isDirectory()) walk(src);
    } catch {
      // package without src/
    }
  }
  return out;
}

/** `data-tour="id"` and the `tourAnchor="id"` prop that forwards to it (Dialog). */
const ATTR = /(?:data-tour|tourAnchor)=(?:"([^"]+)"|\{"([^"]+)"\})/g;

const found = new Map<string, string[]>();
for (const file of sourceFiles()) {
  for (const m of readFileSync(file, "utf8").matchAll(ATTR)) {
    const id = (m[1] ?? m[2]) as string;
    found.set(id, [...(found.get(id) ?? []), path.relative(packages, file)]);
  }
}

describe("tour anchors", () => {
  it("lists the twelve Anatomy parts as A–L in order", () => {
    expect(ANATOMY_PARTS.map((p) => p.letter).join("")).toBe("ABCDEFGHIJKL");
    for (const p of ANATOMY_PARTS) expect(p.id).toMatch(new RegExp(`^${p.letter}-[a-z]+(-[a-z]+)*$`));
  });

  it("uses unique kebab-case ids", () => {
    expect(new Set(TOUR_ANCHORS).size).toBe(TOUR_ANCHORS.length);
    for (const s of SHOT_TARGETS) expect(s.id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it.each(TOUR_ANCHORS.map((id) => [id]))("%s exists in dashboard source", (id) => {
    expect(found.get(id)?.length ?? 0, `no data-tour="${id}" in any package src`).toBeGreaterThan(0);
  });

  it("source carries no unlisted data-tour anchor", () => {
    const unlisted = [...found.keys()].filter((id) => !(TOUR_ANCHORS as readonly string[]).includes(id));
    expect(unlisted).toEqual([]);
  });
});
