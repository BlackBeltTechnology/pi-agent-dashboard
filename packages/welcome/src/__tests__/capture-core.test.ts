// @vitest-environment node
/**
 * Pure logic of the screenshot capture builder: plan, route / mock expansion, output layout,
 * CLI option parsing (base URL from the harness state file, never hardcoded) and the drift summary.
 */
import { describe, expect, it } from "vitest";
import {
  type CaptureEnv,
  CaptureUsageError,
  DEFAULT_PROJECT,
  encodeFolderPath,
  expandRoute,
  maskSelectors,
  parseCaptureArgs,
  planCaptures,
  resolveMockBody,
  routeNeedsProject,
  shotRelPath,
  summarize,
  summaryLines,
  unknownIds,
} from "../../capture/capture-core";
import { annotation, classifyComparison } from "../../capture/diff";
import { CAPTURE_LANGS, CAPTURE_MODES, GLOBAL_MASKS, SHOT_MANIFEST_VERSION, SHOTS, type ShotEntry } from "../../capture/shots.manifest";

/** The client's `encodeFolderPath` (`lib/util/folder-encoding.ts`), restated: UTF-8 → btoa → base64url, no padding. */
function clientEncode(cwd: string): string {
  let binary = "";
  for (const b of new TextEncoder().encode(cwd)) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const ALL = new Set(["goal", "automation", "flows"]);

function env(over: Partial<CaptureEnv> & { files?: Record<string, string> } = {}): CaptureEnv {
  const files = over.files ?? {};
  return {
    env: {},
    cwd: "/work",
    readText: (p) => files[p] ?? null,
    now: () => Date.parse("2026-06-20T10:00:42Z"),
    defaultOutDir: "/repo/packages/server/welcome/shots",
    stateFiles: ["/work/.pi-test-harness.json"],
    anchorFiles: ["/work/anchor.json"],
    ...over,
  };
}

describe("route + mock expansion", () => {
  it("encodes the project exactly like the client's folder routes", () => {
    for (const cwd of ["/fixtures/sample-git", "/home/ü/ß/x y", "/a/b?c"]) expect(encodeFolderPath(cwd)).toBe(clientEncode(cwd));
  });

  it("expands {project}; a route without the token is untouched; no project → null", () => {
    expect(expandRoute("/folder/{project}/goals", "/p")).toBe(`/folder/${encodeFolderPath("/p")}/goals`);
    expect(expandRoute("/", undefined)).toBe("/");
    expect(expandRoute("/folder/{project}/goals", undefined)).toBeNull();
    expect(routeNeedsProject("/folder/{project}")).toBe(true);
  });

  it("replaces $now / $now+N anywhere in a mock body and leaves other strings alone", () => {
    const body = { a: "$now", b: ["$now+600000", "text", 3], c: { d: "$now+1" } };
    expect(resolveMockBody(body, 1000)).toEqual({ a: 1000, b: [601000, "text", 3], c: { d: 1001 } });
    expect(body.a).toBe("$now");
  });

  it("masks = global list first, then the entry's own, no duplicates", () => {
    expect(maskSelectors({ mask: ["[data-x]", GLOBAL_MASKS[0] as string] })).toEqual([...GLOBAL_MASKS, "[data-x]"]);
  });

  it("lays shots out as {lang}/{light|dark}/{id}.webp", () => {
    expect(shotRelPath("zh-CN", "dark", "anatomy")).toBe("zh-CN/dark/anatomy.webp");
  });
});

describe("planCaptures", () => {
  const base = { langs: ["en"] as const, modes: CAPTURE_MODES, project: DEFAULT_PROJECT, loadedPlugins: ALL };

  it("plans every manifest entry for every lang × mode when nothing is missing", () => {
    const { jobs, skipped } = planCaptures({ ...base, langs: CAPTURE_LANGS });
    expect(skipped).toEqual([]);
    expect(jobs).toHaveLength(SHOTS.length * CAPTURE_LANGS.length * CAPTURE_MODES.length);
    expect(new Set(jobs.map((j) => j.file)).size).toBe(jobs.length);
    expect(jobs.every((j) => !j.route.includes("{"))).toBe(true);
  });

  it("skips a plugin-gated entry when the plugin is not loaded, and says why", () => {
    const { jobs, skipped } = planCaptures({ ...base, loadedPlugins: new Set(["goal"]) });
    expect(skipped.filter((s) => s.mode === "dark").map((s) => `${s.id}:${s.reason}`).sort()).toEqual([
      "automations-board:requires-plugin",
      "flow-dashboard:requires-plugin",
    ]);
    expect(jobs.some((j) => j.entry.id === "goals-board")).toBe(true);
  });

  it("an unknown plugin set (null) skips nothing for `requires`", () => {
    expect(planCaptures({ ...base, loadedPlugins: null }).skipped).toEqual([]);
  });

  it("without a fixture project, {project} entries are skipped with a reason", () => {
    const { skipped } = planCaptures({ ...base, project: undefined });
    const ids = new Set(skipped.filter((s) => s.reason === "needs-fixture-project").map((s) => s.id));
    expect(ids).toEqual(new Set(SHOTS.filter((s) => routeNeedsProject(s.route)).map((s) => s.id)));
    expect(ids.size).toBeGreaterThan(0);
  });

  it("--only narrows the plan; unknownIds reports typos", () => {
    const { jobs } = planCaptures({ ...base, only: ["anatomy"] });
    expect(new Set(jobs.map((j) => j.entry.id))).toEqual(new Set(["anatomy"]));
    expect(unknownIds(["anatomy", "nope"])).toEqual(["nope"]);
  });

  it("honours a custom shot list (entries are data)", () => {
    const one: ShotEntry = { id: "x", route: "/", viewport: { width: 10, height: 10 }, setup: [], anchor: "L-composer", mask: [], mock: [] };
    expect(planCaptures({ ...base }, [one]).jobs.map((j) => j.file)).toEqual(["en/light/x.webp", "en/dark/x.webp"]);
  });
});

describe("parseCaptureArgs", () => {
  it("reads the dashboard port from the harness state file (dashboardPort), never a default", () => {
    const o = parseCaptureArgs([], env({ files: { "/work/.pi-test-harness.json": '{"project":"p","dashboardPort":49321,"gatewayPort":49322}' } }));
    expect(o.baseUrl).toBe("http://localhost:49321");
  });

  it("--base > --port > env > state file", () => {
    const files = { "/work/.pi-test-harness.json": '{"dashboardPort":1111}' };
    expect(parseCaptureArgs(["--base", "http://h:2/"], env({ files })).baseUrl).toBe("http://h:2");
    expect(parseCaptureArgs(["--port", "3333"], env({ files })).baseUrl).toBe("http://localhost:3333");
    expect(parseCaptureArgs([], env({ files, env: { PW_E2E_PORT: "4444" } })).baseUrl).toBe("http://localhost:4444");
  });

  it("fails with a pointer to the harness when no dashboard can be found", () => {
    expect(() => parseCaptureArgs([], env())).toThrow(/test-up\.sh/);
    expect(() => parseCaptureArgs(["--base", "ftp://x"], env())).toThrow(CaptureUsageError);
    expect(() => parseCaptureArgs(["--port", "99999"], env())).toThrow(/bad port/);
  });

  it("reads the local-proof code from the PI_WELCOME_LOCAL_PROOF_CODE env var and removes it from that env (the browser must not inherit it)", () => {
    const e = env({ env: { PI_WELCOME_LOCAL_PROOF_CODE: "--Zz9_-code", PW_E2E_PORT: "4444" } });
    const o = parseCaptureArgs(["--runtime"], e);
    expect(o.localProofCode).toBe("--Zz9_-code");
    expect(e.env).not.toHaveProperty("PI_WELCOME_LOCAL_PROOF_CODE");
    expect(e.env.PW_E2E_PORT).toBe("4444");
  });

  it("no longer accepts the code on argv (argv is visible to `ps`); an empty env var is no code", () => {
    expect(parseCaptureArgs(["--runtime", "--port", "1", "--local-proof-code=abc"], env()).localProofCode).toBeUndefined();
    expect(parseCaptureArgs(["--port", "1"], env({ env: { PI_WELCOME_LOCAL_PROOF_CODE: "" } })).localProofCode).toBeUndefined();
  });

  it("--detect needs no dashboard", () => {
    expect(parseCaptureArgs(["--detect"], env()).detect).toBe(true);
  });

  it("defaults: en only (what ships), both modes, output = the shipped shots dir, fixture project", () => {
    const o = parseCaptureArgs(["--port", "1"], env());
    expect(o.langs).toEqual(["en"]);
    expect(o.modes).toEqual(["light", "dark"]);
    expect(o.outDir).toBe("/repo/packages/server/welcome/shots");
    expect(o.project).toBe(DEFAULT_PROJECT);
  });

  it("--langs all / list, --modes, --only, validation", () => {
    expect(parseCaptureArgs(["--port", "1", "--langs", "all"], env()).langs).toEqual([...CAPTURE_LANGS]);
    expect(parseCaptureArgs(["--port", "1", "--langs=hu,zh-CN", "--modes", "dark", "--only", "anatomy"], env())).toMatchObject({
      langs: ["hu", "zh-CN"],
      modes: ["dark"],
      only: ["anatomy"],
    });
    expect(() => parseCaptureArgs(["--port", "1", "--langs", "fr"], env())).toThrow(/unknown language/);
    expect(() => parseCaptureArgs(["--port", "1", "--only", "zzz"], env())).toThrow(/unknown shot id/);
  });

  it("--runtime drops the fixture project (own server has none)", () => {
    expect(parseCaptureArgs(["--port", "1", "--runtime"], env()).project).toBeUndefined();
  });

  it("anchor: --anchor › env › docs-seed anchor.json › current minute", () => {
    const files = { "/work/anchor.json": '{"anchor":1700000000000}' };
    expect(parseCaptureArgs(["--port", "1", "--anchor", "2026-01-01T00:00:00Z"], env({ files })).anchorMs).toBe(Date.parse("2026-01-01T00:00:00Z"));
    expect(parseCaptureArgs(["--port", "1"], env({ files, env: { WELCOME_CAPTURE_ANCHOR: "5000" } })).anchorMs).toBe(5000);
    expect(parseCaptureArgs(["--port", "1"], env({ files })).anchorMs).toBe(1700000000000);
    expect(parseCaptureArgs(["--port", "1"], env()).anchorMs).toBe(Date.parse("2026-06-20T10:00:00Z"));
    expect(() => parseCaptureArgs(["--port", "1", "--anchor", "soon"], env())).toThrow(/--anchor/);
  });
});

describe("drift summary", () => {
  const results = [
    { id: "a", lang: "en", mode: "dark", status: "produced", file: "en/dark/a.webp", bytes: 10 },
    { id: "b", lang: "en", mode: "dark", status: "skipped", reason: "requires-plugin", detail: 'plugin "goal" is not loaded' },
    { id: "c", lang: "en", mode: "dark", status: "failed", error: "timeout" },
  ] as const;

  it("counts produced / skipped / failed and carries the manifest version", () => {
    const s = summarize(results, { langs: ["en"], modes: ["dark"], anchorMs: 1 });
    expect(s).toMatchObject({ total: 3, produced: 1, skipped: 1, failed: 1, manifestVersion: SHOT_MANIFEST_VERSION });
  });

  it("prints one headline and a line per skipped / failed shot", () => {
    const lines = summaryLines(summarize(results, { langs: ["en"], modes: ["dark"], anchorMs: 1 }));
    expect(lines[0]).toContain("1 produced, 1 skipped, 1 failed of 3");
    expect(lines.slice(1)).toEqual(['  skipped en/dark/b: plugin "goal" is not loaded', "  FAILED  en/dark/c: timeout"]);
  });
});

describe("visual drift classification (CI diff)", () => {
  const cmp = (over: Partial<Parameters<typeof classifyComparison>[1]>) => ({ width: 10, height: 10, sizeMismatch: false, diffPixels: 0, ratio: 0, ...over });

  it("is silent within tolerance, flags a changed ratio, flags a size change", () => {
    expect(classifyComparison("f", cmp({ ratio: 0.001 }), 0.002)).toBeNull();
    expect(classifyComparison("f", cmp({ ratio: 0.05, diffPixels: 5 }), 0.002)).toEqual({ file: "f", kind: "changed", ratio: 0.05, diffPixels: 5 });
    expect(classifyComparison("f", cmp({ sizeMismatch: true }), 0.002)).toEqual({ file: "f", kind: "resized" });
  });

  it("annotates as a warning (never an error)", () => {
    const line = annotation({ file: "en/dark/a.webp", kind: "changed", ratio: 0.0123 });
    expect(line.startsWith("::warning ")).toBe(true);
    expect(line).toContain("1.23% of pixels changed");
    expect(annotation({ file: "x", kind: "new" })).toContain("absent from the baseline");
  });
});
