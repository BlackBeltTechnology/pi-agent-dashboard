import { describe, expect, it } from "vitest";
import { type ReturnInput, resolveReturn } from "../enter-key.js";

// See change: mobile-enter-newline (design.md D1, test-plan #E1).
const base: ReturnInput = {
  shift: false,
  alt: false,
  mod: false,
  composing: false,
  touch: false,
  listOpen: false,
};
const r = (over: Partial<ReturnInput>) => resolveReturn({ ...base, ...over });

describe("resolveReturn", () => {
  it("plain Return sends on desktop and inserts a newline on touch", () => {
    expect(r({ touch: false })).toBe("send");
    expect(r({ touch: true })).toBe("newline");
  });

  it("Shift+Return is a newline on every device", () => {
    expect(r({ shift: true })).toBe("newline");
    expect(r({ shift: true, touch: true })).toBe("newline");
  });

  it("Alt+Return keeps the follow-up gesture on every device", () => {
    expect(r({ alt: true })).toBe("followUp");
    expect(r({ alt: true, touch: true })).toBe("followUp");
  });

  it("Cmd/Ctrl+Return sends on both devices", () => {
    expect(r({ mod: true })).toBe("send");
    expect(r({ mod: true, touch: true })).toBe("send");
  });

  it("a composing Return is ignored, whatever else holds", () => {
    for (const touch of [false, true])
      for (const listOpen of [false, true])
        for (const mod of [false, true]) expect(r({ composing: true, touch, listOpen, mod })).toBe("ignore");
  });

  it("an open list picks on plain and Cmd/Ctrl Return, on both devices", () => {
    for (const touch of [false, true]) {
      expect(r({ listOpen: true, touch })).toBe("pick");
      expect(r({ listOpen: true, touch, mod: true })).toBe("pick");
    }
  });

  it("Shift+Return with the list open stays a newline", () => {
    expect(r({ listOpen: true, shift: true })).toBe("newline");
    expect(r({ listOpen: true, shift: true, touch: true })).toBe("newline");
  });
});
