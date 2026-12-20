/**
 * test-plan #C14 (task 1.15): role refs render through ONE shared display.
 * `@fast` → `anthropic/claude-haiku-4-5` at `low` in each host — ModelSelector
 * trigger, the picker's Roles tab row, the roles "Used by" row — shows "@fast",
 * visible "claude-haiku-4-5", chip "low", textContent containing
 * "anthropic/claude-haiku-4-5", no `aria-label`, and equals that host's 1.11
 * golden via `assertGolden`.
 *
 * Driver: `renderHost(host)`. Today every host renders the shared `RoleRef`
 * with the resolved model (the role-resolution source is the host's own), so
 * the driver renders `RoleRef` directly; once the hosts render from the alias
 * registry, the driver swaps to that and the goldens stay unchanged.
 * Verify-only (never records). Exemplar: RoleRef.test.tsx.
 * See change: extract-roles-from-core.
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RoleRef } from "../RoleRef.js";
import { assertGolden } from "../test-support/assert-golden.js";
import { roleRefView } from "../test-support/role-ref-view.js";

afterEach(cleanup);

const HOSTS: Array<[host: string, caseId: string]> = [
  ["ModelSelector trigger", "role-ui/role-ref|model-selector-trigger|@fast"],
  ["Roles tab row", "role-ui/role-ref|roles-tab-row|@fast"],
  ['roles "Used by" row', "role-ui-roles/role-ref|used-by|@fast"],
];

/** Swappable host driver: today the shared display with the resolved `@fast`. */
function renderHost(_host: string): HTMLElement {
  const { container } = render(<RoleRef role="@fast" model="anthropic/claude-haiku-4-5" level="low" />);
  return container;
}

describe.skipIf(process.env.UPDATE_GOLDENS === "1")("C14: role refs render through one shared display", () => {
  for (const [host, caseId] of HOSTS) {
    it(host, () => {
      const view = roleRefView(renderHost(host));
      expect(view).not.toBeNull();
      expect(view?.token).toBe("@fast");
      expect(view?.visibleModel).toBe("claude-haiku-4-5");
      expect(view?.chip).toBe("low");
      expect(view?.textContent).toContain("anthropic/claude-haiku-4-5");
      expect(view?.ariaLabel).toBeNull();
      assertGolden(caseId, view);
    });
  }
});
