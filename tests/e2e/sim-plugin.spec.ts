/**
 * Browser E2E — Self-Improvement Memory plugin (change: add-self-improvement-memory).
 *
 * Covers test-plan #F13–#F19 (tasks 8.4–8.10). SIM records are plain JSON files,
 * so every scenario seeds them OUT-OF-BAND inside the harness container
 * (`docker exec`, exemplar tests/e2e/skill-atlas.spec.ts) into a dedicated git
 * repo `/tmp/e2e-sim` (+ an empty `/tmp/e2e-sim-empty`) and the container's
 * global store `$HOME/.pi/agent/sim`. Both are wiped on entry and exit, so the
 * spec is self-isolating across runs. Port + compose project come from
 * `.pi-test-harness.json` — never hardcoded.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { expect, type Page, test } from "./fixtures.js";
import { folderCard, gotoDashboard, pinDirectory } from "./helpers/index.js";
import { harnessProject } from "./lifecycle.js";

const REPO = "/tmp/e2e-sim";
const EMPTY = "/tmp/e2e-sim-empty";

const encodeFolderPath = (cwd: string) =>
  Buffer.from(cwd, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const simUrl = (cwd = REPO) => `/folder/${encodeFolderPath(cwd)}/sim`;
const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");
const problemId = (name: string) => `p-${sha1(name.toLowerCase().trim().replace(/\s+/g, " ")).slice(0, 12)}`;

let containerId: string | undefined;
function inContainer(script: string): string {
  if (!containerId) {
    containerId = execFileSync("docker", ["ps", "-q", "--filter", `label=com.docker.compose.project=${harnessProject()}`], {
      encoding: "utf8",
      timeout: 30_000,
    })
      .trim()
      .split("\n")[0];
    if (!containerId) throw new Error(`no running container for compose project ${harnessProject()}`);
  }
  return execFileSync("docker", ["exec", containerId, "sh", "-c", script], { encoding: "utf8", timeout: 60_000 }).trim();
}

/** Write a JSON file inside the container (base64 → no quoting issues). */
function putJson(file: string, value: unknown): void {
  const b64 = Buffer.from(JSON.stringify(value)).toString("base64");
  inContainer(`mkdir -p "$(dirname "${file}")" && echo ${b64} | base64 -d > "${file}"`);
}

let seq = 0;
function attempt(name: string, over: Record<string, unknown> = {}) {
  seq++;
  return {
    schema: "sim/1",
    id: `a-01je2e${String(seq).padStart(8, "0")}`,
    problemId: problemId(name),
    problemName: name,
    at: `2026-11-${String(10 + seq).padStart(2, "0")}T10:00:00.000Z`,
    what: `fix ${seq} for ${name}`,
    files: [".pi/skills/x/SKILL.md"],
    rationale: `root cause ${seq}`,
    predicted: [{ kind: "signature", value: "err:bash:enoent" }],
    provenance: { projectName: "e2e-sim", model: "faux-1", provider: "faux" },
    trust: "agent",
    backfilled: false,
    ...over,
  };
}

const home = () => inContainer("echo $HOME");
const agentSim = () => `${home()}/.pi/agent/sim`;

function putAttempt(a: ReturnType<typeof attempt>, scope: "project" | "global" = "project"): void {
  putJson(`${scope === "project" ? `${REPO}/.pi/sim` : agentSim()}/attempts/${a.id}.json`, a);
}
function putDraft(id: string, path: string): void {
  putJson(`${agentSim()}/state/${sha1(REPO)}/unlinked/${id}.json`, {
    id, path, scope: "project", tool: "edit", sessionId: "s", at: "2026-11-28T10:00:00.000Z", provenance: { projectName: "e2e-sim", model: "faux-1" },
  });
}

function reset(): void {
  inContainer(
    `rm -rf ${REPO} ${EMPTY} "$HOME/.pi/agent/sim" && for d in ${REPO} ${EMPTY}; do mkdir -p $d/.pi/skills/x && echo hello > $d/.pi/skills/x/SKILL.md && git -C $d init -q; done`,
  );
}

async function ensurePinned(page: Page, cwd: string): Promise<void> {
  const res = await page.request.get("/api/pinned-dirs");
  const body = (await res.json()) as { data?: string[] };
  if (!(body.data ?? []).includes(cwd)) await pinDirectory(page, cwd);
}

async function openSim(page: Page): Promise<void> {
  await page.goto(simUrl());
  await expect(page.getByTestId("sim-page")).toBeVisible({ timeout: 30_000 });
}

test.describe("SIM plugin", () => {
  test.beforeAll(() => reset());
  test.afterAll(() => {
    inContainer(`rm -rf ${REPO}/.pi/sim ${EMPTY}/.pi/sim "$HOME/.pi/agent/sim"`);
  });
  test.beforeEach(async ({ page }) => {
    inContainer(`rm -rf ${REPO}/.pi/sim "$HOME/.pi/agent/sim"`);
    await gotoDashboard(page);
    await ensurePinned(page, REPO);
  });

  test("F13 project tab lists 2 problems, global tab lists 1", async ({ page }) => {
    putAttempt(attempt("Premature completion"));
    putAttempt(attempt("Skipped kb lookup"));
    putAttempt(attempt("Global settings drift", { files: ["settings.json"] }), "global");
    await openSim(page);
    await expect(page.getByTestId("sim-problem-row")).toHaveCount(2);
    await page.getByTestId("sim-scope-global").click();
    await expect(page.getByTestId("sim-page")).toHaveAttribute("data-scope", "global");
    await expect(page.getByTestId("sim-problem-row")).toHaveCount(1);
    await expect(page.getByTestId("sim-problem-row")).toContainText("Global settings drift");
  });

  test("F14 attempts show their own model chip; automatic outcome labelled local evidence", async ({ page }) => {
    const a1 = attempt("Model chips", { provenance: { projectName: "e2e-sim", model: "faux-1" } });
    const a2 = attempt("Model chips", { provenance: { projectName: "e2e-sim", model: "faux-2" } });
    putAttempt(a1);
    putAttempt(a2);
    putJson(`${agentSim()}/state/${sha1(`${REPO}/.git`)}/outcomes/${a1.id}.json`, {
      attempt: a1.id,
      computedAt: "2026-11-29T00:00:00.000Z",
      predictions: [{ result: "fixed", source: "recurrence", counts: { nb: 20, cb: 3, na: 20, ca: 0 }, frozenAt: "2026-11-29T00:00:00.000Z" }],
    });
    await openSim(page);
    await page.getByTestId("sim-problem-row").first().click();
    const cards = page.getByTestId("sim-attempt");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0).getByTestId("sim-model-chip")).toHaveText("faux-1");
    await expect(cards.nth(1).getByTestId("sim-model-chip")).toHaveText("faux-2");
    await expect(cards.nth(0).getByTestId("sim-prediction-result")).toHaveText("fixed");
    await expect(cards.nth(0).getByTestId("sim-outcome-source")).toContainText("local evidence");
  });

  test("F15 link draft 1 to P, dismiss draft 2 → P shows the attempt, queue empty", async ({ page }) => {
    putAttempt(attempt("Problem P"));
    putDraft("d-01je2edraft001", ".pi/skills/x/SKILL.md");
    putDraft("d-01je2edraft002", "AGENTS.md");
    await openSim(page);
    await page.getByTestId("sim-tab-review").click();
    const rows = page.getByTestId("sim-draft-row");
    await expect(rows).toHaveCount(2);
    const first = page.locator('[data-testid="sim-draft-row"][data-draft-id="d-01je2edraft001"]');
    await first.getByTestId("sim-draft-link").click();
    await first.getByTestId("sim-link-problem").fill("Problem P");
    await first.getByTestId("sim-link-rationale").fill("the skill lacked a verify step");
    await first.getByTestId("sim-link-predict").fill("err:bash:enoent");
    await first.getByTestId("sim-link-submit").click();
    await expect(rows).toHaveCount(1);
    await page.locator('[data-testid="sim-draft-row"][data-draft-id="d-01je2edraft002"]').getByTestId("sim-draft-dismiss").click();
    await expect(rows).toHaveCount(0);
    await page.getByTestId("sim-tab-problems").click();
    await page.getByTestId("sim-problem-row").first().click();
    await expect(page.getByTestId("sim-attempt")).toHaveCount(2);
    await expect(page.getByTestId("sim-trust-chip")).toContainText("linked by user");
  });

  test("F16 approving a web-derived attempt removes it from the withheld queue", async ({ page }) => {
    putAttempt(attempt("Web fix", { trust: "web-derived" }));
    await openSim(page);
    await page.getByTestId("sim-tab-review").click();
    const withheld = page.getByTestId("sim-withheld-row");
    await expect(withheld).toHaveCount(1);
    await withheld.getByTestId("sim-approve").click();
    await expect(withheld).toHaveCount(0);
    await page.getByTestId("sim-tab-problems").click();
    await page.getByTestId("sim-problem-row").first().click();
    await expect(page.getByTestId("sim-trust-chip")).toHaveText(/approved/);
  });

  test("F17 manual missed + revert survive a reload", async ({ page }) => {
    putAttempt(attempt("Mark me"));
    await openSim(page);
    await page.getByTestId("sim-problem-row").first().click();
    const card = page.getByTestId("sim-attempt").first();
    await card.getByTestId("sim-mark-select").selectOption("missed");
    await expect(card.getByTestId("sim-prediction-result")).toHaveText("missed");
    await card.getByTestId("sim-revert").click();
    await expect(card).toHaveAttribute("data-status", "reverted");
    await page.reload();
    await expect(page.getByTestId("sim-page")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("sim-problem-row").first().click();
    const again = page.getByTestId("sim-attempt").first();
    await expect(again).toHaveAttribute("data-status", "reverted");
    await expect(again.getByTestId("sim-prediction-result")).toHaveText("missed");
    await expect(again.getByTestId("sim-outcome-source")).toHaveText("manual");
  });

  test("F18 merging A (2 attempts) into B (1) leaves B with 3, A gone", async ({ page }) => {
    putAttempt(attempt("Problem A"));
    putAttempt(attempt("Problem A"));
    putAttempt(attempt("Problem B"));
    await openSim(page);
    await page.locator(`[data-testid="sim-problem-row"][data-problem-id="${problemId("Problem A")}"]`).click();
    await page.getByTestId("sim-merge-select").selectOption(problemId("Problem B"));
    await page.getByTestId("sim-merge-apply").click();
    const rows = page.getByTestId("sim-problem-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute("data-problem-id", problemId("Problem B"));
    await expect(rows.first().getByTestId("sim-problem-attempts")).toHaveText("3 attempts");
  });

  test("F19 sidebar row shows counts for a folder with records, none for one without", async ({ page }) => {
    putAttempt(attempt("Row one", { at: "2026-11-01T00:00:00.000Z" }));
    putJson(`${agentSim()}/state/${sha1(`${REPO}/.git`)}/outcomes/a-01je2e${String(seq).padStart(8, "0")}.json`, {
      attempt: `a-01je2e${String(seq).padStart(8, "0")}`,
      computedAt: "2026-11-29T00:00:00.000Z",
      predictions: [{ result: "fixed", source: "recurrence", frozenAt: "2026-11-29T00:00:00.000Z" }],
    });
    putAttempt(attempt("Row two"));
    putDraft("d-01je2edraft003", "AGENTS.md");
    await ensurePinned(page, EMPTY);
    await page.goto("/");
    const row = folderCard(page, REPO).getByTestId("folder-sim-count");
    await expect(row).toHaveText("2 problems · 1 pending · 1 unlinked", { timeout: 30_000 });
    const emptyCard = folderCard(page, EMPTY);
    await expect(emptyCard).toBeVisible();
    // The populated folder's row has rendered, so the empty folder's fetch had time to settle too.
    const emptyRow = emptyCard.getByTestId("folder-sim-section");
    await expect(emptyRow).toHaveCount(0);
  });
});
