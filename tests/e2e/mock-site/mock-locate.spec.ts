/**
 * L3 — Locate frame + ring line, rendered (self-started mock site, no docker harness).
 * Config: playwright.mock-site.config.ts. See change: add-mock-locate-frame
 * (test-plan F1-F13, E8-E10, E14, E15, X5, P1, P2).
 *
 * P1 / P2 workload: the test-plan names `2026-11-25-automation-inline-editor`, which is not a
 * listed mock on develop (archived). The before/after budget is measured as an A/B on the fixture
 * site instead: Highlights off = no ring line and no clamp observers (the "before" ring cost).
 */

import { expect, type Frame, type FrameLocator, type Page, test } from "@playwright/test";
import { DASH_LOCATE_MOCK, FIXTURE_MOCK, LOCATE_MOCK, PILLS_MOCK, RING_LAB_MOCK, readMarker, SCRIPTED_MOCK, STAGE_MOCK } from "./fixture.js";

const url = (h = "") => `${readMarker().url}/${h ? `#${h}` : ""}`;
const ready = async (page: Page) => { await expect(page.locator(".mk-frame").first()).toBeVisible(); await page.waitForTimeout(300); };
/** Scripted panes load only on Play (redesign-settings-ux-and-onboarding): start one. */
const play = async (page: Page, spec: string) => {
  await page.locator(`[data-mk-play="${spec}"]`).scrollIntoViewIfNeeded();
  await page.locator(`[data-mk-play="${spec}"]`).click();
};
const phone = (page: Page) => page.getByRole("button", { name: "Phone", exact: true }).click();
/** The pane document of an isolated pane (started with Play; scripted panes only exist then). */
async function paneFrame(page: Page, spec: string): Promise<Frame> {
  if (await page.locator(`[data-mk-play="${spec}"]`).count()) await play(page, spec);
  await page.locator(`[id="r-${spec}"]`).first().scrollIntoViewIfNeeded();
  const h = await page.locator(`iframe[data-pane="${spec}"]`).elementHandle({ timeout: 20_000 });
  const f = (await h!.contentFrame())!;
  await f.waitForLoadState();
  return f;
}
const pane = (page: Page, spec: string): FrameLocator => page.frameLocator(`iframe[data-pane="${spec}"]`);
const highlights = (page: Page) => page.getByRole("checkbox", { name: "Highlights" });
type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };

test.afterEach(async ({ page }) => { await page.evaluate(() => localStorage.removeItem("mk-rings")).catch(() => {}); });

// ---------------------------------------------------------------- ring line (F1-F8)

const LAB1 = `${RING_LAB_MOCK}/1/proposed`;
const LAB2 = `${RING_LAB_MOCK}/2/proposed`;

/** Every element box in the pane (ring lines excluded) + the list scroll sizes. */
const layoutOf = (f: Frame) => f.evaluate(() => ({
  boxes: [...document.querySelectorAll("body *")].filter((e) => !e.classList.contains("mk-ring-line")).map((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((v) => Math.round(v * 10) / 10).join(","); }),
  scroll: (() => { const l = document.querySelector("[data-testid=s2]")!; return [l.scrollWidth, l.scrollHeight]; })(),
}));

test("ring never moves layout: boxes and scroll sizes equal with Highlights on / off (F1)", async ({ page }) => {
  await page.goto(url(RING_LAB_MOCK)); await ready(page);
  const f = await paneFrame(page, LAB1);
  await expect(f.locator(".mk-ring-line").first()).toBeVisible();
  const on = await layoutOf(f);
  await highlights(page).uncheck();
  await expect.poll(() => f.evaluate(() => document.documentElement.classList.contains("mk-no-rings"))).toBe(true);
  const off = await layoutOf(f);
  expect(off.boxes).toEqual(on.boxes);
  expect(off.scroll).toEqual(on.scroll);
});

test("ring line paints on top on all four sides (F2)", async ({ page }) => {
  // the pane document itself in a 375-wide viewport tall enough for every ring (an embedded
  // iframe grows to its content asynchronously; points below its current height hit nothing)
  await page.setViewportSize({ width: 375, height: 1000 });
  await page.goto(`${readMarker().url}/?pane=${encodeURIComponent(LAB1)}`);
  const f = page.mainFrame();
  await expect(f.locator(".mk-ring-line")).toHaveCount(3);
  const misses = await f.evaluate(() => {
    const l = document.querySelector("[data-testid=s2]")!; l.scrollTop = l.scrollHeight;
    // elementFromPoint skips pointer-events:none: probe with the line made hit-testable
    const st = document.createElement("style"); st.textContent = ".mk-ring-line{pointer-events:auto!important}"; document.head.append(st);
    const out: string[] = [];
    for (const line of document.querySelectorAll<HTMLElement>(".mk-ring-line")) {
      const r = line.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
      for (const [side, x, y] of [["top", cx, r.top + 1], ["right", r.right - 1, cy], ["bottom", cx, r.bottom - 1], ["left", r.left + 1, cy]] as const)
        if (document.elementFromPoint(x, y) !== line) out.push(`${line.parentElement!.id} ${side}: ${document.elementFromPoint(x, y)?.outerHTML.slice(0, 60)}`);
    }
    st.remove();
    return out;
  });
  expect(misses).toEqual([]);
});

test("a full-width part's line is clamped inside the 375 pane, 4 sides drawn (F3)", async ({ page }) => {
  await page.goto(url(RING_LAB_MOCK)); await ready(page);
  const f = await paneFrame(page, LAB1);
  const r = await f.evaluate(() => {
    const line = document.querySelector<HTMLElement>(`[data-testid=s1]`)!.closest(".mk-ring")!.querySelector<HTMLElement>(".mk-ring-line")!;
    const b = line.getBoundingClientRect(), cs = getComputedStyle(line);
    return { left: b.left, right: b.right, vw: innerWidth, borders: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth] };
  });
  expect(r.vw).toBe(375);
  expect(r.left).toBeGreaterThanOrEqual(0);
  expect(r.right).toBeLessThanOrEqual(375);
  expect(r.borders).toEqual(["2px", "2px", "2px", "2px"]);
});

/** Sample `line` vs `part` boxes on every animation frame while `act` runs. */
async function sampleWhile(f: Frame, partSel: string, act: () => Promise<void>, ms: number): Promise<{ line: Box; part: Box }[]> {
  await f.evaluate(([sel, dur]) => {
    const part = document.querySelector(sel as string)!;
    const line = part.closest(".mk-ring")!.querySelector(".mk-ring-line")!;
    const out: unknown[] = [];
    (window as unknown as { __samples: unknown[] }).__samples = out;
    const end = performance.now() + (dur as number);
    const tick = () => { out.push({ line: line.getBoundingClientRect().toJSON(), part: part.getBoundingClientRect().toJSON() }); if (performance.now() < end) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }, [partSel, ms]);
  await act();
  await f.waitForTimeout(ms + 100);
  return f.evaluate(() => (window as unknown as { __samples: { line: Box; part: Box }[] }).__samples);
}
const encloses = (s: { line: Box; part: Box }) => s.line.left <= s.part.left + 0.5 && s.line.right >= s.part.right - 0.5 && s.line.top <= s.part.top + 0.5 && s.line.bottom >= s.part.bottom - 0.5;

test("line follows its card while a list scrolls (F4)", async ({ page }) => {
  await page.goto(url(RING_LAB_MOCK)); await ready(page);
  const f = await paneFrame(page, LAB2);
  const list = f.locator("[data-testid=s4]");
  await list.scrollIntoViewIfNeeded();
  const box = (await list.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const samples = await sampleWhile(f, "[data-testid=s4-ringed]", async () => { for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, 40); await page.waitForTimeout(60); } }, 700);
  expect(samples.length).toBeGreaterThan(10);
  expect(samples.filter((s) => !encloses(s))).toEqual([]);
  expect(await list.evaluate((l) => l.scrollTop)).toBeGreaterThan(0);
});

test("line follows a part sliding in by a transform transition (F5)", async ({ page }) => {
  await page.goto(url(RING_LAB_MOCK)); await ready(page);
  const f = await paneFrame(page, LAB2);
  const samples = await sampleWhile(f, "[data-testid=slid]", () => f.locator("[data-testid=slide]").click(), 450);
  const xs = samples.map((s) => s.part.left);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(100); // it really slid
  expect(samples.filter((s) => !encloses(s))).toEqual([]);
});

/** Line box vs a clip box (viewport px). */
const lineIn = (f: Frame, part: string, clip: string) => f.evaluate(([p, c]) => {
  const line = document.querySelector(p)!.closest(".mk-ring")!.querySelector(".mk-ring-line")!.getBoundingClientRect();
  const box = document.querySelector(c)!.getBoundingClientRect();
  return { left: line.left >= box.left - 0.5, right: line.right <= box.right + 0.5 };
}, [part, clip]);

test("a ring in a transformed clip box is clamped in the box's scaled space (F3, CodeRabbit)", async ({ page }) => {
  await page.goto(url(RING_LAB_MOCK)); await ready(page);
  const f = await paneFrame(page, LAB2);
  await f.locator("[data-testid=scaled]").scrollIntoViewIfNeeded();
  expect(await lineIn(f, "[data-testid=scaled]", "[data-testid=scaled-clip]")).toEqual({ left: true, right: true });
});

test("a position-only change (margin) re-clamps the line (F3, CodeRabbit)", async ({ page }) => {
  await page.goto(url(RING_LAB_MOCK)); await ready(page);
  const f = await paneFrame(page, LAB2);
  await f.locator("[data-testid=shift]").click();
  await expect.poll(() => lineIn(f, "[data-testid=shifted]", "[data-testid=shift-clip]")).toEqual({ left: true, right: true });
  expect(await f.locator("[data-testid=shifted]").evaluate((e) => e.getBoundingClientRect().left - e.closest("[data-testid=shift-clip]")!.getBoundingClientRect().left)).toBeLessThan(1);
});

test("a ring focused with Highlights off is re-clamped after a layout change (F6, CodeRabbit)", async ({ page }) => {
  await page.goto(url(RING_LAB_MOCK)); await ready(page);
  const f = await paneFrame(page, LAB2);
  await highlights(page).uncheck();
  await expect.poll(() => f.evaluate(() => document.documentElement.classList.contains("mk-no-rings"))).toBe(true);
  await f.locator("[data-testid=shift]").click(); // margin 8 -> 0 while the clamp observers are off
  await page.keyboard.press("Tab");
  await f.evaluate(() => document.querySelector<HTMLElement>("[data-testid=shifted]")!.closest<HTMLElement>(".mk-ring")!.focus());
  expect(await f.evaluate(() => getComputedStyle(document.querySelector("[data-testid=shifted]")!.closest(".mk-ring")!.querySelector(".mk-ring-line")!).display)).toBe("block");
  expect(await lineIn(f, "[data-testid=shifted]", "[data-testid=shift-clip]")).toEqual({ left: true, right: true });
});

test("a ring that stays focused with Highlights off follows a later layout change (F6, CodeRabbit)", async ({ page }) => {
  await page.goto(url(RING_LAB_MOCK)); await ready(page);
  const f = await paneFrame(page, LAB2);
  await highlights(page).uncheck();
  await expect.poll(() => f.evaluate(() => document.documentElement.classList.contains("mk-no-rings"))).toBe(true);
  await page.keyboard.press("Tab");
  await f.evaluate(() => document.querySelector<HTMLElement>("[data-testid=shifted]")!.closest<HTMLElement>(".mk-ring")!.focus());
  // move the focused part to the clip edge without moving focus (style-only change)
  await f.evaluate(() => { (document.querySelector("[data-testid=shifted]")!.closest(".mk-ring")!.parentElement as HTMLElement).style.marginLeft = "0px"; });
  await expect.poll(() => lineIn(f, "[data-testid=shifted]", "[data-testid=shift-clip]")).toEqual({ left: true, right: true });
});

/** Accent colour as computed (resolves the token). */
const accent = (page: Page) => page.evaluate(() => { const d = document.createElement("i"); d.style.color = "var(--mk-accent)"; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
const focusRing = (page: Page, id: string) => page.evaluate((rid) => {
  const ring = document.getElementById(rid)!;
  ring.focus();
  const line = ring.querySelector(".mk-ring-line")!, cs = getComputedStyle(line);
  return { focusVisible: ring.matches(":focus-visible"), width: cs.borderTopWidth, color: cs.borderTopColor, display: cs.display, outline: getComputedStyle(ring).outlineStyle };
}, id);

test("keyboard focus draws a 3px accent line, no UA outline, also with Highlights off (F6)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url(PILLS_MOCK)); await ready(page);
  const id = `r-${PILLS_MOCK}/1/current/1`;
  const acc = await accent(page);
  await page.keyboard.press("Tab"); // keyboard modality: programmatic focus is then :focus-visible
  const on = await focusRing(page, id);
  expect(on).toEqual({ focusVisible: true, width: "3px", color: acc, display: "block", outline: "none" });
  await highlights(page).uncheck();
  await page.keyboard.press("Tab");
  const off = await focusRing(page, id);
  expect(off).toEqual({ focusVisible: true, width: "3px", color: acc, display: "block", outline: "none" });
});

test("Highlights off hides lines, badges and tips everywhere; persisted (F7)", async ({ page }) => {
  await page.goto(url(RING_LAB_MOCK)); await ready(page);
  await highlights(page).uncheck();
  await page.reload(); await ready(page);
  await expect(highlights(page)).not.toBeChecked();
  const f = await paneFrame(page, LAB1);
  await expect(f.locator(".mk-ring-line")).toHaveCount(3); // rendered (hidden), not just loaded
  const shown = await f.evaluate(() => [...document.querySelectorAll(".mk-ring-line, .mk-ring-n")].filter((e) => getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden").length);
  expect(shown).toBe(0);
  // a pane loaded with Highlights off never clamped a line: no ring-line work before first paint
  expect(await f.evaluate(() => [...document.querySelectorAll<HTMLElement>(".mk-ring-line")].map((l) => l.style.inset))).toEqual(["", "", ""]);
  expect(await f.evaluate(() => getComputedStyle(document.querySelector(".mk-ring")!).cursor)).not.toBe("help");
  await f.locator("[data-testid=s1]").hover();
  await expect(f.locator(".mk-tip")).toHaveCount(0);
  await page.goto(url(PILLS_MOCK)); await ready(page);
  const shellShown = await page.evaluate(() => [...document.querySelectorAll(".mk-ring-line, .mk-ring-n")].filter((e) => getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden").length);
  expect(shellShown).toBe(0);
});

test("a ring line passes under the sticky bar (F8)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url(PILLS_MOCK)); await ready(page);
  const ring = page.locator(`[id="r-${PILLS_MOCK}/1/current/1"]`);
  const barH = await page.locator(".mk-bar").evaluate((b) => b.getBoundingClientRect().height);
  const top = await ring.evaluate((r) => r.getBoundingClientRect().top + scrollY);
  await page.evaluate((y) => scrollTo(0, y), top - barH / 2);
  const hit = await ring.evaluate((r) => {
    const line = r.querySelector<HTMLElement>(".mk-ring-line")!;
    line.style.pointerEvents = "auto";
    const b = line.getBoundingClientRect();
    const el = document.elementFromPoint((b.left + b.right) / 2, b.top + 1);
    line.style.pointerEvents = "";
    return { underBar: b.top < document.querySelector(".mk-bar")!.getBoundingClientRect().bottom, bar: !!el?.closest(".mk-bar") };
  });
  expect(hit).toEqual({ underBar: true, bar: true });
});

// ---------------------------------------------------------------- Locate view (E8-E10, F9-F13, X5)

const LOC = `${LOCATE_MOCK}/locate/proposed`;

for (const [col, k] of [[1456, 1], [1100, 1], [900, 0.818]] as const) {
  test(`Locate pane lays out at 1100 and scales to a ${col}px column (E8)`, async ({ page }) => {
    await page.setViewportSize({ width: col + 368, height: 900 }); // 300 sidebar + 2 x 28 main padding + 2 x 6 pair padding
    await page.goto(url(LOCATE_MOCK)); await ready(page);
    const fit = page.locator(`[id="r-${LOCATE_MOCK}/locate"] .mk-locate-fit`);
    expect(await fit.evaluate((e) => { const cs = getComputedStyle(e); return e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); })).toBe(col);
    const iframe = page.locator(`iframe[data-pane="${LOC}"]`);
    await play(page, LOC);
    await expect(iframe).toHaveAttribute("data-mk-stage", "done", { timeout: 20_000 });
    expect(await iframe.evaluate((e) => e.clientWidth)).toBe(1100);
    const scale = await iframe.evaluate((e) => e.getBoundingClientRect().width / (e as HTMLElement).offsetWidth);
    expect(scale).toBeCloseTo(k, 2);
    const wrapH = await page.locator(`[id="r-${LOC}"] .mk-scale`).evaluate((e) => e.getBoundingClientRect().height);
    expect(Math.abs(wrapH - 640 * scale)).toBeLessThanOrEqual(2);
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("Locate renders first, frame refs and frame count unchanged, Locate card first (E9)", async ({ page }) => {
  await page.goto(url(LOCATE_MOCK)); await ready(page);
  const ids = await page.$$eval("section.mk-change article.mk-frame", (es) => es.map((e) => e.id));
  expect(ids).toEqual([`r-${LOCATE_MOCK}/locate`, `r-${LOCATE_MOCK}/1`, `r-${LOCATE_MOCK}/2`]); // one Locate frame (Desktop / Phone switch)
  await expect(page.locator(`[id="r-${LOCATE_MOCK}/locate-phone"]`)).toHaveCount(1);
  await expect(page.locator(`a.mk-item[href="#${LOCATE_MOCK}"]`)).toContainText("2 frames");
  const first = page.locator(".mk-ov-card").first();
  await expect(first).toContainText("Locate");
  await expect(first).toHaveAttribute("href", `#${LOCATE_MOCK}/locate`);
  await first.click();
  await expect(page).toHaveURL(new RegExp(`#${LOCATE_MOCK}/locate$`));
});

test("phone Locate runs in a real 375px pane (E10)", async ({ page }) => {
  await page.goto(url(LOCATE_MOCK)); await ready(page);
  const spec = `${LOCATE_MOCK}/locate-phone/proposed`;
  await phone(page);
  const f = await paneFrame(page, spec);
  expect(await page.locator(`iframe[data-pane="${spec}"]`).evaluate((e) => e.clientWidth)).toBe(375);
  await expect.poll(() => f.evaluate(() => document.body.className)).toContain("mk-pane-phone");
  expect(await f.evaluate(() => innerWidth)).toBe(375);
});

test("phone Locate keeps its 375px layout in a column narrower than the pane (E10, CodeRabbit)", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 900 }); // column 232px
  await page.goto(url(LOCATE_MOCK)); await ready(page);
  const spec = `${LOCATE_MOCK}/locate-phone/proposed`;
  await phone(page);
  const f = await paneFrame(page, spec);
  const fr = page.locator(`iframe[data-pane="${spec}"]`);
  expect(await fr.evaluate((e) => e.clientWidth)).toBe(375);
  expect(await f.evaluate(() => innerWidth)).toBe(375);
  expect(await fr.evaluate((e) => e.getBoundingClientRect().width / (e as HTMLElement).offsetWidth)).toBeLessThan(1);
});

test("reduced motion: one Locate pane behind its overlay, no per-step panes (F27)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1268, height: 900 });
  await page.goto(url(LOCATE_MOCK)); await ready(page);
  await expect(page.locator(`[data-mk-play="${LOC}"]`)).toBeVisible();
  await expect(page.locator("article.mk-locate .mk-play-ov")).toHaveCount(1);
  await expect(page.locator(`[id="r-${LOCATE_MOCK}/locate"] iframe`)).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(page.locator(`[id="r-${LOCATE_MOCK}/locate"] iframe`)).toHaveCount(0);
});

test("the Locate walk plays: captions 1/N..N/N, final spotlight, loop counted (F10, F11)", async ({ page }) => {
  await page.setViewportSize({ width: 1824, height: 1000 });
  await page.goto(url(LOCATE_MOCK)); await ready(page);
  const f = await paneFrame(page, LOC);
  const seen = new Set<string>();
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const cap = await f.evaluate(() => { const c = document.querySelector(".mk-caption.on"); return c?.textContent ?? ""; });
    if (cap) seen.add(cap.split(" ")[0]);
    if (seen.has("4/4") && (await f.locator(".mk-spot").count())) break;
    await page.waitForTimeout(100);
  }
  expect([...seen].filter((c) => /^\d\/4$/.test(c)).sort()).toEqual(["1/4", "2/4", "3/4", "4/4"]);
  await expect(f.locator(".mk-spot-label")).toHaveText("You are here: question node");
  await expect(page.locator(`[data-pane-health="${LOC}"] .mk-seek-cap`)).toHaveText(/^4\/4\b/, { timeout: 15_000 }); // plays once, rests at the spot
  // F11: Highlights off keeps the spotlight, hides ring lines
  await highlights(page).uncheck();
  await expect.poll(() => f.evaluate(() => document.documentElement.classList.contains("mk-no-rings"))).toBe(true);
  expect(await f.evaluate(() => { const s = document.querySelector(".mk-spot")!; const cs = getComputedStyle(s); return cs.display !== "none" && cs.visibility === "visible"; })).toBe(true);
  expect(await f.evaluate(() => [...document.querySelectorAll(".mk-ring-line")].every((l) => getComputedStyle(l).display === "none"))).toBe(true);
});

test("deep link to a ring inside the Locate pane lands on the pane without starting it (F12)", async ({ page }) => {
  await page.setViewportSize({ width: 1268, height: 700 });
  await page.goto(url(`${LOC}/2`));
  await expect(page.locator(`[id="r-${LOC}"]`)).toBeInViewport({ timeout: 10_000 });
  await expect(page.locator(`[id="r-${LOC}"]`)).toHaveClass(/mk-hit/);
  await expect(page.locator(`iframe[data-pane="${LOC}"]`)).toHaveCount(0);
});

test("a search matching only a Locate caption lists the mock with its Locate pane (F13)", async ({ page }) => {
  await page.goto(url(PILLS_MOCK)); await ready(page);
  await page.locator("#mk-q").fill("zanzibar");
  await expect(page.locator("section.mk-change")).toHaveCount(1);
  await expect(page.locator(`section.mk-change[data-mk-locate-checked="${LOCATE_MOCK}"]`)).toHaveCount(1);
  await expect(page.locator(`[id="r-${LOC}"] [data-mk-play="${LOC}"]`)).toHaveCount(1);
  await expect(page.locator(`[id="r-${LOCATE_MOCK}/1"]`)).toHaveCount(0);
});

test("a mock without Locate shows NO LOCATE in the problem list, sidebar and title; frames render (X5)", async ({ page }) => {
  await page.goto(url(PILLS_MOCK)); await ready(page);
  await expect(page.locator(".mk-problems")).toContainText(`${PILLS_MOCK}: NO LOCATE`);
  await expect(page.locator(`a.mk-item[href="#${PILLS_MOCK}"] .mk-loc-bad`)).toHaveText("NO LOCATE");
  await expect(page.locator("section.mk-change h1 .mk-loc-bad")).toHaveText("NO LOCATE");
  await expect(page.locator(`section.mk-change`)).toHaveAttribute("data-mk-locate-problems", "NO LOCATE");
  await expect(page.locator(`[id="r-${PILLS_MOCK}/1"]`)).toBeVisible();
  await expect(page.locator(`[id="r-${PILLS_MOCK}/2"]`)).toHaveCount(1);
  await expect(page.locator(`[id="r-${PILLS_MOCK}/locate"]`)).toHaveCount(0);
});

// ---------------------------------------------------------------- shared dashboard Locate page (E14, E15)

test("dashboard Locate: real sidebar with 3 sessions; clicking one shows its view with the part (E14)", async ({ page }) => {
  await page.setViewportSize({ width: 1824, height: 1000 });
  await page.goto(url(`${DASH_LOCATE_MOCK}/locate`));
  await play(page, `${DASH_LOCATE_MOCK}/locate/proposed`);
  const p = pane(page, `${DASH_LOCATE_MOCK}/locate/proposed`);
  await expect(p.locator("[data-testid=locate-sidebar] [data-session-card]")).toHaveCount(3, { timeout: 30_000 });
  await expect(p.locator("[data-testid=locate-session-view] [data-testid=flow-dashboard]")).toBeVisible({ timeout: 30_000 });
  await expect(p.locator(".mk-spot-label")).toHaveText("You are here: flow panel", { timeout: 15_000 });
});

test("dashboard phone Locate: clicking a session row slides MobileShell to depth 1 (E15)", async ({ page }) => {
  await page.goto(url(`${DASH_LOCATE_MOCK}/locate-phone`));
  const spec = `${DASH_LOCATE_MOCK}/locate-phone/proposed`;
  await play(page, spec);
  await expect(page.locator(`iframe[data-pane="${spec}"]`)).toHaveAttribute("data-mk-stage", "done", { timeout: 30_000 });
  const f = await paneFrame(page, spec);
  const depths = new Set<string>();
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline && !(depths.has("0") && depths.has("1"))) {
    const d = await f.evaluate(() => document.querySelector("[data-testid=mobile-shell]")?.getAttribute("data-depth") ?? "");
    if (d) depths.add(d);
    await page.waitForTimeout(50);
  }
  expect([...depths].sort()).toEqual(["0", "1"]);
});

// ---------------------------------------------------------------- performance (P1, P2)

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

test("ring line adds no per-frame cost: mean scripted loop within +5% (P1)", async ({ page }) => {
  test.setTimeout(240_000);
  // STAGE frame 9 is a scripted loop over a ringed part. A/B: Highlights off = no line, no clamp work.
  const spec = `${STAGE_MOCK}/9/proposed`;
  const run = async (rings: "on" | "off") => {
    await page.goto(url());
    await page.evaluate((v) => localStorage.setItem("mk-rings", v), rings);
    await page.goto(`${readMarker().url}/?pane=${encodeURIComponent(spec)}&mkLoops=10&mkFast=1`);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __mkHealth?: { completed: number } }).__mkHealth?.completed ?? 0), { timeout: 60_000 }).toBe(10);
    return page.evaluate(() => (window as unknown as { __mkHealth: { loopMs: number[] } }).__mkHealth.loopMs);
  };
  const on: number[] = [], off: number[] = [];
  for (let i = 0; i < 3; i++) { off.push(...(await run("off"))); on.push(...(await run("on"))); }
  expect(median(on)).toBeLessThanOrEqual(median(off) * 1.05 + 1);
});

test("ring line keeps first paint within +5% (P2)", async ({ page }) => {
  test.setTimeout(240_000);
  // Cold dev-server loads vary by seconds (module transforms), far above a 5% budget. Measure the
  // ring-bearing pane document on warm reloads in one context, interleaved A/B, median of 9 each.
  const pane = `${readMarker().url}/?pane=${encodeURIComponent(LAB1)}`;
  await page.goto(pane);
  await expect(page.locator(".mk-ring").first()).toBeVisible();
  const paint = async (rings: "on" | "off") => {
    await page.evaluate((v) => localStorage.setItem("mk-rings", v), rings);
    await page.reload();
    await expect(page.locator(".mk-ring").first()).toBeVisible();
    // the paint entry can land after load: wait for it (buffered observer), bounded
    return page.evaluate(() => new Promise<number>((res) => {
      new PerformanceObserver((l) => { const e = l.getEntriesByName("first-contentful-paint")[0]; if (e) res(e.startTime); }).observe({ type: "paint", buffered: true });
      setTimeout(() => res(-1), 5000);
    }));
  };
  for (let i = 0; i < 2; i++) await paint("on"); // warm-up
  const on: number[] = [], off: number[] = [];
  for (let i = 0; i < 9; i++) { off.push(await paint("off")); on.push(await paint("on")); }
  console.log(`P2 on=${on.join(",")} off=${off.join(",")}`);
  expect(Math.min(...on, ...off)).toBeGreaterThan(0);
  expect(median(on)).toBeLessThanOrEqual(median(off) * 1.05);
});

// ---------------------------------------------------------------- one Locate, references, animated steps (redesign-settings-ux-and-onboarding)

test("F22: a play:true steps frame is stopped behind its overlay, then plays once to the last step (Replay)", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(url(`${FIXTURE_MOCK}/3`)); await ready(page);
  const box = page.locator(`[id="r-${FIXTURE_MOCK}/3/proposed"]`);
  const on = box.locator(".mk-scene.on");
  await expect(box.locator(".mk-play-ov")).toBeVisible();
  await expect(on).toContainText("scene one");
  await page.waitForTimeout(6000);
  await expect(on).toContainText("scene one"); // no advance without Play
  await box.locator(".mk-play-ov").click();
  await expect(on).toContainText("scene two", { timeout: 10_000 });
  await expect(box.locator(".mk-pp")).toHaveText("Replay", { timeout: 10_000 });
  await page.waitForTimeout(3000);
  await expect(on).toContainText("scene two"); // once
});

test("F23: a phone play:true steps frame mounts exactly one step iframe, the shown one", async ({ page }) => {
  await page.goto(url(`${FIXTURE_MOCK}/6`)); await ready(page);
  const box = page.locator(`[id="r-${FIXTURE_MOCK}/6/proposed"]`);
  await box.locator(".mk-play-ov").click();
  await expect(box.locator("iframe")).toHaveCount(1);
  await expect(box.locator(".mk-scene.on iframe")).toHaveAttribute("src", new RegExp(encodeURIComponent("/step-2")), { timeout: 10_000 });
  await expect(box.locator("iframe")).toHaveCount(1);
});

test("F24: one Locate frame with a Desktop / Phone switch, one L overview card (+ phone), two frames in the sidebar", async ({ page }) => {
  await page.goto(url(LOCATE_MOCK)); await ready(page);
  await expect(page.locator("article.mk-locate")).toHaveCount(1);
  const sw = page.getByRole("group", { name: "Locate view" });
  await expect(sw.getByRole("button", { name: "Desktop" })).toHaveAttribute("aria-pressed", "true");
  await expect(sw.getByRole("button", { name: "Phone" })).toHaveAttribute("aria-pressed", "false");
  const cards = page.locator(".mk-ov-card").filter({ has: page.locator(".mk-ov-n", { hasText: /^L$/ }) });
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("+ phone");
  await expect(page.locator(`a.mk-item[href="#${LOCATE_MOCK}"]`)).toContainText("2 frames");
});

test("F25: a step reference scrolls to and flashes its step-bar segment without starting the pane", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  const spec = `${SCRIPTED_MOCK}/5/proposed`;
  await page.goto(url(`${spec}/step-3`));
  const seg = page.locator(`[id="r-${spec}/step-3"]`);
  await expect(seg).toBeInViewport({ timeout: 10_000 });
  await expect(seg).toHaveClass(/mk-hit/);
  await expect(page.locator(`iframe[data-pane="${spec}"]`)).toHaveCount(0);
});

test("F26: a locate-phone step reference selects Phone and flashes the phone walk's segment", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  const spec = `${LOCATE_MOCK}/locate-phone/proposed`;
  await page.goto(url(`${spec}/step-2`));
  await expect(page.getByRole("button", { name: "Phone", exact: true })).toHaveAttribute("aria-pressed", "true");
  const seg = page.locator(`[id="r-${spec}/step-2"]`);
  await expect(seg).toBeInViewport({ timeout: 10_000 });
  await expect(seg).toHaveClass(/mk-hit/);
  // a later hashchange to the desktop Locate flips back
  await page.evaluate((id) => { location.hash = `${id}/locate`; }, LOCATE_MOCK);
  await expect(page.getByRole("button", { name: "Desktop" })).toHaveAttribute("aria-pressed", "true");
});

test("F13: switching Locate to Phone unmounts the desktop pane and re-arms the overlay (bar 0/N)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url(LOCATE_MOCK)); await ready(page);
  await play(page, LOC);
  await expect(page.locator(`iframe[data-pane="${LOC}"]`)).toHaveCount(1);
  await phone(page);
  const ph = `${LOCATE_MOCK}/locate-phone/proposed`;
  await expect(page.locator(`iframe[data-pane="${LOC}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-mk-play="${ph}"]`)).toBeVisible();
  await expect(page.locator(`[data-pane-health="${ph}"] .mk-seek-cap`)).toHaveText("0/2");
});

