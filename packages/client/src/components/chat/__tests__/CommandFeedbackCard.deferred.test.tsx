/**
 * A deferred `/reload` row reads as waiting, not as an error.
 * See change: fix-reload-during-run (test-plan #F3).
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CommandFeedbackCard } from "../CommandFeedbackCard.js";

afterEach(() => cleanup());

describe("CommandFeedbackCard deferred (F3)", () => {
  it("shows the waiting label and the reason, with no error styling", () => {
    const { container, getByText } = render(
      <CommandFeedbackCard command="/reload" status="deferred" message="running flow batch:apply" />,
    );
    expect(getByText("waiting for idle")).toBeDefined();
    expect(container.textContent).toContain("running flow batch:apply");
    expect(container.innerHTML).not.toMatch(/red-/);
  });
});
