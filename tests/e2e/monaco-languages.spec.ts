import { expect, type Page, test } from "./fixtures.js";
import { spawnFreshGitSession } from "./helpers/index.js";
import { forceTtMode, installTtProbe, readTtProbe, removeFile, seedFile, TT_LAUNCH_ARGS } from "./helpers/trusted-types.js";

// Monaco is imported by feature, not as a whole (change: upgrade-mermaid-13, design D7, test-plan #F1).
// A missing language import shows as plain one-colour text, a missing worker only as a console message,
// so this checks the token classes and the worker URLs, with Trusted Types enforced.
// Exemplar: tests/e2e/trusted-types-enforce.spec.ts.

test.use({ serviceWorkers: "block", launchOptions: { args: TT_LAUNCH_ARGS } });

const FILES = {
  "monaco-lang.ts": 'export const answer: number = 42; // note\nexport const label = "probe";\n',
  "monaco-lang.json": '{ "answer": 42, "probe": true }\n',
  "monaco-lang.css": ".probe { color: red; margin: 4px; }\n",
  // A grammar without a language service. `.html` always opens in the page preview, never in Monaco.
  "monaco-lang.py": 'def probe():\n    return "text"  # note\n',
};
test.beforeAll(() => {
  for (const [name, text] of Object.entries(FILES)) seedFile(name, text);
});
test.afterAll(() => {
  for (const name of Object.keys(FILES)) removeFile(name);
});

const tokenClasses = (page: Page) =>
  page
    .locator('.monaco-editor .view-line span[class*="mtk"]')
    .evaluateAll((els) => new Set(els.flatMap((e) => [...e.classList].filter((c) => c.startsWith("mtk")))).size);

const hasWorker = (page: Page, name: string) => page.workers().some((w) => w.url().includes(name));

test("F1: each language is coloured, and the JSON and CSS workers start", async ({ page }) => {
  test.setTimeout(180_000);
  await installTtProbe(page);
  const card = await spawnFreshGitSession(page);
  const sid = String(await card.getAttribute("data-session-id"));
  await forceTtMode(page, "enforce");
  // Files are opened from the mounted session: a cold load of `/session/:id/editor` stays on the chat
  // layout on develop (monaco-lazy-load.spec.ts fails on that too), which is not what this checks.
  await page.goto(`/session/${sid}`);
  await expect(page.getByRole("radio", { name: "Chat" })).toBeVisible({ timeout: 30_000 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  for (const name of Object.keys(FILES)) {
    await page.evaluate((url) => history.pushState(null, "", url), `/session/${sid}/editor?file=${encodeURIComponent(name)}`);
    await expect(page.getByRole("tab", { name, selected: true })).toBeVisible({ timeout: 45_000 });
    await expect(page.locator(".monaco-editor .view-lines")).toContainText("probe", { timeout: 45_000 });
    await expect.poll(() => tokenClasses(page), { message: `${name}: token classes`, timeout: 20_000 }).toBeGreaterThanOrEqual(2);
    if (name.endsWith(".json")) await expect.poll(() => hasWorker(page, "json.worker"), { timeout: 20_000 }).toBe(true);
    if (name.endsWith(".css")) await expect.poll(() => hasWorker(page, "css.worker"), { timeout: 20_000 }).toBe(true);
    const { violations } = await readTtProbe(page);
    expect(violations, `${name}: ${JSON.stringify(violations)}`).toEqual([]);
  }
  expect(errors, errors.join("\n")).toEqual([]);
});
