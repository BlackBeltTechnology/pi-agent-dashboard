import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CATEGORIES, type FeatureNode, flattenRegistry, INTERNAL_CAPABILITIES, REGISTRY, type ShotTarget } from "../docs-registry.js";
import { listContentPages, validateRegistry } from "../registry-validate.js";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REPO = join(PKG, "..", "..");
const SPECS = join(REPO, "openspec", "specs");
const specExists = (s: string): boolean => existsSync(join(SPECS, s));

const view = (name: string): ShotTarget => ({ name, kind: "view", route: "/", ready: { testid: "x" } });
const feat = (id: string, shots: ShotTarget[] = [], specs = ["session-listing"]): FeatureNode => ({
  id, title: id, category: "sessions", specs, blurb: "b", shots,
});
const pagesFor = (nodes: FeatureNode[]): string[] => nodes.map((n) => `${n.category}/${n.id}`);
const run = (nodes: FeatureNode[], pages = pagesFor(nodes)) =>
  validateRegistry(nodes, { specExists, pages });

describe("validateRegistry", () => {
  it("E1 rejects a duplicate target name", () => {
    const errs = run([feat("a", [view("session-list")]), feat("b", [view("session-list")])]);
    expect(errs.join("\n")).toMatch(/duplicate.*session-list/);
  });

  it("E2 requires testid for component/dialog and openVia for dialog; view needs neither", () => {
    const comp: ShotTarget = { name: "c", kind: "component", route: "/", ready: { testid: "x" } };
    const dlg: ShotTarget = { name: "d", kind: "dialog", route: "/", testid: "dlg", ready: { testid: "x" } };
    const errs = run([feat("a", [comp, dlg, view("v")])]);
    expect(errs.some((e) => /c.*testid/.test(e))).toBe(true);
    expect(errs.some((e) => /d.*openVia/.test(e))).toBe(true);
    expect(errs.some((e) => /\bv\b/.test(e))).toBe(false);
  });

  it("E3 rejects empty specs and unknown capabilities", () => {
    const errs = run([feat("a", [], []), feat("b", [], ["no-such-capability"])]);
    expect(errs.some((e) => /a.*empty specs/.test(e))).toBe(true);
    expect(errs.some((e) => /no-such-capability/.test(e))).toBe(true);
  });

  it("E4 enforces the page/feature bijection with index.mdx exempt", () => {
    const nodes = [feat("a"), feat("b")];
    expect(run(nodes, ["sessions/a"]).join("\n")).toMatch(/b.*no MDX page/);
    expect(run(nodes, [...pagesFor(nodes), "tools/orphan"]).join("\n")).toMatch(/tools\/orphan.*no main feature/);
    expect(run(nodes, [...pagesFor(nodes), "index"])).toEqual([]);
  });

  it("E5 rejects internal capabilities (denylist and *-decomposition)", () => {
    const errs = run([feat("a", [], ["ws-ping-pong"]), feat("b", [], ["event-reducer-decomposition"])]);
    expect(errs.filter((e) => /internal/.test(e))).toHaveLength(2);
    expect(INTERNAL_CAPABILITIES).toEqual(expect.arrayContaining(["ws-ping-pong", "meta-json-session-cache"]));
  });

  it("E6 the committed registry is valid with the 8 categories in order", () => {
    const pages = listContentPages(join(PKG, "src", "content", "docs"));
    expect(validateRegistry(REGISTRY, { specExists, pages })).toEqual([]);
    expect(CATEGORIES.map((c) => c.id)).toEqual([
      "getting-started", "sessions", "chat", "tools", "flows-subagents", "git", "openspec-packages", "mobile-sharing-settings",
    ]);
    expect(new Set(REGISTRY.map((f) => f.category)).size).toBe(8);
    // Registry ↔ committed screenshots: one source of truth, no drift.
    const manifest = JSON.parse(readFileSync(join(PKG, "src", "shots-manifest.json"), "utf8")) as { images: Record<string, unknown> };
    expect(flattenRegistry().targets.map((t) => t.file).sort()).toEqual(Object.keys(manifest.images).sort());
  });

  it("E7 a new feature yields its page and 8 capture variants", () => {
    const before = flattenRegistry(REGISTRY);
    const added = feat("new-thing", [view("nt-1"), view("nt-2")]);
    const after = flattenRegistry([...REGISTRY, added]);
    expect(after.pages.map((p) => p.slug)).toContain("sessions/new-thing");
    expect(after.targets.length - before.targets.length).toBe(8);
    expect(after.targets.filter((t) => t.feature === "new-thing").map((t) => t.file)).toContain("mobile-light/nt-1.png");
  });
});

describe("listContentPages", () => {
  it("lists mdx/md pages relative to the content root without extension", () => {
    const pages = listContentPages(join(PKG, "src", "content", "docs"));
    expect(pages).toContain("index");
    expect(readdirSync(join(PKG, "src", "content", "docs")).length).toBeGreaterThan(0);
  });
});
