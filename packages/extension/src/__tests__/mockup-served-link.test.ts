/**
 * Bridge half of the `mockup:served` announcement (R4): probe seam, shape validation before anything is sent, the
 * 1500 ms result bound (strictly below the tool's 2 s), late-result and disconnect handling.
 * See change: enable-remote-preview-origins-by-default (D5; test-plan #RE9 bridge half, #RE10).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockupServedLink, installMockupServedListener } from "../mockup-served-link.js";

let sent: Array<Record<string, unknown>>;
const mk = (over: { send?: (m: unknown) => boolean; timeoutMs?: number } = {}) => {
  let n = 0;
  return createMockupServedLink({
    send: over.send ?? ((m) => (sent.push(m as Record<string, unknown>), true)),
    sessionId: () => "s1",
    newId: () => `r${++n}`,
    timeoutMs: over.timeoutMs,
  });
};
const result = (o: object) => ({ type: "canvas_server_declare_result", requestId: "r1", ok: true, ...o });
const bus = () => {
  const handlers: Array<(d: unknown) => void> = [];
  return { on: (_c: string, h: (d: unknown) => void) => (handlers.push(h), () => handlers.splice(handlers.indexOf(h), 1)), emit: (d: unknown) => handlers.forEach((h) => h(d)) };
};
type Probe = { kind?: string; port: unknown; path: unknown; title?: unknown; pending?: Promise<unknown>; signal?: AbortSignal };

beforeEach(() => {
  sent = [];
});
afterEach(() => vi.useRealTimers());

describe("declare / result", () => {
  it("sends canvas_server_declare with the bridge's session and resolves true on ok:true", async () => {
    const link = mk();
    const p = link.declare({ port: 5299, path: "/", title: "Mock site" });
    expect(sent).toEqual([{ type: "canvas_server_declare", requestId: "r1", sessionId: "s1", port: 5299, path: "/", title: "Mock site" }]);
    expect(link.handleResult(result({ ok: true }))).toBe(true);
    await expect(p).resolves.toBe(true);
  });

  it("ok:false → false; a missing / non-boolean ok → false", async () => {
    for (const ok of [false, undefined, "true", 1, null]) {
      const link = mk();
      const p = link.declare({ port: 5299, path: "/" });
      link.handleResult(result({ ok }));
      await expect(p, String(ok)).resolves.toBe(false);
    }
  });

  it("wrong / missing / duplicate requestId never resolves; other message types are not consumed", async () => {
    const link = mk();
    const p = link.declare({ port: 1, path: "/" });
    link.handleResult({ type: "canvas_server_declare_result", ok: true });
    link.handleResult(result({ requestId: "other" }));
    link.handleResult(result({ ok: true }));
    link.handleResult(result({ ok: false })); // duplicate: ignored
    await expect(p).resolves.toBe(true);
    expect(link.handleResult({ type: "preview_path_result" })).toBe(false);
    expect(link.handleResult(null as never)).toBe(false);
  });

  it("an unsent frame (socket closed or throwing send) resolves false without waiting", async () => {
    await expect(mk({ send: () => false }).declare({ port: 1, path: "/" })).resolves.toBe(false);
    await expect(mk({ send: () => { throw new Error("closed"); } }).declare({ port: 1, path: "/" })).resolves.toBe(false);
  });

  it("reset (socket closed) settles pending declarations as unanswered", async () => {
    const link = mk();
    const p = link.declare({ port: 1, path: "/" });
    link.reset();
    await expect(p).resolves.toBe(false);
  });
});

describe("1500 ms bound (strictly below the tool's 2 s)", () => {
  it("a result at 1.4 s is used; one at 1.6 s is ignored (unanswered) and changes nothing", async () => {
    vi.useFakeTimers();
    const early = mk();
    const pe = early.declare({ port: 1, path: "/" });
    await vi.advanceTimersByTimeAsync(1400);
    expect(early.handleResult(result({ ok: true }))).toBe(true);
    await expect(pe).resolves.toBe(true);

    sent = [];
    const late = mk();
    const pl = late.declare({ port: 1, path: "/" });
    await vi.advanceTimersByTimeAsync(1600);
    await expect(pl).resolves.toBe(false); // settled by the bound at 1.5 s
    expect(late.handleResult(result({ ok: true }))).toBe(true); // consumed, harmless
    await expect(pl).resolves.toBe(false);
  });

  it("the default bound is below 2000 ms", async () => {
    vi.useFakeTimers();
    const link = createMockupServedLink({ send: () => true, sessionId: () => "s1" });
    let settled = false;
    const pending = link.declare({ port: 1, path: "/" }).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(1499);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(settled).toBe(true);
    await pending;
  });
});

describe("T.RE10 — validation before anything is sent", () => {
  const announce = (port: unknown, path: unknown, title?: unknown) => {
    const b = bus();
    const link = mk();
    installMockupServedListener(b, () => link);
    const probe: Probe = { kind: "mock-site", port, path, ...(title !== undefined ? { title } : {}) };
    b.emit(probe);
    return probe;
  };

  it("port: only integers in [1, 65535] produce a frame", () => {
    for (const port of [1, 5299, 65535]) {
      sent = [];
      const probe = announce(port, "/");
      expect(sent, String(port)).toHaveLength(1);
      expect(sent[0]).toMatchObject({ type: "canvas_server_declare", port, path: "/" });
      expect(probe.pending).toBeInstanceOf(Promise);
    }
    for (const port of [0, 65536, 1.5, "5299", -1, Number.NaN, Number.POSITIVE_INFINITY, null, undefined, [5299], {}]) {
      sent = [];
      const probe = announce(port, "/");
      expect(sent, String(port)).toEqual([]);
      expect(probe.pending, String(port)).toBeUndefined();
    }
  });

  it("path: starts with /, ≤ 256, no ? # control characters or ..", () => {
    const ok = ["/", "/x/", `/${"a".repeat(255)}`, "/preview/AbC_-1234567890123456/"];
    for (const path of ok) {
      sent = [];
      const probe = announce(5299, path);
      expect(sent, path).toHaveLength(1);
      expect(probe.pending, path).toBeInstanceOf(Promise);
    }
    expect(ok[2]).toHaveLength(256);
    const bad = ["x", "", "/a?b", "/a#b", "/a/../b", "/a\u0001", "/a\u007f", "/a\nb", `/${"a".repeat(256)}`, "//../", 5, null, undefined, {}];
    for (const path of bad) {
      sent = [];
      const probe = announce(5299, path);
      expect(sent, String(path)).toEqual([]);
      expect(probe.pending, String(path)).toBeUndefined();
    }
  });

  it("title: only a clean string rides along; control characters are stripped, a non-string is dropped", () => {
    announce(5299, "/", "Mock\u0000 site");
    expect(sent[0].title).toBe("Mock  site");
    sent = [];
    announce(5299, "/", 42);
    expect("title" in sent[0]).toBe(false);
  });

  it("a non-object or null probe is ignored", () => {
    const b = bus();
    installMockupServedListener(b, () => mk());
    b.emit(null);
    b.emit("x");
    b.emit(5);
    expect(sent).toEqual([]);
  });
});

describe("probe seam", () => {
  it("answers {shown:'canvas'} on ok:true and null on ok:false; `pending` is set synchronously", async () => {
    for (const [ok, expected] of [[true, { shown: "canvas" }], [false, null]] as const) {
      const b = bus();
      const link = mk();
      installMockupServedListener(b, () => link);
      const probe: Probe = { kind: "mockup", port: 5299, path: "/t/" };
      b.emit(probe);
      expect(probe.pending).toBeInstanceOf(Promise);
      link.handleResult(result({ ok }));
      await expect(probe.pending).resolves.toEqual(expected);
    }
  });

  it("first listener wins: a second listener never overwrites `pending` or sends", () => {
    const b = bus();
    const link = mk();
    installMockupServedListener(b, () => link);
    const other = vi.fn();
    installMockupServedListener(b, () => ({ declare: other, handleResult: () => false, reset: () => {} }));
    const probe: Probe = { port: 5299, path: "/" };
    b.emit(probe);
    expect(probe.pending).toBeInstanceOf(Promise);
    expect(other).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
  });

  it("an inactive bridge (no link) leaves the probe unanswered; the disposer unsubscribes", () => {
    const b = bus();
    installMockupServedListener(b, () => undefined);
    const probe: Probe = { port: 5299, path: "/" };
    b.emit(probe);
    expect(probe.pending).toBeUndefined();
    const off = installMockupServedListener(b, () => mk());
    off();
    const probe2: Probe = { port: 5299, path: "/" };
    b.emit(probe2);
    expect(probe2.pending).toBeUndefined();
    expect(sent).toEqual([]);
  });

  it("a probe that already has `pending` is left alone", () => {
    const b = bus();
    installMockupServedListener(b, () => mk());
    const mine = Promise.resolve(null);
    const probe: Probe = { port: 5299, path: "/", pending: mine };
    b.emit(probe);
    expect(probe.pending).toBe(mine);
    expect(sent).toEqual([]);
  });
});
