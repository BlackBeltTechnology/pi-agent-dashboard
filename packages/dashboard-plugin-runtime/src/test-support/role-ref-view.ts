/**
 * Normalised view of ONE rendered role-ref display (`[data-role-ref]` root,
 * `RoleRef.tsx`) for the role-ref goldens (change: extract-roles-from-core,
 * tasks 1.11 / 1.15): the token, the VISIBLE model id (provider prefix sits in
 * `sr-only`), the level chip, the full textContent, and any `aria-label` on the
 * root or inside it. Hosts and the standalone display reduce to the same shape,
 * so a golden recorded from one host compares against any other renderer.
 */
export interface RoleRefView {
  token: string | null;
  visibleModel: string | null;
  chip: string | null;
  textContent: string;
  ariaLabel: string | null;
}

function visibleText(el: Element | null): string | null {
  if (!el) return null;
  return Array.from(el.childNodes)
    .filter((n) => n.nodeType === 3)
    .map((n) => n.textContent ?? "")
    .join("");
}

/** View of the first `[data-role-ref]` root at or under `scope`; null when none renders. */
export function roleRefView(scope: Element): RoleRefView | null {
  const root = scope.matches("[data-role-ref]") ? scope : scope.querySelector("[data-role-ref]");
  if (!root) return null;
  const labelled = root.hasAttribute("aria-label") ? root : root.querySelector("[aria-label]");
  return {
    token: root.querySelector("[data-role-ref-token]")?.textContent ?? null,
    visibleModel: visibleText(root.querySelector("[data-role-ref-model]")),
    chip: visibleText(root.querySelector("[data-role-ref-level]")),
    textContent: root.textContent ?? "",
    ariaLabel: labelled?.getAttribute("aria-label") ?? null,
  };
}
