import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SHOTS as WELCOME_SHOTS } from "../../../welcome/capture/shots.manifest.ts";
import { CATEGORIES, type FeatureNode, flattenRegistry, INTERNAL_CAPABILITIES, REGISTRY, type ShotTarget } from "../docs-registry.js";
import type { FrameManifest } from "../frames-manifest.js";
import {
  collectSourceIds,
  listContentPages,
  loadBundledPlugins,
  loadPluginsFixture,
  loadSourceIds,
  type ValidateContext,
  validateRegistry,
  validateTargetSet,
} from "../registry-validate.js";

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
  });

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: table-driven checks over every registry target; flat on purpose
  it("E6b the registry and the committed frames manifest agree: every target is recorded per viewport, walks with steps + outcome", () => {
    const manifest = JSON.parse(readFileSync(join(PKG, "frames", "manifest.json"), "utf8")) as FrameManifest;
    const problems: string[] = [];
    for (const { target, viewport, theme, file } of flattenRegistry().targets) {
      const entry = manifest.targets[target.name]?.[viewport];
      if (!entry) { problems.push(`${target.name}/${viewport}: not recorded`); continue; }
      if (!entry.frames.every((f) => f.files[theme])) problems.push(`${target.name}/${viewport}: no ${theme} frame`);
      const wantFrames = target.walk && viewport === "desktop" ? target.walk.steps.length + 1 : 1;
      if (entry.frames.length !== wantFrames) problems.push(`${target.name}/${viewport}: ${entry.frames.length} frames, want ${wantFrames}`);
      if (!entry.frames[0]?.files[theme] || !manifest.files[entry.frames[0].files[theme]]) problems.push(`${target.name}/${viewport}: ${file} not in files`);
    }
    expect(problems).toEqual([]);
  });

  it("E18 the session-context page is registered under chat; every listed spec has a dir under openspec/specs", () => {
    const node = REGISTRY.find((f) => f.id === "session-context");
    expect(node).toMatchObject({ category: "chat", specs: ["composer-dock"] });
    for (const spec of node?.specs ?? []) expect(specExists(spec)).toBe(true);
    expect(listContentPages(join(PKG, "src", "content", "docs"))).toContain("chat/session-context");
  });

  it("E7 a new feature yields its page and 8 capture variants", () => {
    const before = flattenRegistry(REGISTRY);
    const added = feat("new-thing", [view("nt-1"), view("nt-2")]);
    const after = flattenRegistry([...REGISTRY, added]);
    expect(after.pages.map((p) => p.slug)).toContain("sessions/new-thing");
    expect(after.targets.length - before.targets.length).toBe(8);
    expect(after.targets.filter((t) => t.feature === "new-thing").map((t) => t.file)).toContain("nt-1/mobile-light-1.html");
  });
});

describe("listContentPages", () => {
  it("lists mdx/md pages relative to the content root without extension", () => {
    const pages = listContentPages(join(PKG, "src", "content", "docs"));
    expect(pages).toContain("index");
    expect(readdirSync(join(PKG, "src", "content", "docs")).length).toBeGreaterThan(0);
  });
});

// ── Walks, drift check and plugin rules ───────────────────────────────
// See change: add-public-docs-animated-tutorials (test-plan E1–E11).

const withWalk = (name: string, walk: NonNullable<ShotTarget["walk"]>, extra: Partial<ShotTarget> = {}): ShotTarget => ({
  ...view(name),
  walk,
  ...extra,
});
const step = (caption: string, testid = "x") => ({ caption, target: { testid }, do: [] });
const runCtx = (nodes: FeatureNode[], ctx: Partial<ValidateContext> = {}) =>
  validateRegistry(nodes, { specExists, pages: pagesFor(nodes), ...ctx });
const src = (...files: Array<[string, string]>) => collectSourceIds(files.map(([path, text]) => ({ path, text })));

describe("walk rules", () => {
  it("E1 rejects an empty caption naming the target and step", () => {
    const t = withWalk("w", { steps: [step("one"), step("")], outcome: "done" });
    const errs = runCtx([feat("a", [t])]);
    expect(errs.join("\n")).toMatch(/target w.*step 2.*caption/);
  });

  it("E2 rejects a walk on a dialog (cutout) target", () => {
    const t: ShotTarget = {
      name: "dlg", kind: "dialog", route: "/", testid: "d", ready: { testid: "x" },
      openVia: [{ click: { testid: "o" } }], walk: { steps: [step("s")], outcome: "done" },
    };
    expect(runCtx([feat("a", [t])]).join("\n")).toMatch(/target dlg.*walk.*view/);
  });

  it("E3 requires an outcome (missing and empty)", () => {
    const missing = withWalk("m", { steps: [step("s")] } as unknown as NonNullable<ShotTarget["walk"]>);
    const empty = withWalk("e", { steps: [step("s")], outcome: "" });
    const errs = runCtx([feat("a", [missing, empty])]);
    expect(errs.filter((e) => /target m.*outcome/.test(e))).toHaveLength(1);
    expect(errs.filter((e) => /target e.*outcome/.test(e))).toHaveLength(1);
  });

  it("E4 bans the theme control in a step", () => {
    const t = withWalk("th", {
      steps: [step("one"), { caption: "two", target: { testid: "x" }, do: [{ click: { testid: "theme-toggle" } }] }],
      outcome: "done",
    });
    expect(runCtx([feat("a", [t])]).join("\n")).toMatch(/target th.*step 2.*theme/);
  });

  it("a well-formed walk passes", () => {
    const t = withWalk("ok", { steps: [step("one")], outcome: "done" });
    expect(runCtx([feat("a", [t])])).toEqual([]);
  });
});

describe("test-id drift check", () => {
  const driftRun = (t: ShotTarget, sourceIds: ReturnType<typeof collectSourceIds>, extra: Partial<ValidateContext> = {}) =>
    runCtx([feat("a", [t])], { sourceIds, ...extra });

  it("E5 names target, step and id when a walk target's test id is gone", () => {
    const t = withWalk("chat", { steps: [step("one"), step("two", "prompt-input")], outcome: "done" }, { ready: { testid: "present" } });
    const errs = driftRun(t, src(["c.tsx", '<div data-testid="present" />']));
    expect(errs.join("\n")).toMatch(/target chat.*step 2.*prompt-input/);
  });

  it("E6 does not count the registry's own text as source", () => {
    const t: ShotTarget = { ...view("git"), ready: { css: "[data-testid=git-branch-btn] >> nth=0" } };
    const errs = driftRun(t, src(["c.tsx", '<div data-testid="other" />']));
    expect(errs.join("\n")).toMatch(/target git.*git-branch-btn/);
    expect(driftRun(t, src(["c.tsx", '<b data-testid="git-branch-btn" />']))).toEqual([]);
  });

  it("E7 recurses into anyOf", () => {
    const t: ShotTarget = { ...view("any"), ready: { anyOf: [{ testid: "a" }, { testid: "b" }] } };
    const errs = driftRun(t, src(["c.tsx", '<i data-testid="a" />']));
    expect(errs.join("\n")).toMatch(/target any.*\bb\b/);
    expect(errs.join("\n")).not.toMatch(/"a"/);
  });

  it("E8 matches template prefixes at the dash boundary", () => {
    const ids = src(["c.tsx", "<i data-testid={`folder-header-cluster-${cwd}`} />"]);
    const mk = (id: string): ShotTarget => ({ ...view("tpl"), ready: { testid: id } });
    expect(driftRun(mk("folder-header-cluster-abc"), ids)).toEqual([]);
    expect(driftRun(mk("folder-header-clusterX"), ids).join("\n")).toMatch(/folder-header-clusterX/);
  });

  it("E9 accepts a testId prop", () => {
    const t: ShotTarget = { ...view("cd"), ready: { testid: "commit-dialog" } };
    expect(driftRun(t, src(["d.tsx", '<Dialog testId="commit-dialog" />']))).toEqual([]);
  });

  it("accepts a *TestId prop and a default parameter", () => {
    const ids = src(["b.tsx", 'function B({ addFolderTestId = "dashboard-add-folder-btn" }) {}\n<X rowTestId={`row-${i}`} />']);
    expect(ids.exact.has("dashboard-add-folder-btn")).toBe(true);
    expect(ids.prefixes).toContain("row-");
  });

  it("collects every literal of a conditional expression", () => {
    const ids = src(["c.tsx", '<i data-testid={open ? "panel-open" : "panel-closed"} />']);
    expect(ids.exact.has("panel-open") && ids.exact.has("panel-closed")).toBe(true);
  });

  it("E10 skips a target whose plugin package is absent from the workspace", () => {
    const t: ShotTarget = { ...view("fl"), ready: { testid: "flows-board" }, plugin: "flows-plugin" };
    expect(driftRun(t, src(["c.tsx", ""]), { presentPlugins: new Set(["goal-plugin"]) })).toEqual([]);
    expect(driftRun(t, src(["c.tsx", ""]), { presentPlugins: new Set(["flows-plugin"]) }).join("\n")).toMatch(/flows-board/);
  });
});

describe("plugin enable/exclude", () => {
  it("E11 flags an unlisted page plugin and a plugin-page target whose plugin is only excluded", () => {
    const t: ShotTarget = { ...view("pg"), plugin: "obs-studio-plugin" };
    const errs = runCtx([feat("a", [t])], {
      bundledPlugins: [{ package: "goal-plugin", claimsPageOrSettings: true }, { package: "obs-studio-plugin", claimsPageOrSettings: true }],
      presentPlugins: new Set(["goal-plugin", "obs-studio-plugin"]),
      plugins: { enable: [], exclude: { "obs-studio-plugin": "needs a real OBS" } },
    });
    expect(errs.filter((e) => /goal-plugin/.test(e))).toHaveLength(1);
    expect(errs.filter((e) => /obs-studio-plugin/.test(e))).toHaveLength(1);
  });

  it("ignores a plugin without a page or settings claim and a plugin absent from the workspace", () => {
    const errs = runCtx([feat("a")], {
      bundledPlugins: [{ package: "keycloak-resolver-plugin", claimsPageOrSettings: false }, { package: "gone-plugin", claimsPageOrSettings: true }],
      presentPlugins: new Set(["keycloak-resolver-plugin"]),
      plugins: { enable: [], exclude: {} },
    });
    expect(errs).toEqual([]);
  });
});

describe("validateTargetSet (targets outside the registry)", () => {
  const ids = collectSourceIds([{ path: "c.tsx", text: '<div data-testid="present" />' }]);

  it("applies the test-id drift rule to ready, setup, openVia and still.crop", () => {
    const t: ShotTarget = { ...view("w"), ready: { testid: "present" }, setup: [{ click: { testid: "gone-a" } }], still: { crop: { css: "[data-testid=gone-b]" } } };
    const errs = validateTargetSet([t], { sourceIds: ids });
    expect(errs.filter((e) => /drift/.test(e)).map((e) => e.match(/"(gone-[ab])"/)?.[1]).sort()).toEqual(["gone-a", "gone-b"]);
  });

  it("flags duplicate names, a dialog without openVia and a plugin missing from plugins.json; asks for no feature, spec or page", () => {
    const dlg: ShotTarget = { name: "d", kind: "dialog", route: "/", testid: "present", ready: { testid: "present" } };
    const owned: ShotTarget = { ...view("o"), ready: { testid: "present" }, plugin: "x-plugin" };
    const errs = validateTargetSet([dlg, dlg, owned], { sourceIds: ids, plugins: { enable: [], exclude: {} } });
    expect(errs.some((e) => /duplicate target name d/.test(e))).toBe(true);
    expect(errs.some((e) => /dialog requires openVia/.test(e))).toBe(true);
    expect(errs.some((e) => /plugin x-plugin is not enabled/.test(e))).toBe(true);
    expect(errs.some((e) => /feature|spec|MDX/.test(e))).toBe(false);
  });
});

describe("committed registry vs workspace", () => {
  const ROOT = REPO;
  const bundled = loadBundledPlugins(ROOT);
  const full: Partial<ValidateContext> = {
    sourceIds: loadSourceIds(ROOT),
    presentPlugins: new Set(bundled.filter((p) => p.present).map((p) => p.package)),
    bundledPlugins: bundled.filter((p) => p.present),
    plugins: loadPluginsFixture(join(PKG, "capture", "fixtures", "plugins.json")),
  };

  it("passes the drift and plugin rules", () => {
    const pages = listContentPages(join(PKG, "src", "content", "docs"));
    expect(validateRegistry(REGISTRY, { specExists, pages, ...full })).toEqual([]);
  });

  it("passes the drift and plugin rules for the welcome tutorial's still set (capture --set welcome)", () => {
    expect(validateTargetSet([...WELCOME_SHOTS], full)).toEqual([]);
  });
});
