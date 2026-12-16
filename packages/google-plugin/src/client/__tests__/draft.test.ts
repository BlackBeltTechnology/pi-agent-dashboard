/**
 * Pure draft helpers of the account card (test-plan E1–E3): reverting by hand clears an entry, `filters:false`
 * equals an absent option, and `hasRaise` decides the "Google may ask you to sign in" hint.
 * See change: batch-google-product-changes.
 */
import { describe, expect, it } from "vitest";
import { editDraft, effective, hasRaise } from "../draft.js";
import type { AccountSummary } from "../types.js";

const acct = (products: AccountSummary["products"]): AccountSummary => ({ sub: "s1", email: "a@x.com", client: "builtin", status: "ok", addedAt: 1, products });

describe("editDraft", () => {
  it("E1: an edit back to the stored selection drops the entry", () => {
    expect(editDraft(acct({ gmail: { level: "send" } }), { calendar: { level: "read" } }, "calendar", null)).toEqual({});
  });

  it("E2: options {filters:false} equal an absent options object", () => {
    const a = acct({ gmail: { level: "send" } });
    expect(editDraft(a, { gmail: { level: "send", options: { filters: true } } }, "gmail", { level: "send", options: { filters: false } })).toEqual({});
  });

  it("keeps an edit that differs from the stored selection", () => {
    expect(editDraft(acct({}), {}, "calendar", { level: "read" })).toEqual({ calendar: { level: "read" } });
  });
});

describe("effective", () => {
  it("the draft wins; an off draft shows nothing; no draft shows the stored selection", () => {
    const a = acct({ gmail: { level: "send" }, drive: { level: "files" } });
    const d = { gmail: { level: "readonly" }, drive: null };
    expect(effective(a, d, "gmail")).toEqual({ level: "readonly" });
    expect(effective(a, d, "drive")).toBeUndefined();
    expect(effective(a, d, "calendar")).toBeUndefined();
    expect(effective(a, {}, "drive")).toEqual({ level: "files" });
  });
});

describe("hasRaise (E3)", () => {
  const a = acct({ gmail: { level: "readonly", options: { filters: true } }, drive: { level: "files" } });
  it.each([
    ["calendar off → read", { calendar: { level: "read" } }, true],
    ["gmail readonly → send", { gmail: { level: "send", options: { filters: true } } }, true],
    ["gmail readonly → draft", { gmail: { level: "draft", options: { filters: true } } }, true],
    ["drive off", { drive: null }, false],
    ["gmail filters off", { gmail: { level: "readonly", options: { filters: false } } }, false],
    ["drive files → read", { drive: { level: "read" } }, true],
  ])("%s → %s", (_n, draft, want) => {
    expect(hasRaise(a, draft)).toBe(want);
  });

  it("an option turned on is a raise even with a lower level", () => {
    expect(hasRaise(acct({ gmail: { level: "send" } }), { gmail: { level: "readonly", options: { filters: true } } })).toBe(true);
  });
});
