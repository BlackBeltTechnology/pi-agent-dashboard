// GENERIC ring line clamp (framework-free). The line is a positioned child of the ring
// (`.mk-ring-line`, 2px stroke 2px out) so it scrolls / transforms with its part natively.
// Per side, its inset is reduced so the line stays inside every clipping ancestor's
// scroll-content box and the document's: it never adds scrollable overflow and a pane
// edge never cuts it. Recomputed only on layout change (ResizeObserver / MutationObserver),
// never on scroll or per frame; observers are off while Highlights is off. One scheduler per
// document: the observers only mark rings dirty, and one microtask flush per observer delivery
// toggles the measuring class once, reads every dirty ring, then writes every inset (same frame).
// See change: add-mock-locate-frame (design D5), fix-mock-site-stability (D6).

/** Gap (2px) + stroke (2px): the line's outward reach at rest. */
const REACH = 4;
const MEASURING = "mk-ring-measure";

const clips = (cs: CSSStyleDeclaration) =>
  cs.overflowX !== "visible" || cs.overflowY !== "visible" || /paint|strict|content/.test(cs.contain || "") || (!!cs.clipPath && cs.clipPath !== "none");

/** Ancestors of `ring` that clip their content (body / root excluded: the document box covers them). */
function clipAncestors(ring: Element): Element[] {
  const doc = ring.ownerDocument;
  const win = doc.defaultView!;
  const out: Element[] = [];
  for (let a = ring.parentElement; a && a !== doc.body && a !== doc.documentElement; a = a.parentElement) if (clips(win.getComputedStyle(a))) out.push(a);
  return out;
}

/** The line's per-side inset: -4px where there is room, down to 0 (inside the part's edge) where an edge would cut it. Read only. */
function ringInset(ring: Element): string {
  const doc = ring.ownerDocument;
  const win = doc.defaultView!;
  const root = doc.documentElement;
  const r = ring.getBoundingClientRect();
  let L = -win.scrollX, T = -win.scrollY;
  let R = root.scrollWidth - win.scrollX, B = root.scrollHeight - win.scrollY;
  for (const a of clipAncestors(ring)) {
    const b = a.getBoundingClientRect();
    // client / scroll sizes are untransformed: scale them into the viewport space of the rects
    const sx = (a as HTMLElement).offsetWidth ? b.width / (a as HTMLElement).offsetWidth : 1;
    const sy = (a as HTMLElement).offsetHeight ? b.height / (a as HTMLElement).offsetHeight : 1;
    const l = b.left + (a.clientLeft - a.scrollLeft) * sx;
    const t = b.top + (a.clientTop - a.scrollTop) * sy;
    L = Math.max(L, l); T = Math.max(T, t);
    R = Math.min(R, l + Math.max(a.scrollWidth, a.clientWidth) * sx);
    B = Math.min(B, t + Math.max(a.scrollHeight, a.clientHeight) * sy);
  }
  // room is in viewport px; the inset is in the ring's own (possibly scaled) px
  const ex = (ring as HTMLElement).offsetWidth ? r.width / (ring as HTMLElement).offsetWidth : 1;
  const ey = (ring as HTMLElement).offsetHeight ? r.height / (ring as HTMLElement).offsetHeight : 1;
  const inset = (room: number, e: number) => `${-Math.min(REACH, Math.max(0, Math.floor(room / (e || 1))))}px`;
  const side = (room: number, vertical = false) => inset(room, vertical ? ey : ex);
  return `${side(r.top - T, true)} ${side(R - r.right)} ${side(B - r.bottom, true)} ${side(r.left - L)}`;
}

/** Per-document clamp scheduler: shared observers, dirty rings, one batched read/write per flush. */
interface Scheduler { active: Map<HTMLElement, HTMLElement>; dirty: Set<HTMLElement>; queued: boolean; ro: ResizeObserver; mo: MutationObserver }
const schedulers = new WeakMap<Document, Scheduler>();

/** Clamp every dirty ring of `doc` now: the measuring class toggles once, all reads, then all writes. */
function flush(doc: Document, s: Scheduler): void {
  s.queued = false;
  const rings = [...s.dirty].filter((r) => s.active.has(r));
  s.dirty.clear();
  if (!rings.length) return;
  const root = doc.documentElement;
  const win = doc.defaultView as Window & { __mkRingFlushes?: number };
  win.__mkRingFlushes = (win.__mkRingFlushes ?? 0) + 1;
  let insets: string[];
  root.classList.add(MEASURING); // no line counts toward any scroll size while measuring
  try { insets = rings.map(ringInset); } finally { root.classList.remove(MEASURING); }
  rings.forEach((r, i) => { const line = s.active.get(r)!; if (line.style.inset !== insets[i]) line.style.inset = insets[i]; });
}

function schedulerOf(doc: Document): Scheduler {
  let s = schedulers.get(doc);
  if (s) return s;
  const win = doc.defaultView!;
  const all = () => { for (const r of sch.active.keys()) sch.dirty.add(r); if (!sch.queued) { sch.queued = true; queueMicrotask(() => flush(doc, sch)); } };
  const sch: Scheduler = {
    active: new Map(), dirty: new Set(), queued: false,
    ro: new win.ResizeObserver(all),
    // childList, and class / style changes that can move a part without resizing it (margin, position);
    // the line's own inset writes are ignored, so a clamp never re-triggers itself
    mo: new win.MutationObserver((recs) => { if (recs.some((m) => !(m.target as Element).classList?.contains("mk-ring-line"))) all(); }),
  };
  s = sch;
  schedulers.set(doc, s);
  return s;
}

/** One `mk-no-rings` watcher per document, shared by every ring. */
const toggles = new WeakMap<Document, Set<() => void>>();
function onRingsToggle(doc: Document, fn: () => void): () => void {
  let set = toggles.get(doc);
  if (!set) {
    const s = new Set<() => void>();
    set = s;
    toggles.set(doc, s);
    let on = !doc.documentElement.classList.contains("mk-no-rings");
    new MutationObserver(() => {
      const now = !doc.documentElement.classList.contains("mk-no-rings");
      if (now !== on) { on = now; for (const f of s) f(); }
    }).observe(doc.documentElement, { attributes: true, attributeFilter: ["class"] });
  }
  set.add(fn);
  return () => { set.delete(fn); };
}

/** Clamp now (before paint when called from a layout effect) and on every layout change while Highlights is on. */
export function watchRingLine(ring: HTMLElement, line: HTMLElement): () => void {
  const doc = ring.ownerDocument;
  const s = schedulerOf(doc);
  let on = false;
  const start = () => {
    if (on) return;
    on = true;
    s.active.set(ring, line);
    s.dirty.add(ring);
    flush(doc, s);
    for (const el of [ring, ...clipAncestors(ring), doc.documentElement]) s.ro.observe(el);
    s.mo.observe(ring.closest(".mk-canvas") ?? doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
  };
  const stop = () => {
    if (!on) return;
    on = false;
    s.active.delete(ring);
    s.ro.unobserve(ring);
    // Shared targets (ancestors, the root, MutationObserver roots) stay observed while any ring is active.
    if (!s.active.size) { s.ro.disconnect(); s.mo.disconnect(); }
  };
  // Observe while Highlights is on, or while the ring has focus (focus shows the line with Highlights off).
  const sync = () => (doc.documentElement.classList.contains("mk-no-rings") && doc.activeElement !== ring ? stop() : start());
  sync();
  const off = onRingsToggle(doc, sync);
  ring.addEventListener("focus", sync);
  ring.addEventListener("blur", sync);
  return () => { stop(); off(); ring.removeEventListener("focus", sync); ring.removeEventListener("blur", sync); };
}
