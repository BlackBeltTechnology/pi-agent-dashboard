// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { jumpToField } from "../field-jump.js";

describe("jumpToField — collapsed Advanced block", () => {
  it("opens a collapsed Advanced block even when the index entry is not flagged advanced (19.138)", () => {
    document.body.innerHTML = `<div data-testid="settings-content"><section data-testid="settings-advanced"><button aria-expanded="false">Advanced</button></section></div>`;
    const btn = document.querySelector("button") as HTMLButtonElement;
    btn.addEventListener("click", () => {
      btn.setAttribute("aria-expanded", "true");
      const row = document.createElement("div");
      row.setAttribute("data-testid", "tunnel");
      row.scrollIntoView = () => {};
      document.querySelector("section")?.appendChild(row);
    });
    expect(jumpToField({ id: "tunnel", label: "Reachable by link", advanced: false })).toBe(true);
    expect(document.querySelector('[data-flash="true"]')?.getAttribute("data-testid")).toBe("tunnel");
  });
});
