// @vitest-environment jsdom
/**
 * Test-plan F3: the agent-teams pill keeps its exact markup after `PillView` became a
 * pass-through to the runtime `StatusPillView`. The golden strings were captured from the
 * pre-move `PillView` (tone class, aria-hidden glyph span, label, test id).
 * See change: add-agent-control-renderer.
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PillView } from "../pill.js";
import { MEMBER_STATUS, TASK_BLOCKED } from "../status-map.js";

afterEach(cleanup);

const html = (ui: Parameters<typeof render>[0]): string => render(ui).container.innerHTML;

it("F3 member busy pill markup is unchanged", () => {
  expect(html(<PillView entry={MEMBER_STATUS.busy} label="Busy" status="busy" testId="pill-m" pulse />)).toBe(
  '<span data-testid="pill-m" data-tone="info" data-status="busy" class="inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-px font-semibold text-[11px] bg-[var(--severity-info-bg)] border-[var(--severity-info-border)] text-[var(--severity-info-fg)]"><span aria-hidden="true" class="animate-pulse motion-reduce:animate-none">●</span>Busy</span>',
);
});

it("F3 task blocked pill markup is unchanged", () => {
  expect(html(<PillView entry={TASK_BLOCKED} label="Blocked" status="blocked" testId="pill-t" />)).toBe(
  '<span data-testid="pill-t" data-tone="warning" data-status="blocked" class="inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-px font-semibold text-[11px] bg-[var(--severity-warning-bg)] border-[var(--severity-warning-border)] text-[var(--severity-warning-fg)]"><span aria-hidden="true">⊘</span>Blocked</span>',
);
});
