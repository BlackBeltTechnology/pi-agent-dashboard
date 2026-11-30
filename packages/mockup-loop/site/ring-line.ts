// GENERIC ring line clamp (framework-free). The line is a positioned child of the ring
// (`.mk-ring-line`, 2px stroke 2px out) so it scrolls / transforms with its part natively.
// Per side, its inset is reduced so the line stays inside every clipping ancestor's
// scroll-content box and the document's: it never adds scrollable overflow and a pane
// edge never cuts it. Recomputed only on layout change (ResizeObserver / MutationObserver),
// never on scroll or per frame; observers are off while Highlights is off.
// See change: add-mock-locate-frame (design D5).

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

/** Set the line's per-side inset: -4px where there is room, down to 0 (inside the part's edge) where an edge would cut it. */
function clampRingLine(ring: Element, line: HTMLElement): void {
  const doc = ring.ownerDocument;
  const win = doc.defaultView!;
  const root = doc.documentElement;
  root.classList.add(MEASURING); // no line counts toward any scroll size while measuring
  try {
    const r = ring.getBoundingClientRect();
    let L = -win.scrollX, T = -win.scrollY;
    let R = root.scrollWidth - win.scrollX, B = root.scrollHeight - win.scrollY;
    for (const a of clipAncestors(ring)) {
      const b = a.getBoundingClientRect();
      const l = b.left + a.clientLeft - a.scrollLeft;
      const t = b.top + a.clientTop - a.scrollTop;
      L = Math.max(L, l); T = Math.max(T, t);
      R = Math.min(R, l + Math.max(a.scrollWidth, a.clientWidth));
      B = Math.min(B, t + Math.max(a.scrollHeight, a.clientHeight));
    }
    const side = (room: number) => `${-Math.min(REACH, Math.max(0, Math.floor(room)))}px`;
    line.style.inset = `${side(r.top - T)} ${side(R - r.right)} ${side(B - r.bottom)} ${side(r.left - L)}`;
  } finally {
    root.classList.remove(MEASURING);
  }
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
  const win = doc.defaultView!;
  let ro: ResizeObserver | null = null;
  let mo: MutationObserver | null = null;
  const clamp = () => clampRingLine(ring, line);
  const start = () => {
    if (ro) return;
    clamp();
    ro = new win.ResizeObserver(clamp);
    for (const el of [ring, ...clipAncestors(ring), doc.documentElement]) ro.observe(el);
    mo = new win.MutationObserver(clamp);
    mo.observe(ring.closest(".mk-canvas") ?? doc.body, { childList: true, subtree: true });
  };
  const stop = () => { ro?.disconnect(); mo?.disconnect(); ro = null; mo = null; };
  const sync = () => (doc.documentElement.classList.contains("mk-no-rings") ? stop() : start());
  sync();
  const off = onRingsToggle(doc, sync);
  return () => { stop(); off(); };
}
