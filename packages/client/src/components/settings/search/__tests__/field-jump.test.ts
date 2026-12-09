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

// See change: settings-hotfix (test-plan #S10): exact `data-config-key` match, never a selector from the key.
describe("jumpToField — configKey (S10)", () => {
  const mount = (keys: string[]) => {
    document.body.innerHTML = `<div data-testid="settings-content"></div>`;
    const host = document.querySelector("div") as HTMLElement;
    for (const k of keys) {
      const el = document.createElement("div");
      el.setAttribute("data-config-key", k);
      el.scrollIntoView = () => {};
      host.appendChild(el);
    }
  };
  const flashed = () => [...document.querySelectorAll('[data-flash="true"]')].map((e) => e.getAttribute("data-config-key"));
  const target = (configKey?: string) => ({ id: "plugin-x-0", label: "Share the parent conversation", advanced: false, configKey });

  it("pulses the exact element, never a prefix-sharing sibling", () => {
    mount(["inheritContextX", "inheritContext"]);
    expect(jumpToField(target("inheritContext"))).toBe(true);
    expect(flashed()).toEqual(["inheritContext"]);
  });

  it("matches a dotted key", () => {
    mount(["a.b", "aXb"]);
    expect(jumpToField(target("a.b"))).toBe(true);
    expect(flashed()).toEqual(["a.b"]);
  });

  it("does not throw on a key with selector metacharacters", () => {
    mount(["inheritContext"]);
    expect(() => jumpToField(target('a"] , *[x'))).not.toThrow();
    expect(jumpToField(target('a"] , *[x'))).toBe(false);
    expect(flashed()).toEqual([]);
  });

  it("returns false (page stays at top) when no field carries the key", () => {
    mount(["other"]);
    expect(jumpToField(target("missing"))).toBe(false);
    expect(flashed()).toEqual([]);
  });
});
