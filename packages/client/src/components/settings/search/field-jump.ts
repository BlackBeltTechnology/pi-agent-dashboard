/**
 * Jump to a field a search result named: find it on the open page (by `data-testid`, else by the
 * `role="group"` label a kit `Row` renders), open a collapsed Advanced block that holds it, scroll it
 * into view and pulse it. The pulse is an accent outline that animates only when motion is allowed
 * (`motion-safe:`) and is removed after ~3 s. DOM-only, so it works for any page module.
 * See change: redesign-settings-ux-and-onboarding (design A3, tasks 9.2).
 */
import type { FieldTarget } from "./settings-search.js";

const PULSE_MS = 3000;
const PULSE_CLASSES = ["rounded-md", "outline", "outline-2", "outline-offset-2", "outline-[var(--accent-primary)]", "motion-safe:animate-pulse"];
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();

/** The element for `target` on the open page, or null (not rendered yet / inside a closed block). */
function locateField(target: FieldTarget, root: ParentNode = document): HTMLElement | null {
  const scope = root.querySelector('[data-testid="settings-content"]') ?? root;
  // Plugin entry: exact string comparison on `data-config-key`; the (untrusted) key never builds a selector.
  if (target.configKey !== undefined) {
    for (const el of scope.querySelectorAll<HTMLElement>("[data-config-key]")) {
      if (el.getAttribute("data-config-key") === target.configKey) return el;
    }
    return null;
  }
  if (ID_RE.test(target.id)) {
    const byId = scope.querySelector<HTMLElement>(`[data-testid="${target.id}"]`);
    if (byId) return byId;
  }
  for (const g of scope.querySelectorAll<HTMLElement>('[role="group"][aria-label]')) {
    if (g.getAttribute("aria-label") === target.label) return g;
  }
  return null;
}

/** Highlight `el` for `PULSE_MS`. */
function pulseElement(el: HTMLElement): void {
  const prev = timers.get(el);
  if (prev) clearTimeout(prev);
  el.setAttribute("data-flash", "true");
  el.classList.add(...PULSE_CLASSES);
  timers.set(el, setTimeout(() => {
    el.removeAttribute("data-flash");
    el.classList.remove(...PULSE_CLASSES);
    timers.delete(el);
  }, PULSE_MS));
}

/**
 * Reveal + scroll + pulse `target`. Returns false while the field is not on the page yet, so the
 * caller can retry while a lazy page mounts. An Advanced block is opened by a real click on its
 * toggle (a discrete event: React renders the opened block before the click returns).
 */
export function jumpToField(target: FieldTarget, root: ParentNode = document): boolean {
  let el = locateField(target, root);
  // A collapsed way-in card that declares the field (`data-reveals`) opens first: its fields are not rendered while folded.
  if (!el && ID_RE.test(target.id)) {
    const scope = root.querySelector('[data-testid="settings-content"]') ?? root;
    for (const toggle of scope.querySelectorAll<HTMLElement>('button[aria-expanded="false"][data-reveals]')) {
      if (!(toggle.getAttribute("data-reveals") ?? "").split(" ").includes(target.id)) continue;
      toggle.click();
      el = locateField(target, root);
      if (el) break;
    }
  }
  // Any collapsed Advanced block may hold it (a field sits inside one only in some page states).
  if (!el) {
    const scope = root.querySelector('[data-testid="settings-content"]') ?? root;
    for (const toggle of scope.querySelectorAll<HTMLElement>('[data-testid="settings-advanced"] > button[aria-expanded="false"]')) {
      toggle.click();
      el = locateField(target, root);
      if (el) break;
    }
  }
  if (!el) return false;
  el.scrollIntoView?.({ block: "center" });
  pulseElement(el);
  return true;
}
