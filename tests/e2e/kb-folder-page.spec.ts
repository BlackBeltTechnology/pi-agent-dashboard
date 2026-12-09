import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import {
  encodeCwd,
  ensurePinned,
  json,
  KB_FIXTURE,
  KB_PARENT,
  KB_WORKTREE,
  kbPageUrl,
  oldKbUrl,
  openKbPage,
  prepareShell,
} from "./helpers/kb-page.js";

/**
 * The Knowledge base page as a Folder settings page (`folder-settings-page` claim `kb`): Save bar contract,
 * sources, bootstrap, Add source + trust flow, palette-free DOM, the retired overlay redirect, a rejected save.
 * `GET/PUT /api/kb/config` and `GET /api/kb/sources` are stubbed with the real wire shapes (the harness
 * fixture `docker/fixtures/kb-sample` only ever has its one "." source and origin=project).
 *
 * Covers test-plan #E35–#E39, #F10–#F12, #X14 (#X13 lives in kb-settings-sources-search.spec.ts).
 * Exemplar: kb-settings-sources-search.spec.ts. NOT RUN until the docker harness is up (`docker/test-up.sh`).
 *
 * See change: redesign-kb-folder-page-and-stale-resolver (design D2).
 */

interface SourceSpec {
  kind: "filesystem" | "git" | "https";
  ref: string;
  priority?: number;
}
interface SourceStatus {
  ref: string;
  kind: SourceSpec["kind"];
  files: number;
  trusted: boolean | null;
  outside: boolean;
  lastStatus?: "ok" | "error" | "untrusted";
  lastError?: string;
}

const DEFAULT_SOURCES: SourceSpec[] = [{ kind: "filesystem", ref: "." }];

function configBody(o: { origin?: "project" | "global" | "defaults"; sources?: SourceSpec[]; include?: string[]; exclude?: string[]; dbPath?: string } = {}) {
  const sources = o.sources ?? DEFAULT_SOURCES;
  return {
    origin: o.origin ?? "project",
    projectPath: `${KB_FIXTURE}/.pi/dashboard/knowledge_base.json`,
    config: {
      sources,
      allSourceSpecs: sources,
      resolvedSources: [],
      include: o.include ?? ["**/*.md"],
      exclude: o.exclude ?? ["**/node_modules/**"],
      dbPath: o.dbPath ?? "index.db",
    },
  };
}

interface Stubs {
  /** PUT bodies seen so far. */
  puts: Array<Record<string, unknown>>;
  config: ReturnType<typeof configBody>;
}

/** Stubs config (GET/PUT) and sources; the PUT answers with the config merged from its body unless `putStatus` says otherwise. */
async function stubConfig(
  page: Page,
  o: Parameters<typeof configBody>[0] & { sourceStatus?: SourceStatus[]; putStatus?: number; putBody?: unknown } = {},
): Promise<Stubs> {
  const stubs: Stubs = { puts: [], config: configBody(o) };
  await page.route(
    (url) => url.pathname === "/api/kb/config",
    (route) => {
      const m = route.request().method();
      if (m === "GET") return json(route, stubs.config);
      if (m === "PUT") {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        stubs.puts.push(body);
        if (o.putStatus && o.putStatus !== 200) return json(route, o.putBody ?? { error: "rejected" }, o.putStatus);
        stubs.config = configBody({
          origin: "project",
          sources: (body.sources as SourceSpec[]) ?? stubs.config.config.sources,
          include: (body.include as string[]) ?? stubs.config.config.include,
          exclude: (body.exclude as string[]) ?? stubs.config.config.exclude,
          dbPath: (body.dbPath as string) ?? stubs.config.config.dbPath,
        });
        return json(route, stubs.config);
      }
      return route.fallback();
    },
  );
  await page.route(
    (url) => url.pathname === "/api/kb/sources",
    (route) => json(route, { sources: o.sourceStatus ?? [] }),
  );
  return stubs;
}

const saveBtn = (page: Page) => page.getByTestId("save-btn");
const addFolderSource = async (page: Page, ref: string): Promise<void> => {
  await page.getByTestId("kb-source-add-open").click();
  await page.getByTestId("kb-source-input").fill(ref);
  await page.getByTestId("kb-source-add").click();
};

test.describe("KB page — Save bar", () => {
  const combos: Array<["project" | "global", "sources" | "dbPath", string, boolean]> = [
    ["project", "sources", "Save and reindex", true],
    ["project", "dbPath", "Save", false],
    ["global", "sources", "Create settings and save", true],
    ["global", "dbPath", "Create settings and save", false],
  ];
  for (const [origin, edit, label, reindex] of combos) {
    test(`E35: origin ${origin} + ${edit} change → "${label}", ${reindex ? "reindex:true" : "no reindex"}`, async ({ page }) => {
      const stubs = await stubConfig(page, { origin });
      await openKbPage(page, KB_FIXTURE);
      if (edit === "sources") await addFolderSource(page, "extra-docs");
      else {
        await page.getByTestId("kb-section-files").locator("summary").click(); // "Files and storage" starts closed
        await page.getByTestId("kb-dbpath").fill("other.db");
      }
      await expect(saveBtn(page)).toHaveText(label);
      await saveBtn(page).click();
      await expect.poll(() => stubs.puts.length).toBe(1);
      const body = stubs.puts[0];
      if (reindex) expect(body.reindex).toBe(true);
      else expect(body).not.toHaveProperty("reindex");
      if (edit === "dbPath") expect(body.dbPath).toBe("other.db");
    });
  }

  test("E36: Include `**/*.{md,mdx}` + a blank line + a duplicate saves as exactly one glob", async ({ page }) => {
    const stubs = await stubConfig(page);
    await openKbPage(page, KB_FIXTURE);
    await page.getByTestId("kb-section-files").locator("summary").click(); // "Files and storage" starts closed
    await page.getByTestId("kb-include").fill("**/*.{md,mdx}\n\n**/*.{md,mdx}");
    await saveBtn(page).click();
    await expect.poll(() => stubs.puts.length).toBe(1);
    expect(stubs.puts[0].include).toEqual(["**/*.{md,mdx}"]);
  });

  test("X14: a PUT 400 { error: 'invalid glob' } shows the error in the Save bar and keeps the draft dirty", async ({ page }) => {
    await stubConfig(page, { putStatus: 400, putBody: { error: "invalid glob" } });
    await openKbPage(page, KB_FIXTURE);
    await page.getByTestId("kb-section-files").locator("summary").click();
    await page.getByTestId("kb-include").fill("[");
    await saveBtn(page).click();
    await expect(page.getByTestId("settings-save-error")).toContainText("invalid glob");
    await expect(page.getByTestId("settings-save-bar")).toHaveAttribute("data-state", "error");
    await expect(page.getByTestId("kb-include")).toHaveValue("[");
  });
});

test.describe("KB page — sources", () => {
  test("E37: pills Failed / Not trusted / Outside folder / Trusted / none, one per row; Trust… only on the untrusted ones", async ({ page }) => {
    const specs: SourceSpec[] = [
      { kind: "git", ref: "https://github.com/e/failed" },
      { kind: "git", ref: "https://github.com/e/untrusted" },
      { kind: "filesystem", ref: "/elsewhere/docs" },
      { kind: "git", ref: "https://github.com/e/trusted" },
      { kind: "filesystem", ref: "docs" },
    ];
    const status: SourceStatus[] = [
      { ref: specs[0].ref, kind: "git", files: 0, trusted: false, outside: false, lastStatus: "error", lastError: "clone failed" },
      { ref: specs[1].ref, kind: "git", files: 0, trusted: false, outside: false },
      { ref: specs[2].ref, kind: "filesystem", files: 4, trusted: null, outside: true },
      { ref: specs[3].ref, kind: "git", files: 7, trusted: true, outside: false },
      { ref: specs[4].ref, kind: "filesystem", files: 9, trusted: null, outside: false },
    ];
    await stubConfig(page, { sources: specs, sourceStatus: status });
    await openKbPage(page, KB_FIXTURE);
    const rows = page.getByTestId("kb-source-row");
    await expect(rows).toHaveCount(5);
    const expected = ["Failed", "Not trusted", "Outside folder", "Trusted", null];
    const trust = [true, true, false, false, false];
    for (let i = 0; i < 5; i++) {
      const row = rows.nth(i);
      await expect(row.locator("[data-tone]"), `row ${i} pills`).toHaveCount(expected[i] ? 1 : 0);
      if (expected[i]) await expect(row.locator("[data-tone]")).toHaveText(expected[i] as string);
      await expect(row.getByTestId("kb-source-trust"), `row ${i} Trust…`).toHaveCount(trust[i] ? 1 : 0);
    }
  });

  test("E38: Set priority accepts digits only — '', '1.5', '-1' disable Save; '0' and '7' enable it; the saved priority is 7", async ({ page }) => {
    const stubs = await stubConfig(page);
    await openKbPage(page, KB_FIXTURE);
    await page.getByTestId("kb-source-menu").first().click();
    await page.getByTestId("kb-source-priority").click();
    const input = page.getByTestId("kb-priority-input");
    const save = page.getByTestId("kb-priority-save");
    for (const [value, enabled] of [["", false], ["1.5", false], ["-1", false], ["0", true], ["7", true]] as const) {
      await input.fill(value);
      if (enabled) await expect(save, JSON.stringify(value)).toBeEnabled();
      else await expect(save, JSON.stringify(value)).toBeDisabled();
    }
    await save.click();
    await expect(page.getByTestId("kb-priority-dialog")).toHaveCount(0);
    await saveBtn(page).click();
    await expect.poll(() => stubs.puts.length).toBe(1);
    expect((stubs.puts[0].sources as SourceSpec[])[0].priority).toBe(7);
  });

  test("F12: Add source → Git repo → URL → Add opens the trust dialog before any row is added; Cancel adds nothing", async ({ page }) => {
    await stubConfig(page);
    await openKbPage(page, KB_FIXTURE);
    await expect(page.getByTestId("kb-source-row")).toHaveCount(1);
    await page.getByTestId("kb-source-add-open").click();
    await page.getByTestId("kb-source-kind-git").click();
    await page.getByTestId("kb-source-input").fill("https://github.com/earendil-works/pi-coding-agent");
    await page.getByTestId("kb-source-add").click();
    await expect(page.getByTestId("kb-trust-dialog")).toBeVisible();
    await expect(page.getByTestId("kb-source-row")).toHaveCount(1);
    await page.getByTestId("kb-trust-cancel").click();
    await expect(page.getByTestId("kb-trust-dialog")).toHaveCount(0);
    await expect(page.getByTestId("kb-source-row")).toHaveCount(1);
    await expect(saveBtn(page)).toHaveCount(0); // the draft stayed clean
  });
});

test.describe("KB page — Settings file group", () => {
  test("E39: origin global in a worktree → global note, Create settings and Copy from parent; origin defaults in the repo root → defaults note, Create settings only", async ({ page }) => {
    await prepareShell(page);
    await ensurePinned(page, KB_PARENT);
    await ensurePinned(page, KB_WORKTREE);
    await stubConfig(page, { origin: "global" });
    await page.goto(kbPageUrl(KB_WORKTREE));
    await expect(page.getByTestId("kb-origin-note")).toHaveText("Uses your global KB settings.", { timeout: 20_000 });
    await expect(page.getByTestId("kb-create-config")).toBeVisible();
    await expect(page.getByTestId("kb-copy-parent")).toBeVisible();

    await page.unrouteAll({ behavior: "ignoreErrors" });
    await stubConfig(page, { origin: "defaults" });
    await page.goto(kbPageUrl(KB_FIXTURE));
    await expect(page.getByTestId("kb-origin-note")).toHaveText("Uses the defaults.", { timeout: 20_000 });
    await expect(page.getByTestId("kb-create-config")).toBeVisible();
    await expect(page.getByTestId("kb-copy-parent")).toHaveCount(0);
  });
});

test.describe("KB page — tokens only", () => {
  const PALETTE = /^(?:[a-z-]+:)*(?:text|bg|border|ring|from|to)-(?:red|amber|green|indigo|teal)-\d/;
  const RETIRED = ["kb-settings-back", "kb-config-origin", "kb-config-count", "kb-save", "kb-save-reindex", "kb-dirty", "kb-bootstrap-note", "kb-source-remove"];
  const KEPT = ["kb-settings-page", "kb-reindex-now", "kb-sources", "kb-source-row", "kb-dbpath", "kb-test-search", "kb-search-input", "kb-search-lane", "kb-search-limit"];

  /** Classes matching a palette utility anywhere under the page, the host page frame or an open dialog. */
  async function paletteClasses(page: Page): Promise<string[]> {
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one self-contained in-page DOM scan.
    return page.evaluate((src) => {
      const re = new RegExp(src);
      const roots = [...document.querySelectorAll('[data-testid="folder-addon-page-kb"], [data-testid="kb-settings-page"], [role="dialog"]')];
      const hits = new Set<string>();
      for (const root of roots) {
        for (const el of [root, ...root.querySelectorAll("*")]) {
          for (const c of el.classList) if (re.test(c)) hits.add(c);
        }
      }
      return [...hits];
    }, PALETTE.source);
  }
  const retiredPresent = async (page: Page): Promise<string[]> => {
    const found: string[] = [];
    for (const id of RETIRED) if ((await page.getByTestId(id).count()) > 0) found.push(id);
    return found;
  };

  test("F11: populated, bootstrap, untrusted, error and search-results states carry no palette class; retired ids absent, kept ids present", async ({ page }) => {
    test.setTimeout(240_000);
    const untrusted: SourceStatus[] = [{ ref: "https://github.com/e/untrusted", kind: "git", files: 0, trusted: false, outside: false }];
    const hits = { hits: [{ root: "docs", path: "docs/a.md", headingPath: "A", chunkId: "c1", snippet: "x [y] z", score: 1.5, docType: "doc" }], tookMs: 3 };
    const search = async (p: Page) => {
      await p.route((url) => url.pathname === "/api/kb/search", (route) => json(route, hits));
      await p.getByTestId("kb-search-input").fill("y");
      await p.getByTestId("kb-search-submit").click();
      await expect(p.getByTestId("kb-search-results")).toBeVisible();
    };

    // populated
    await stubConfig(page);
    await openKbPage(page, KB_FIXTURE);
    for (const id of KEPT) await expect(page.getByTestId(id).first(), `kept ${id}`).toBeAttached();
    expect(await retiredPresent(page)).toEqual([]);
    expect(await paletteClasses(page), "populated").toEqual([]);

    // search results + add-source dialog + trust dialog
    await search(page);
    expect(await paletteClasses(page), "search results").toEqual([]);
    await page.getByTestId("kb-source-add-open").click();
    expect(await paletteClasses(page), "add-source dialog").toEqual([]);
    await page.getByTestId("kb-source-kind-git").click();
    await page.getByTestId("kb-source-input").fill("https://github.com/e/new");
    await page.getByTestId("kb-source-add").click();
    await expect(page.getByTestId("kb-trust-dialog")).toBeVisible();
    expect(await paletteClasses(page), "trust dialog").toEqual([]);
    await page.getByTestId("kb-trust-cancel").click();

    // untrusted source
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await stubConfig(page, { sources: [{ kind: "git", ref: "https://github.com/e/untrusted" }], sourceStatus: untrusted });
    await page.goto(kbPageUrl(KB_FIXTURE));
    await expect(page.getByTestId("kb-source-untrusted")).toBeVisible({ timeout: 20_000 });
    expect(await paletteClasses(page), "untrusted").toEqual([]);
    expect(await retiredPresent(page)).toEqual([]);

    // bootstrap
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await stubConfig(page, { origin: "global" });
    await page.goto(kbPageUrl(KB_FIXTURE));
    await expect(page.getByTestId("kb-section-bootstrap")).toBeVisible({ timeout: 20_000 });
    expect(await paletteClasses(page), "bootstrap").toEqual([]);
    expect(await retiredPresent(page)).toEqual([]);

    // error (config GET 500 → the kit error notice)
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.route((url) => url.pathname === "/api/kb/config", (route) => json(route, { error: "config exploded" }, 500));
    await page.goto(kbPageUrl(KB_FIXTURE));
    await expect(page.getByTestId("kb-load-error")).toBeVisible({ timeout: 20_000 });
    expect(await paletteClasses(page), "error").toEqual([]);
    expect(await retiredPresent(page)).toEqual([]);
  });
});

test.describe("KB overlay redirect", () => {
  test("F10: the old /folder/<cwd>/kb URL replaces itself with /settings/addon/kb (Back does not return); a malformed token shows 'Invalid folder path'", async ({ page }) => {
    await prepareShell(page);
    await ensurePinned(page, KB_FIXTURE);
    await page.goto(oldKbUrl(KB_FIXTURE));
    await expect(page).toHaveURL(new RegExp(`/folder/${encodeCwd(KB_FIXTURE)}/settings/addon/kb$`), { timeout: 20_000 });
    await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 20_000 });
    await page.goBack();
    expect(page.url()).not.toContain(`/folder/${encodeCwd(KB_FIXTURE)}/kb`);
    expect(page.url()).not.toContain("/settings/addon/kb");

    await page.goto("/folder/%25%25%25/kb");
    await expect(page.getByText(/Invalid folder path/i).first()).toBeVisible({ timeout: 20_000 });
  });
});
