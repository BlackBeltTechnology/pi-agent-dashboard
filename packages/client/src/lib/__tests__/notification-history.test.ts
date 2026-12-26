/**
 * Toast history: what the notification stack records, keeps, stores and forgets.
 * See change: centralize-notification-center (test-plan #E1–#E9, #X2, #X3).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANONYMOUS, HISTORY_STORAGE_KEY, notificationHistory } from "../state/notification-history.js";
import { FADE_MS, notificationStack, type StackEntryInput } from "../state/notification-stack.js";

const A = "a.local:8000";
const B = "b.local:8000";

const push = (over: Partial<StackEntryInput> = {}) =>
  notificationStack.push({ owner: "test", variant: "success", text: "Done", durationMs: 0, onDismiss: () => {}, ...over });
const records = () => notificationHistory.getSnapshot().records;
const texts = () => records().map((r) => r.text);
const unseen = () => notificationHistory.getSnapshot().unseen;
/** What a page reload does: both stores start again, `sessionStorage` stays. */
const reload = () => {
  notificationStack.__resetForTests();
  notificationHistory.__resetForTests({ keepStorage: true });
};
const bind = (server = A, user = ANONYMOUS) => notificationHistory.bind({ server, user });

beforeEach(() => {
  vi.useFakeTimers();
  notificationStack.__resetForTests();
  notificationHistory.__resetForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("what is recorded", () => {
  it("E1: error, warning, success and info; never neutral or record: false", () => {
    bind();
    for (const variant of ["error", "warning", "success", "info", "neutral"] as const) push({ variant, text: variant });
    push({ variant: "error", text: "waiting for file access", record: false });
    expect(texts()).toEqual(["info", "success", "warning", "error"]);
  });

  it.each([
    [49, 49, "m1"],
    [50, 50, "m1"],
    [51, 50, "m2"],
  ])("E2: %i banners → %i records, oldest %s", (n, kept, oldest) => {
    bind();
    for (let i = 1; i <= n; i++) push({ text: `m${i}` });
    expect(records()).toHaveLength(kept);
    expect(texts()[0]).toBe(`m${n}`);
    expect(texts().at(-1)).toBe(oldest);
  });

  it.each([
    [1999, 1999],
    [2000, 2000],
    [2001, 2000],
  ])("E3: a text and a detail of %i characters are kept as %i", (n, kept) => {
    bind();
    push({ variant: "error", text: "x".repeat(n), detail: "y".repeat(n) });
    expect(records()[0].text).toHaveLength(kept);
    expect(records()[0].detail).toHaveLength(kept);
  });

  it("E4: a keyed toast that changes updates its record, moves first and is unseen again", () => {
    bind();
    push({ key: "save", variant: "info", text: "Saving settings" });
    push({ text: "Newer" });
    notificationHistory.markSeen();
    push({ key: "save", variant: "error", text: "Settings failed" });
    expect(texts()).toEqual(["Settings failed", "Newer"]);
    expect(records()[0]).toMatchObject({ variant: "error", seen: false });
    expect(unseen()).toBe(1);
  });

  it("the same text pushed again under one key changes nothing, also after Clear all", () => {
    bind();
    push({ key: "save", text: "Saved" });
    push({ text: "Newer" });
    notificationHistory.markSeen();
    push({ key: "save", text: "Saved" });
    expect(texts()).toEqual(["Newer", "Saved"]);
    expect(unseen()).toBe(0);
    notificationHistory.clear();
    push({ key: "save", text: "Saved" });
    expect(records()).toHaveLength(0);
  });

  it("a keyed toast that turns from neutral to success gets a record", () => {
    bind();
    push({ key: "save", variant: "neutral", text: "Saving" });
    expect(records()).toHaveLength(0);
    push({ key: "save", variant: "success", text: "Saved" });
    expect(texts()).toEqual(["Saved"]);
  });

  it("E5: two unkeyed banners with one text are two records", () => {
    bind();
    push();
    push();
    expect(texts()).toEqual(["Done", "Done"]);
  });

  it("E6: a record outlives its banner: timeout, dismiss, owner removed", () => {
    bind();
    push({ text: "timed", durationMs: 100 });
    const id = push({ text: "dismissed" });
    push({ text: "withdrawn", owner: "gone" });
    vi.advanceTimersByTime(100 + FADE_MS);
    notificationStack.dismiss(id);
    vi.advanceTimersByTime(FADE_MS);
    notificationStack.removeOwner("gone");
    expect(notificationStack.getSnapshot().entries).toHaveLength(0);
    expect(texts()).toEqual(["withdrawn", "dismissed", "timed"]);
  });
});

describe("whose history it is", () => {
  const seed = () => {
    bind(A, "u1");
    push({ text: "one" });
    push({ text: "two" });
    reload();
  };

  it.each([
    [A, "u1", 2],
    [B, "u1", 0],
    [A, "u2", 0],
    [A, ANONYMOUS, 0],
  ])("E7: stored for A/u1, read for %s/%s → %i records", (server, user, n) => {
    seed();
    bind(server, user);
    expect(records()).toHaveLength(n);
    if (n === 0) expect(sessionStorage.getItem(HISTORY_STORAGE_KEY) ?? "").not.toContain("one");
  });

  it("E8: seen records stay seen after a reload", () => {
    bind();
    push({ text: "one" });
    push({ text: "two" });
    notificationHistory.markSeen();
    reload();
    bind();
    expect(texts()).toEqual(["two", "one"]);
    expect(unseen()).toBe(0);
  });

  it("E9: records made before the owner is known wait, then join the stored ones", () => {
    bind();
    push({ text: "stored" });
    notificationHistory.markSeen();
    reload();
    push({ variant: "warning", text: "early" });
    expect(unseen()).toBe(0);
    expect(texts()).toEqual(["early"]);
    bind();
    expect(texts()).toEqual(["early", "stored"]);
    expect(unseen()).toBe(1);
  });

  it("another user in the same page never sees the earlier records", () => {
    bind(A, "u1");
    push({ text: "secret" });
    notificationHistory.unbind(); // reconnecting: the user is unknown again
    expect(records()).toHaveLength(0);
    push({ text: "mine" });
    bind(A, "u2");
    expect(texts()).toEqual(["mine"]);
    expect(sessionStorage.getItem(HISTORY_STORAGE_KEY)).not.toContain("secret");
  });

  it("the same user after a reconnect keeps the history, also a banner updated meanwhile", () => {
    bind(A, "u1");
    push({ key: "save", text: "Saving", variant: "info" });
    push({ text: "other" });
    notificationHistory.unbind();
    push({ key: "save", text: "Saved" });
    bind(A, "u1");
    expect(texts()).toEqual(["Saved", "other"]);
  });

  it("reset (sign-out, server switch) removes the records and the stored value", () => {
    bind(A, "u1");
    push({ text: "secret", recordKey: "k" });
    notificationHistory.reset();
    expect(records()).toHaveLength(0);
    expect(sessionStorage.getItem(HISTORY_STORAGE_KEY)).toBeNull();
  });
});

describe("plugin record keys", () => {
  it("a known key is not recorded again after a reload or Clear all, and its text is not stored", () => {
    bind();
    push({ text: "Build finished", recordKey: "s1/build/Build finished" });
    notificationHistory.clear();
    expect(sessionStorage.getItem(HISTORY_STORAGE_KEY)).not.toContain("Build finished");
    reload();
    push({ text: "Build finished", recordKey: "s1/build/Build finished" });
    bind();
    expect(records()).toHaveLength(0);
  });
});

describe("storage that does not work", () => {
  it("X2: setItem and getItem throw → in-memory history, no error", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    expect(() => {
      bind();
      for (const text of ["a", "b", "c"]) push({ text });
    }).not.toThrow();
    expect(texts()).toEqual(["c", "b", "a"]);
    // A reconnect of the same user keeps the in-memory records too.
    notificationHistory.unbind();
    bind();
    expect(texts()).toEqual(["c", "b", "a"]);
  });

  it.each([
    ["{"],
    ["[]"],
    ["null"],
    [JSON.stringify({ server: A, user: ANONYMOUS, records: [{ variant: "error", at: 1, seen: true }], keys: [] })],
    [JSON.stringify({ server: A, user: ANONYMOUS, records: "x", keys: 3 })],
    [`{"server":"${A}","user":"","records":[{"variant":"error","text":"x","at":1e999}],"keys":[]}`],
  ])("X3: stored %s → empty history, no error", (raw) => {
    sessionStorage.setItem(HISTORY_STORAGE_KEY, raw);
    expect(() => bind()).not.toThrow();
    expect(records()).toHaveLength(0);
  });
});
