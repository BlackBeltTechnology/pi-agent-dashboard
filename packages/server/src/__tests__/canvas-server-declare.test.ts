/**
 * `canvas_server_declare` → `canvas_server_declare_result` (R4): the server half of the bridge's `mockup:served`
 * announcement. The session comes from the connection (never the frame), port and path are re-validated, a dashboard-own or
 * pool port is refused through the live-server manager's `portRefusal`, and an accepted announcement runs the SAME chip path
 * as a `canvas` server declare — with no probe or fetch before the human taps. A re-announce keeps one chip.
 * See change: enable-remote-preview-origins-by-default (D5; test-plan #RE11).
 */

import { DEFAULT_CANVAS_TYPES } from "@blackbelt-technology/pi-dashboard-shared/canvas-types.js";
import type { CanvasServerDeclareMessage, CanvasServerDeclareResultMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { createCanvasAccumulator } from "../canvas/canvas-accumulator.js";
import { handleCanvasServerDeclare } from "../canvas/canvas-server-declare.js";

const OWN = 8000;
const POOL = 18650;
const refusal = (port: number): string | null => (port === OWN || port === POOL || port === 8123 ? "that port is the dashboard's own; it cannot be previewed" : null);

type ChipCall = { sessionId: string; port: number; title?: string; extra?: { path?: string; declarationId?: string } };
function harness(opts: { portRefusal?: ((p: number) => string | null) | null } = {}) {
  const chips: ChipCall[] = [];
  const expires: Array<{ sessionId: string; port: number }> = [];
  const acc = createCanvasAccumulator({
    readCanvasTypes: () => DEFAULT_CANVAS_TYPES,
    broadcastIntent: () => {},
    broadcastServerChip: (sessionId, port, title, extra) => chips.push({ sessionId, port, title, extra }),
    broadcastServerChipExpire: (sessionId, port) => expires.push({ sessionId, port }),
  });
  const deps = { portRefusal: opts.portRefusal === null ? undefined : (opts.portRefusal ?? refusal), declareServer: acc.declareServer };
  const send = (msg: Partial<CanvasServerDeclareMessage> & Record<string, unknown>, connectionSession = "s1") =>
    handleCanvasServerDeclare(connectionSession, { type: "canvas_server_declare", requestId: "r1", sessionId: connectionSession, port: 5299, path: "/", ...msg } as CanvasServerDeclareMessage, deps);
  return { acc, chips, expires, send };
}

afterEach(() => vi.restoreAllMocks());

describe("T.RE11 — canvas_server_declare messages: shapes (types)", () => {
  it("are members of the bridge unions with exactly the declared fields", () => {
    const req: import("@blackbelt-technology/pi-dashboard-shared/protocol.js").ExtensionToServerMessage = { type: "canvas_server_declare", requestId: "r", sessionId: "s", port: 5299, path: "/", title: "t" };
    const res: import("@blackbelt-technology/pi-dashboard-shared/protocol.js").ServerToExtensionMessage = { type: "canvas_server_declare_result", requestId: "r", ok: true };
    expect([req.type, res.type]).toEqual(["canvas_server_declare", "canvas_server_declare_result"]);
    expectTypeOf<CanvasServerDeclareMessage["port"]>().toEqualTypeOf<number>();
    expectTypeOf<CanvasServerDeclareResultMessage>().toEqualTypeOf<{ type: "canvas_server_declare_result"; requestId: string; ok: boolean }>();
  });
});

describe("T.RE11 — handler", () => {
  it("5299 → ok:true; the chip fires once with the path and title; nothing is fetched", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const h = harness();
    expect(h.send({ path: "/abc/", title: "Mock site" })).toEqual({ type: "canvas_server_declare_result", requestId: "r1", ok: true });
    expect(h.chips).toEqual([{ sessionId: "s1", port: 5299, title: "Mock site", extra: { path: "/abc/" } }]);
    expect(fetchSpy).not.toHaveBeenCalled(); // the loopback probe is the human's tap, never the announcement
  });

  it("the session is the connection's, never the frame's", () => {
    const h = harness();
    expect(h.send({ sessionId: "OTHER-SESSION" }, "s1")).toMatchObject({ ok: true });
    expect(h.chips.map((c) => c.sessionId)).toEqual(["s1"]);
  });

  it("a dashboard-own port, a pool port and the portRefusal set → ok:false, no chip", () => {
    const h = harness();
    for (const port of [OWN, POOL, 8123]) expect(h.send({ port }), String(port)).toEqual({ type: "canvas_server_declare_result", requestId: "r1", ok: false });
    expect(h.chips).toEqual([]);
  });

  it("without a refusal source (live server not ready) it fails closed", () => {
    const h = harness({ portRefusal: null });
    expect(h.send({}).ok).toBe(false);
    expect(h.chips).toEqual([]);
  });

  it("a throwing refusal source fails closed", () => {
    const h = harness({ portRefusal: () => { throw new Error("boom"); } });
    expect(h.send({}).ok).toBe(false);
    expect(h.chips).toEqual([]);
  });

  it("invalid port / path / requestId → ok:false, no chip, never throws", () => {
    const h = harness();
    for (const port of [0, 65536, 1.5, "5299", null, undefined, [5299]]) expect(h.send({ port: port as never }).ok, String(port)).toBe(false);
    for (const path of ["x", "/a?b", "/a#b", "/a/../b", "/a\u0001", `/${"a".repeat(256)}`, 5, {}]) expect(h.send({ path: path as never }).ok, String(path)).toBe(false);
    for (const requestId of [undefined, "", null, 5, {}]) {
      const r = h.send({ requestId: requestId as never });
      expect(r, String(requestId)).toEqual({ type: "canvas_server_declare_result", requestId: "", ok: false });
    }
    expect(h.chips).toEqual([]);
  });

  it("`path` and `title` are optional; a bad title is dropped, not fatal", () => {
    const h = harness();
    expect(h.send({ path: undefined, title: 42 as never }).ok).toBe(true);
    expect(h.chips[0]).toMatchObject({ port: 5299, title: undefined, extra: { path: undefined } });
    expect(h.send({ title: "Mock\u0000 site" }).ok).toBe(true);
    expect(h.chips[1].title).toBe("Mock  site");
  });

  it("a re-announce of the same session+port keeps one chip, refreshes path/title, answers ok:true", () => {
    const h = harness();
    expect(h.send({ path: "/", title: "A" }).ok).toBe(true);
    expect(h.send({ path: "/preview/x/", title: "B" }).ok).toBe(true);
    // two broadcasts for the SAME port: the client folds them into one chip; the newest carries the refreshed fields
    expect(h.chips.map((c) => [c.port, c.title, c.extra?.path])).toEqual([[5299, "A", "/"], [5299, "B", "/preview/x/"]]);
    // and ONE expire at the next turn boundary (one tracked chip per session)
    h.acc.resetTurn("s1");
    expect(h.expires).toEqual([{ sessionId: "s1", port: 5299 }]);
    h.acc.resetTurn("s1");
    expect(h.expires).toHaveLength(1);
  });

  it("another session's announcement never touches this session's chip", () => {
    const h = harness();
    h.send({}, "s1");
    h.send({ port: 5300 }, "s2");
    h.acc.resetTurn("s1");
    expect(h.expires).toEqual([{ sessionId: "s1", port: 5299 }]);
  });
});

describe("declareServer shares the canvas chip path", () => {
  it("equals a `canvas` server declare: activeChips set, broadcastServerChip with path, expire on agent_start", () => {
    const h = harness();
    h.acc.declareServer("s1", 5299, "T", { path: "/p" });
    expect(h.chips).toEqual([{ sessionId: "s1", port: 5299, title: "T", extra: { path: "/p" } }]);
    h.acc.onEvent("s1", { eventType: "agent_start" }, { replaying: false, cwd: "/proj" });
    expect(h.expires).toEqual([{ sessionId: "s1", port: 5299 }]);
  });
});
