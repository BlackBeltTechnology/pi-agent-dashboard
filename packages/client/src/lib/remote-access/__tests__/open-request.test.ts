/**
 * The Remote access hand-off: every former dialog opener navigates to the page and leaves one request; closing
 * Settings returns focus to the chip that opened it. Ported from the retired dialog's focus-return tests (F5).
 * Test-plan #A14. See change: settings-hotfix (task 9.12).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openRemoteAccess, REMOTE_ACCESS_PATH, resetOpenRequest, restoreOpenerFocus, subscribeOpenRequest, takeOpenRequest } from "../open-request.js";

beforeEach(resetOpenRequest);
afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const chip = (id: string) => {
  const b = document.createElement("button");
  b.id = id;
  b.setAttribute("data-testid", "connection-chip");
  document.body.appendChild(b);
  return b;
};
const visible = (ids: string[]) =>
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (this: HTMLElement) {
    return ids.includes(this.id) ? document.body : null;
  });

describe("openRemoteAccess", () => {
  it("navigates to /settings/remote-access, leaves one request, and notifies a mounted page", () => {
    const navigate = vi.fn();
    const seen = vi.fn();
    const off = subscribeOpenRequest(seen);
    openRemoteAccess(navigate, { way: "public" });
    off();
    expect(navigate).toHaveBeenCalledWith(REMOTE_ACCESS_PATH);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(takeOpenRequest()).toEqual({ way: "public" });
    expect(takeOpenRequest()).toBeNull();
  });
});

describe("focus return", () => {
  it("opener still visible → focus returns to it", () => {
    const a = chip("a");
    const b = chip("b");
    visible(["a", "b"]);
    openRemoteAccess(vi.fn(), {}, b);
    restoreOpenerFocus();
    expect(document.activeElement).toBe(b);
    expect(a).not.toBe(b);
  });
  it("opener hidden → the first visible chip gets focus", () => {
    chip("a");
    const b = chip("b");
    visible(["a"]);
    openRemoteAccess(vi.fn(), {}, b);
    restoreOpenerFocus();
    expect(document.activeElement?.id).toBe("a");
  });
  it("none visible → no error and focus stays; without an opener nothing moves", () => {
    const b = chip("b");
    visible([]);
    openRemoteAccess(vi.fn(), {}, b);
    expect(() => restoreOpenerFocus()).not.toThrow();
    expect(document.activeElement).toBe(document.body);
    visible(["b"]);
    restoreOpenerFocus();
    expect(document.activeElement).toBe(document.body);
  });
});
