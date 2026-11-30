// GENERIC script runner (framework-free): drives a frame's `script` on the REAL
// rendered DOM of one pane document with Testing Library user-event, behind a
// visible pointer + caption overlay. Bounded waits; `unless` skips a step whose
// goal already holds, `expect` must hold after the act. `spot` dims the pane around
// its target and labels it ("You are here") until the pane remounts.
// See change: add-mock-site-exact-env (design D4, D5), add-mock-locate-frame (D3).

export interface ScriptStep {
  /** Caption shown while the step runs. */
  say: string;
  /** Test id (tried first) or CSS selector. Required except for a plain `wait` with `expect`. */
  target?: string;
  act: "click" | "type" | "clear" | "hover" | "press" | "wait" | "spot";
  /** Text for `type`. */
  text?: string;
  /** Key for `press`, e.g. "Enter" or "{Control>}a{/Control}". */
  key?: string;
  /** Skip the step when this holds (selector present, or a check). */
  unless?: string | ((doc: Document) => boolean);
  /** Must hold within the timeout after the act. */
  expect?: string | ((doc: Document) => boolean);
  /** Per-step wait budget in ms (default 4000). */
  timeout?: number;
}

const DEFAULT_STEP_TIMEOUT = 4000;
const POLL_MS = 50;
const MOVE_MS = 450;
const TYPE_DELAY_MS = 70;
/** A visible step lasts at least this long, so its caption can be read. */
const MIN_STEP_MS = 700;
/** The spotlight follows its target per frame until the target's box is still this long. */
const SPOT_SETTLE_MS = 500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** First element for a target: `[data-testid=…]` first, then as a CSS selector. */
function findTarget(doc: Document, target: string): Element | null {
  const byId = doc.querySelector(`[data-testid="${CSS.escape(target)}"]`);
  if (byId) return byId;
  try { return doc.querySelector(target); } catch { return null; }
}

const holds = (doc: Document, c: string | ((d: Document) => boolean)) => (typeof c === "string" ? !!findTarget(doc, c) : !!c(doc));
const describe = (c: string | ((d: Document) => boolean)) => (typeof c === "string" ? `\`${c}\`` : "check");

async function waitFor<T>(fn: () => T | null | false, timeout: number, signal?: AbortSignal): Promise<T | null> {
  const end = Date.now() + timeout;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() >= end || signal?.aborted) return null;
    await sleep(POLL_MS);
  }
}

/** Remove the spotlight of a `spot` step (and its listeners) from `doc`. */
function clearSpot(doc: Document): void {
  for (const el of Array.from(doc.querySelectorAll<HTMLElement & { mkOff?: () => void }>(".mk-spot"))) { el.mkOff?.(); el.remove(); }
}

/** Spotlight over `target`: dims the rest of the pane, rings the target, labels it. Never interactive; follows the target. */
function showSpot(doc: Document, target: Element, say: string): void {
  clearSpot(doc);
  const win = doc.defaultView!;
  const spot = doc.createElement("div") as HTMLDivElement & { mkOff?: () => void };
  spot.className = "mk-spot";
  spot.style.pointerEvents = "none";
  spot.setAttribute("aria-hidden", "true");
  const label = doc.createElement("span");
  label.className = "mk-spot-label";
  label.textContent = `You are here: ${say}`;
  spot.append(label);
  spot.style.borderRadius = win.getComputedStyle(target).borderRadius || "0";
  let last = "";
  const place = () => {
    const b = target.getBoundingClientRect();
    Object.assign(spot.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
    spot.classList.toggle("mk-spot-below", b.top < 32);
    // keep the label inside the pane: shift it left of the target's edge when it would overflow
    label.style.left = `${Math.max(8 - b.left, Math.min(0, win.innerWidth - 8 - b.left - label.offsetWidth))}px`;
    const key = `${b.left},${b.top},${b.width},${b.height}`;
    const moved = key !== last;
    last = key;
    return moved;
  };
  place();
  // A transform transition (a panel sliding in) moves the target without scroll / resize events:
  // follow it per frame until its box has been still for SPOT_SETTLE_MS, then only on scroll / resize.
  let still = performance.now();
  let raf = win.requestAnimationFrame(function follow(t) {
    if (place()) still = t;
    raf = t - still < SPOT_SETTLE_MS ? win.requestAnimationFrame(follow) : 0;
  });
  win.addEventListener("scroll", place, true);
  win.addEventListener("resize", place);
  const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
  ro?.observe(target);
  spot.mkOff = () => { win.cancelAnimationFrame(raf); win.removeEventListener("scroll", place, true); win.removeEventListener("resize", place); ro?.disconnect(); };
  doc.body.append(spot);
}

export interface Overlay { readonly x: number; readonly y: number; move(x: number, y: number, instant: boolean): Promise<void>; press(on: boolean): void; caption(text: string): void; error(text: string): void; clear(): void }

/** Pointer + caption painted with `--mk-*` tokens; `pointer-events: none`; inside this document. */
export function createOverlay(doc: Document): Overlay {
  const cursor = doc.createElement("div");
  cursor.className = "mk-cursor";
  cursor.setAttribute("aria-hidden", "true");
  const cap = doc.createElement("div");
  cap.className = "mk-caption";
  cap.setAttribute("role", "status");
  doc.body.append(cursor, cap);
  doc.body.classList.add("mk-scripted"); // room for the caption under the content
  let at = { x: -1, y: -1 };
  return {
    get x() { return at.x; },
    get y() { return at.y; },
    async move(x, y, instant) {
      at = { x, y };
      cursor.style.transitionDuration = instant ? "0ms" : `${MOVE_MS}ms`;
      cursor.style.transform = `translate(${x}px, ${y}px)`;
      cursor.dataset.x = String(x);
      cursor.dataset.y = String(y);
      cursor.classList.add("on");
      if (!instant) await sleep(MOVE_MS + 30);
    },
    press(on) { cursor.classList.toggle("mk-down", on); },
    caption(text) { cap.textContent = text; cap.classList.toggle("on", !!text); },
    error(text) { cap.textContent = text; cap.classList.add("on", "mk-cap-err"); },
    clear() { cap.classList.remove("on", "mk-cap-err"); cursor.classList.remove("on", "mk-down"); clearSpot(doc); },
  };
}

export type RunResult = { ok: true } | { ok: false; error: string };

/**
 * Run steps `from`+1..`upTo` (default: all) on `doc`. `fast` = no pointer travel or
 * typing delay (reduced-motion step panes, headless checks, replay, pre-measure).
 * `paused(k)` runs before step k+1 with the completed-step count k (an `unless`-skipped
 * step counts). `signal` ends the run at the next wait (bounded pre-measure).
 */
export async function runSteps(
  doc: Document,
  steps: ScriptStep[],
  o: { from?: number; upTo?: number; fast?: boolean; overlay?: Overlay | null; paused?: (k: number) => Promise<void>; signal?: AbortSignal } = {},
): Promise<RunResult> {
  const { default: userEvent } = await import("@testing-library/user-event");
  // No internal delay: each user-event call completes in microtasks, so another pane on
  // the same page cannot steal focus mid-action. Pacing is explicit sleeps between actions.
  const user = userEvent.setup({ document: doc, delay: null, pointerEventsCheck: 0 });
  const last = Math.min(o.upTo ?? steps.length, steps.length);
  for (let i = o.from ?? 0; i < last; i++) {
    await o.paused?.(i);
    if (o.signal?.aborted) return { ok: false, error: "aborted" };
    const started = Date.now();
    const s = steps[i];
    const tag = `Step ${i + 1}/${steps.length} "${s.say}"`;
    const timeout = s.timeout ?? DEFAULT_STEP_TIMEOUT;
    o.overlay?.caption(`${i + 1}/${steps.length} ${s.say}`);
    if (s.unless !== undefined && holds(doc, s.unless)) continue;
    let el: Element | null = null;
    if (s.target) {
      el = await waitFor(() => findTarget(doc, s.target!), timeout, o.signal);
      if (o.signal?.aborted) return { ok: false, error: "aborted" };
      if (!el) return { ok: false, error: `${tag} failed: no element matches \`${s.target}\` within ${timeout} ms` };
    } else if (s.act !== "wait" && s.act !== "press") {
      return { ok: false, error: `${tag} failed: act "${s.act}" needs a target` };
    }
    if (el && s.act !== "wait" && o.overlay) {
      // No scrollIntoView: the pane document is sized to its content, and scrolling
      // here would scroll the reviewer's page (the parent) too. Aim, then re-aim while the target still moves (late data reflows it during travel).
      let instant = !!o.fast;
      for (let k = 0; k < 4; k++) {
        const b = el.getBoundingClientRect();
        const x = b.left + b.width / 2, y = b.top + b.height / 2;
        if (k > 0 && Math.abs(x - o.overlay.x) < 1 && Math.abs(y - o.overlay.y) < 1) break;
        await o.overlay.move(x, y, instant);
        instant = true;
      }
    }
    switch (s.act) {
      case "click":
        o.overlay?.press(true);
        await user.click(el!);
        o.overlay?.press(false);
        break;
      case "type":
        await user.click(el!);
        for (const ch of s.text ?? "") {
          (el as HTMLElement).focus({ preventScroll: true });
          await user.keyboard(ch === "{" || ch === "[" ? ch + ch : ch);
          if (!o.fast) await sleep(TYPE_DELAY_MS);
        }
        break;
      case "clear": (el as HTMLElement).focus({ preventScroll: true }); await user.clear(el!); break;
      case "hover": await user.hover(el!); break;
      case "press":
        if (el) (el as HTMLElement).focus({ preventScroll: true });
        await user.keyboard(s.key?.startsWith("{") ? s.key : `{${s.key ?? "Enter"}}`);
        break;
      case "wait": break;
      case "spot": showSpot(doc, el!, s.say); break;
    }
    if (s.expect !== undefined && !(await waitFor(() => holds(doc, s.expect!), timeout, o.signal)))
      return { ok: false, error: `${tag} failed: expect ${describe(s.expect)} did not hold within ${timeout} ms` };
    if (!o.fast) await sleep(MIN_STEP_MS - (Date.now() - started));
  }
  return { ok: true };
}
