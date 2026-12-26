/**
 * Browser E2E — Self-Improvement Memory plugin (change: add-self-improvement-memory).
 *
 * Covers test-plan #F13–#F19 (tasks 8.4–8.10), adapted to the page of
 * redesign-sim-page-and-agent-checks, plus that change's #F1–#F5. SIM records are plain JSON files,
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

  const row = (page: Page, name: string) => page.locator(`[data-testid="sim-problem-row"][data-problem-id="${problemId(name)}"]`);
  const group = (page: Page, g: "needs" | "waiting" | "finished") => page.getByTestId(`sim-group-${g}`);
  /** A machine-local agent job, as the server and the extension leave it behind. No model runs. */
  function putJob(a: ReturnType<typeof attempt>, files: Record<string, unknown>): void {
    const id = `j-${String(++seq).padStart(26, "0")}`;
    const at = new Date().toISOString();
    const dir = `${agentSim()}/state/${sha1(`${REPO}/.git`)}/jobs/${id}`;
    putJson(`${dir}/job.json`, {
      id, kind: "check", at, checkout: REPO, cwd: REPO, attempt: a.id, prediction: 0, predicted: a.predicted[0], problemId: a.problemId,
      note: { problem: a.problemName, cause: a.rationale, change: a.what, files: a.files, recordedAt: a.at }, seenEvents: [], spawnToken: "e2e",
    });
    for (const [name, value] of Object.entries(files)) putJson(`${dir}/${name}.json`, { at, ...(value as object) });
  }
  const oracle = { predicted: [{ kind: "oracle", value: "npm test" }] };

  test("F13 the project lists 2 problems, all projects lists 1", async ({ page }) => {
    putAttempt(attempt("Premature completion"));
    putAttempt(attempt("Skipped kb lookup"));
    putAttempt(attempt("Global settings drift", { files: ["settings.json"] }), "global");
    await openSim(page);
    await expect(page.getByTestId("sim-problem-row")).toHaveCount(2);
    await page.getByTestId("sim-scope").selectOption("global");
    await expect(page.getByTestId("sim-page")).toHaveAttribute("data-scope", "global");
    await expect(page.getByTestId("sim-problem-row")).toHaveCount(1);
    await expect(page.getByTestId("sim-problem-row")).toContainText("Global settings drift");
  });

  test("F14 each try shows its own model; an automatic result says where it was found", async ({ page }) => {
    const a1 = attempt("Two models", { provenance: { projectName: "e2e-sim", model: "faux-1" } });
    const a2 = attempt("Two models", { provenance: { projectName: "e2e-sim", model: "faux-2" } });
    putAttempt(a1);
    putAttempt(a2);
    putJson(`${agentSim()}/state/${sha1(`${REPO}/.git`)}/outcomes/${a1.id}.json`, {
      attempt: a1.id,
      computedAt: "2026-11-29T00:00:00.000Z",
      predictions: [{ result: "fixed", source: "recurrence", counts: { nb: 20, cb: 3, na: 20, ca: 0 }, frozenAt: "2026-11-29T00:00:00.000Z" }],
    });
    await openSim(page);
    const cards = page.getByTestId("sim-attempt");
    await expect(cards).toHaveCount(2);
    await expect(page.getByTestId("sim-attempt-meta").first()).toContainText("faux-2");
    await cards.nth(1).locator("summary").click();
    await expect(cards.nth(1).getByTestId("sim-attempt-meta")).toContainText("faux-1");
    await expect(cards.nth(1).getByTestId("sim-result")).toHaveText("Worked");
    await expect(cards.nth(1).getByTestId("sim-outcome-source")).toContainText("on this computer");
  });

  test("F15 a note added to P and an ignored edit → P has 2 tries, no edits are left", async ({ page }) => {
    putAttempt(attempt("problem-p"));
    putDraft("d-01je2edraft001", ".pi/skills/x/SKILL.md");
    putDraft("d-01je2edraft002", "AGENTS.md");
    await openSim(page);
    await page.getByTestId("sim-edits-row").click();
    const rows = page.getByTestId("sim-draft-row");
    await expect(rows).toHaveCount(2);
    const first = page.locator('[data-testid="sim-draft-row"][data-draft-id="d-01je2edraft001"]');
    await first.getByTestId("sim-draft-link").click();
    await first.getByTestId("sim-link-existing").selectOption({ label: "Problem p" });
    await first.getByTestId("sim-link-rationale").fill("the skill lacked a verify step");
    await first.getByTestId("sim-link-predict").fill("err:bash:enoent");
    await first.getByTestId("sim-link-submit").click();
    await expect(rows).toHaveCount(1);
    await rows.first().getByTestId("sim-draft-dismiss").click();
    await expect(rows).toHaveCount(0);
    await expect(page.getByTestId("sim-problem-row")).toHaveCount(1);
    await row(page, "problem-p").click();
    await expect(page.getByTestId("sim-attempt")).toHaveCount(2);
    await expect(page.getByTestId("sim-attempt-meta").first()).toContainText("You wrote this note.");
  });

  test("F16 / F3 don't share, reload, share: Needs you → Finished → Did these work?", async ({ page }) => {
    putAttempt(attempt("Web fix", { trust: "web-derived" }));
    await openSim(page);
    await expect(group(page, "needs").getByTestId("sim-problem-row")).toContainText("Web fix");
    await page.getByTestId("sim-decline").click();
    await expect(group(page, "finished").getByTestId("sim-problem-row")).toHaveCount(1);
    await page.reload();
    await expect(group(page, "finished").getByTestId("sim-problem-row")).toContainText("Web fix", { timeout: 30_000 });
    await expect(group(page, "needs")).toHaveCount(0);
    await row(page, "Web fix").click();
    await expect(page.getByTestId("sim-attempt")).toContainText("for Web fix");
    await page.getByTestId("sim-approve").click();
    await expect(group(page, "waiting").getByTestId("sim-problem-row")).toContainText("Web fix");
  });

  test("F17 an answer and an undone change survive a reload", async ({ page }) => {
    putAttempt(attempt("Mark me"));
    await openSim(page);
    await page.getByTestId("sim-answer-missed").click();
    await expect(page.getByTestId("sim-result").first()).toHaveText("Didn't work");
    await page.getByRole("button", { name: /More actions for Mark me/ }).click();
    await page.getByTestId("sim-revert").click();
    const card = page.getByTestId("sim-attempt").first();
    await expect(card).toHaveAttribute("data-status", "reverted");
    await page.reload();
    await expect(card).toHaveAttribute("data-status", "reverted", { timeout: 30_000 });
    await expect(card.getByTestId("sim-result")).toHaveText("Didn't work");
    await expect(card.getByTestId("sim-outcome-source")).toHaveAttribute("data-source", "manual");
  });

  test("F18 combining A (2 tries) with B (1) leaves B with 3, A gone", async ({ page }) => {
    putAttempt(attempt("Problem A"));
    putAttempt(attempt("Problem A"));
    putAttempt(attempt("Problem B"));
    await openSim(page);
    await row(page, "Problem A").click();
    await page.getByRole("button", { name: /More actions for Problem A/ }).click();
    await page.getByTestId("sim-merge-open").click();
    await page.getByTestId("sim-merge-select").selectOption(problemId("Problem B"));
    await page.getByTestId("sim-merge-apply").click();
    await expect(page.getByTestId("sim-problem-row")).toHaveCount(1);
    await expect(row(page, "Problem B").getByTestId("sim-problem-attempts")).toHaveText("3 tries");
    await expect(page.getByTestId("sim-problem-detail")).toHaveAttribute("data-problem-id", problemId("Problem B"));
  });

  test("F19 the sidebar row counts what needs the user, else the fixes; no row without records", async ({ page }) => {
    putAttempt(attempt("Row one"));
    putAttempt(attempt("Row two"));
    putDraft("d-01je2edraft003", "AGENTS.md");
    await ensurePinned(page, EMPTY);
    await page.goto("/");
    const count = folderCard(page, REPO).getByTestId("folder-sim-count");
    await expect(count).toHaveText("1 needs you", { timeout: 30_000 });
    const emptyCard = folderCard(page, EMPTY);
    await expect(emptyCard).toBeVisible();
    // The populated folder's row has rendered, so the empty folder's fetch had time to settle too.
    await expect(emptyCard.getByTestId("folder-sim-section")).toHaveCount(0);
    inContainer(`rm -rf ${agentSim()}/state`);
    await page.reload();
    await expect(count).toHaveText("2 fixes", { timeout: 30_000 });
  });

  // Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #F1 #F2 #F4 #F5 (#F3 above).
  for (const width of [768, 1440]) {
    test(`F1 a 60-character name without spaces doesn't cover the details at ${width}px`, async ({ page }) => {
      putAttempt(attempt("x".repeat(60)));
      await page.setViewportSize({ width, height: 900 });
      await openSim(page);
      await expect(page.getByTestId("sim-problem-detail")).toBeVisible();
      const list = await page.getByTestId("sim-list").boundingBox();
      const item = await page.getByTestId("sim-item").boundingBox();
      if (!list || !item) throw new Error("list and details must both be visible");
      expect(list.x + list.width).toBeLessThanOrEqual(item.x + 1);
      for (const id of ["sim-list", "sim-item", "sim-page"])
        expect(await page.getByTestId(id).evaluate((e) => e.scrollWidth - e.clientWidth), id).toBeLessThanOrEqual(0);
    });
  }

  test("F2 on a phone either the list or one note is shown", async ({ page }) => {
    putAttempt(attempt("First"));
    putAttempt(attempt("Second"));
    await page.setViewportSize({ width: 375, height: 800 });
    await openSim(page);
    await expect(page.getByTestId("sim-list")).toBeVisible();
    await expect(page.getByTestId("sim-item")).toBeHidden();
    await row(page, "First").click();
    await expect(page.getByTestId("sim-problem-detail")).toContainText("for First");
    await expect(page.getByTestId("sim-list")).toBeHidden();
    await page.getByTestId("sim-all-fixes").click();
    await expect(page.getByTestId("sim-list")).toBeVisible();
    await expect(page.getByTestId("sim-item")).toBeHidden();
  });

  test("F4 saving a suggestion stores it as the user's result", async ({ page }) => {
    const a = attempt("Suggested", oracle);
    putAttempt(a);
    putJob(a, { suggestion: { verdict: "fixed", reason: "The command passes." }, end: { reason: "settled" } });
    await openSim(page);
    await expect(page.getByTestId("sim-agent-suggestion")).toContainText("The command passes.");
    await expect(page.getByTestId("sim-prediction")).toHaveAttribute("data-result", "pending");
    await page.getByTestId("sim-agent-accept").click();
    await expect(page.getByTestId("sim-result")).toHaveText("Worked");
    await page.reload();
    await expect(page.getByTestId("sim-result")).toHaveText("Worked", { timeout: 30_000 });
    await expect(page.getByTestId("sim-outcome-source")).toHaveAttribute("data-source", "manual");
    await expect(page.getByTestId("sim-agent-suggestion")).toHaveCount(0);
  });

  test("F5 ignoring a suggestion of an ended session leaves the result open", async ({ page }) => {
    const a = attempt("Ignored", oracle);
    putAttempt(a);
    putJob(a, { claim: { sessionId: "gone", pid: 1 }, suggestion: { verdict: "missed", reason: "Still fails.", next: "Name it." }, end: { reason: "session-ended" } });
    await openSim(page);
    await page.getByTestId("sim-agent-ignore").click();
    await expect(page.getByTestId("sim-agent-suggestion")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("sim-prediction")).toHaveAttribute("data-result", "pending", { timeout: 30_000 });
    await expect(page.getByTestId("sim-status").first()).toHaveText("Not checked yet");
    await expect(page.getByTestId("sim-agent-suggestion")).toHaveCount(0);
  });
});
