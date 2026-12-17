import { expect, test } from "./fixtures.js";
import { byTestId, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

// ─────────────────────────────────────────────────────────────────────────
// auto-canvas — client canvas surface (change: auto-canvas, Sections 6–7).
//
// Drives the REAL server-side detect / declare pipeline (built + green) via
// faux scenarios that emit a `write` deliverable (DOC detect → canvas_intent)
// or a `canvas` declare tool call (→ canvas_server_chip). Asserts the client
// canvas surface consumes those broadcasts.
//
// Faux scenarios (qa/fixtures/faux-scenarios.ts):
//   canvas-write-md          — write report.md → canvas_intent eager+settle
//   canvas-declare-server    — canvas({server,5173}) → canvas_server_chip
//   canvas-declare-url       — canvas({url, youtu.be/…}) → canvas_intent url
//
// Client testids (packages/client/src/components/CanvasDriver.tsx): canvas-chip-tray ·
// canvas-file-chip. The declared server is the composer dock's Preview lane
// (PreviewLane.tsx): composer-dock-lane-preview · composer-dock-preview-open ·
// composer-dock-preview-status (see change: move-canvas-server-chip-to-dock-lane).
// Split surface testids: split-editor-pane · split-chat-pane (SplitWorkspace.tsx).
// ─────────────────────────────────────────────────────────────────────────

type Page = import("@playwright/test").Page;
/** The expanded dock's Preview lane (a fresh session's dock is expanded). */
const previewLane = (page: Page) => page.getByTestId("composer-dock-lane-preview");
const previewOpen = (page: Page) => previewLane(page).getByTestId("composer-dock-preview-open");
const previewStatus = (page: Page) => previewLane(page).getByTestId("composer-dock-preview-status");

test.describe("auto-canvas — desktop side-by-side (S23)", () => {
  test("a written deliverable opens the canvas side-by-side, chat stays usable", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    const card = await spawnFreshGitSession(page);
    await card.click();

    await sendPrompt(page, "[[faux:canvas-write-md]] go");

    // Desktop tier → auto-open in the split; chat pane co-mounted (usable).
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("split-chat-pane")).toBeVisible();
    // Composer still present → chat usable.
    await expect(page.getByPlaceholder(/message/i).first()).toBeVisible();
  });
});

test.describe("auto-canvas — mobile chip, no yank (S25)", () => {
  test("a written deliverable surfaces a tap-to-open chip; chat stays active", async ({ page }) => {
    // Spawn at the default (desktop) width — the onboarding/spawn flow needs it —
    // then resize to the mobile predicate so the canvas GATE is what's exercised.
    const card = await spawnFreshGitSession(page);
    await card.click();
    await page.setViewportSize({ width: 767, height: 800 });

    await sendPrompt(page, "[[faux:canvas-write-md]] go");

    // Mobile predicate (<768w) → NO auto-open; a chip is surfaced instead.
    await expect(page.getByTestId("canvas-file-chip")).toBeVisible({ timeout: 30_000 });
    // Chat is NOT yanked away — the editor split pane must not be present.
    await expect(page.getByTestId("split-editor-pane")).toHaveCount(0);
    // Composer still active.
    await expect(page.getByPlaceholder(/message/i).first()).toBeVisible();
  });
});

test.describe("auto-canvas — eager-open immediate (S26)", () => {
  test("the canvas opens on the first mid-turn write (no turn-end wait)", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const card = await spawnFreshGitSession(page);
    await card.click();

    await sendPrompt(page, "[[faux:canvas-write-md]] go");

    // Eager broadcast fires on the FIRST qualifying write, before the turn's
    // trailing "report written" text lands — the split opens promptly.
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 30_000 });
  });
});

test.describe("auto-canvas — Preview lane, no pre-tap fetch (S29)", () => {
  test("a {kind:server} declare adds the Preview lane without probing before Open", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });

    // Fail the run if the client probes the live-server start endpoint BEFORE
    // the human tap (Decision 4 / CONTRACT 1 — no auto-fetch of agent input).
    let preTapProbe = false;
    let tapped = false;
    // Any allowlist-add (POST /api/live-server/**) OR proxied probe (/live/**)
    // before the tap is a pre-confirm fetch of agent-supplied input (SSRF).
    await page.route("**/api/live-server/**", (route) => {
      if (!tapped && route.request().method() === "POST") preTapProbe = true;
      route.continue();
    });
    await page.route("**/live/**", (route) => {
      if (!tapped) preTapProbe = true;
      route.continue();
    });

    const card = await spawnFreshGitSession(page);
    await card.click();

    await sendPrompt(page, "[[faux:canvas-declare-server]] go");

    await expect(previewLane(page)).toBeVisible({ timeout: 30_000 });
    await expect(previewLane(page)).toContainText("127.0.0.1:5173");
    expect(preTapProbe, "no live-server probe may fire before Open").toBe(false);

    // Open routes through the LiveServerViewer loopback-probe path.
    tapped = true;
    await previewOpen(page).click();
    await expect(byTestId(page, "sendButton")).toBeVisible(); // sanity: app alive
  });
});

test.describe("auto-canvas — Preview lane expires at turn boundary (S32)", () => {
  test("the Preview lane leaves after the turn ends", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:canvas-declare-server]] go");
    await expect(previewLane(page)).toBeVisible({ timeout: 30_000 });
    // Drive a second, non-declaring turn → the server broadcasts chip expiry
    // (`canvas_server_chip{expire:true}`); the client drops the lane (S32).
    await sendPrompt(page, "[[faux:plain-text]] go");
    await expect(previewLane(page)).toHaveCount(0, { timeout: 15_000 });
  });
});

test.describe("auto-canvas — Preview Open refused → not running (S30)", () => {
  test("Open for a dead port shows 'not running', no iframe", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const card = await spawnFreshGitSession(page);
    await card.click();

    await sendPrompt(page, "[[faux:canvas-declare-server-dead]] go");
    await expect(previewLane(page)).toBeVisible({ timeout: 30_000 });
    await expect(previewLane(page)).toContainText("127.0.0.1:59321");

    // Open → the loopback probe is refused (nothing listens on 59321) → the lane
    // shows "server not running" and NEVER opens the live-server iframe.
    await previewOpen(page).click();
    await expect(previewStatus(page)).toContainText(/not running/i, {
      timeout: 15_000,
    });
    await expect(page.getByTestId("live-iframe")).toHaveCount(0);
  });
});

test.describe("auto-canvas — Preview Open unresponsive → not responding (S31)", () => {
  test("Open for a hung port shows 'not responding', no iframe", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });

    // A port that ACCEPTS the allowlist-add but whose proxied probe never
    // responds is simulated by DELAYING the same-origin proxy path `/live/:id/*`
    // past the client's 3000ms abort. The `/api/live-server/start` call (a
    // different path) is left untouched, so the allowlist-add succeeds and the
    // hang is purely on the probe fetch — exactly the S31 fault.
    await page.route("**/live/**", async (route) => {
      await new Promise((r) => setTimeout(r, 3500));
      await route.continue();
    });

    const card = await spawnFreshGitSession(page);
    await card.click();

    await sendPrompt(page, "[[faux:canvas-declare-server]] go");
    await expect(previewLane(page)).toBeVisible({ timeout: 30_000 });
    await previewOpen(page).click();

    // Client AbortController fires at 3000ms → "server not responding", no iframe.
    await expect(previewStatus(page)).toContainText(/not responding/i, {
      timeout: 15_000,
    });
    await expect(page.getByTestId("live-iframe")).toHaveCount(0);
  });
});

test.describe("auto-canvas — per-session restore (S27)", () => {
  // Session A opens a canvas; switching B→A restores A's canvas. Requires two
  // sessions and a reliable switch gesture; the restore effect (CanvasDriver
  // re-runs its gated open when the selected session's canvas key changes) is
  // unit-covered in canvas-gate.test.ts. Left as a fleshed-out fixme for the
  // harness run (two-session switching is environment-timing sensitive).
  test("A's canvas is restored after switching away and back", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const cardA = await spawnFreshGitSession(page);
    await cardA.click();
    await sendPrompt(page, "[[faux:canvas-write-md]] go");
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 30_000 });

    const cardB = await spawnFreshGitSession(page);
    await cardB.click();
    // B has no canvas → its split is closed (per-session state).
    await expect(page.getByTestId("split-editor-pane")).toHaveCount(0, { timeout: 15_000 });
    // Switch back to A and assert its canvas is restored (the CanvasDriver
    // restore effect re-runs its gated open when A's canvas key re-selects).
    await cardA.click();
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("auto-canvas — URL deep-link coexists (S28)", () => {
  test("the /session/:id/editor deep-link still opens the editor pane", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const card = await spawnFreshGitSession(page);
    await card.click();
    // Open a real fixture file via the deep-link route (unchanged by canvas).
    const sessionId = await card.getAttribute("data-session-id");
    expect(sessionId).toBeTruthy();
    await page.goto(`/session/${sessionId}/editor?file=README.md`);
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 30_000 });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// non-disruptive-file-open (test-plan F12/F13/F14/F15/F19).
//
// Layers the NEW opener contract onto the proven auto-canvas faux harness:
//   · agent canvas opens are BACKGROUND when the editor is already shown (no
//     focus steal, target arrives unread with a dot) — mode stays put;
//   · from `closed` the agent open reveals split + activates (nothing to
//     protect);
//   · the mobile chip tap is FOREGROUND (target opens active, not unread);
//   · reduced-motion shows the dot but runs no pulse.
// `canvas-write-md` writes report.md → canvas_intent. Unread dot testid:
// `unread-dot` (EditorTabs.tsx); `data-pulse` gates the animation.
// ─────────────────────────────────────────────────────────────────────────
test.describe("non-disruptive-file-open — agent opens are non-disruptive", () => {
  // Seed a reading context WITHOUT a page reload (a hard `goto` leaves the
  // composer disabled, so the follow-up faux never sends). An agent URL declare
  // from `closed` reveals split + activates the url tab — that active tab is the
  // "reading" context the next background write must not steal.
  async function openReadingContext(page: import("@playwright/test").Page) {
    await sendPrompt(page, "[[faux:canvas-declare-url]] go");
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 30_000 });
    // The url tab is active; nothing is unread yet.
    await expect(page.getByTestId("unread-dot")).toHaveCount(0, { timeout: 15_000 });
  }

  test("F12: an agent write while a tab is active keeps it active; report.md arrives unread", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const card = await spawnFreshGitSession(page);
    await card.click();
    await openReadingContext(page);

    // Agent writes report.md → BACKGROUND open (editor already shown).
    await sendPrompt(page, "[[faux:canvas-write-md]] go");

    // report.md arrives unread (dot); the previously-active tab keeps focus
    // (report.md is NOT the selected tab — no focus steal).
    await expect(page.getByTestId("unread-dot")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("tab", { selected: true })).not.toContainText("report.md");
    await expect(page.getByTestId("split-editor-pane")).toBeVisible();
  });

  test("F13: agent canvas from closed reveals split with report.md active", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const card = await spawnFreshGitSession(page);
    await card.click();

    // Nothing open (closed) → the agent open reveals split AND activates.
    await sendPrompt(page, "[[faux:canvas-write-md]] go");
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("tab", { selected: true })).toContainText("report.md", { timeout: 15_000 });
    // Revealed from closed → NOT unread (it is the active tab).
    await expect(page.getByTestId("unread-dot")).toHaveCount(0);
  });

  test("F14: mobile agent canvas surfaces the chip naming report.md, no yank", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await page.setViewportSize({ width: 767, height: 800 });

    await sendPrompt(page, "[[faux:canvas-write-md]] go");
    const chip = page.getByTestId("canvas-file-chip");
    await expect(chip).toBeVisible({ timeout: 30_000 });
    await expect(chip).toContainText("report.md");
    await expect(page.getByTestId("split-editor-pane")).toHaveCount(0); // no yank
  });

  test("F15: mobile chip tap opens report.md as the active tab (foreground, not unread)", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await page.setViewportSize({ width: 767, height: 800 });

    await sendPrompt(page, "[[faux:canvas-write-md]] go");
    const chip = page.getByTestId("canvas-file-chip");
    await expect(chip).toBeVisible({ timeout: 30_000 });

    // Tap = foreground → report.md opens active, NOT unread.
    await chip.click();
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("tab", { selected: true })).toContainText("report.md", { timeout: 15_000 });
    await expect(page.getByTestId("unread-dot")).toHaveCount(0);
  });

  test("F19: reduced-motion shows the unread dot but runs no pulse", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1200, height: 800 });
    const card = await spawnFreshGitSession(page);
    await card.click();
    await openReadingContext(page);

    await sendPrompt(page, "[[faux:canvas-write-md]] go");
    const dot = page.getByTestId("unread-dot");
    await expect(dot).toBeVisible({ timeout: 30_000 });
    // Dot shows; the pulse animation is gated off under reduced motion.
    await expect(dot).toHaveAttribute("data-pulse", "false");
  });
});

test.describe("auto-canvas — tablet replaces chat (S24)", () => {
  // Tablet (768–1023w, ≥600h) REPLACES chat: full-width canvas, no side-by-side,
  // no chip. `SessionSplitView` passes `replaceChat` to `SplitWorkspace` on the
  // tablet tier, which mounts only the editor pane (no `split-chat-pane`).
  test("canvas replaces chat on tablet, no side-by-side, no chip", async ({ page }) => {
    await page.setViewportSize({ width: 1023, height: 700 });
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:canvas-write-md]] go");
    await expect(page.getByTestId("split-editor-pane")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("split-chat-pane")).toHaveCount(0); // replaced
    await expect(page.getByTestId("canvas-file-chip")).toHaveCount(0); // no chip on tablet
  });
});

// ── move-canvas-server-chip-to-dock-lane (test-plan #X12, #X3) ───────────────

test.describe("Preview lane — declared server in the dock (X12)", () => {
  test("a {kind:server} declare shows title + 127.0.0.1:<port> in the Preview lane; no server chip anywhere", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:canvas-declare-server]] go");
    await expect(previewLane(page)).toBeVisible({ timeout: 30_000 });
    await expect(previewLane(page).getByTestId("composer-dock-preview-address")).toHaveText("127.0.0.1:5173");
    await expect(previewLane(page).getByTestId("composer-dock-preview-title")).not.toBeEmpty();
    await expect(page.locator("[data-testid='canvas-server-chip']")).toHaveCount(0);
    await expect(page.getByTestId("canvas-chip-tray")).toHaveCount(0);
  });

  test("a loopback url declare shows its path in the address", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:canvas-declare-url-loopback]] go");
    await expect(previewLane(page).getByTestId("composer-dock-preview-address")).toHaveText("127.0.0.1:5188/app", { timeout: 30_000 });
    await expect(page.locator("[data-testid='canvas-server-chip']")).toHaveCount(0);
  });
});

test.describe("Preview lane — surfaced row probes only on Open (X3)", () => {
  test("nothing reaches the declared port while the lane and the surfaced row render; Open probes once", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    // A probe = the on-Open `POST /api/live-server/start` (preset registration) plus the proxied
    // capability fetch under `/live/`. Before Open, neither may happen.
    let probes = 0;
    let opened = false;
    let early = 0;
    await page.route("**/api/live-server/start", (route) => {
      if (route.request().method() === "POST") {
        if (opened) probes++;
        else early++;
      }
      return route.continue();
    });
    await page.route("**/live/**", (route) => {
      if (!opened) early++;
      return route.continue();
    });

    const card = await spawnFreshGitSession(page);
    await card.click();
    // Fold the dock (needs a visible lane first: the declare adds Preview).
    await sendPrompt(page, "[[faux:canvas-declare-server]] go");
    await expect(previewLane(page)).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("composer-dock-hide").click();
    const row = page.locator("[data-testid='composer-dock-surface'][data-surface-source='host:preview']");
    await expect(row).toBeVisible();
    await page.waitForTimeout(5_000);
    expect(early, "no request to the declared port before Open").toBe(0);
    opened = true;
    await row.getByTestId("composer-dock-preview-open").click();
    await expect.poll(() => probes, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(1_000);
    expect(probes).toBe(1);
  });
});
