/**
 * `serve --stdio` lifetime + protocol: idle exit (P2, bridge side), EOF exit,
 * id-correlated concurrent answers, probe sweep on first connect.
 * See change: add-obs-studio-plugin (test-plan P2, X3, X4).
 * Dropped socket → fail at once + reconnect; a rejected request keeps the connection
 * (add-app-bar-status-slot, test-plan #X4, #X5).
 */
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectObs } from "../connection.js";
import { guard } from "../policy.js";
import { serve } from "../serve.js";
import { type FakeObs, startFakeObs } from "./fake-obs.js";
import { obsModel } from "./obs-model.js";

const fakes: FakeObs[] = [];
afterEach(async () => {
  for (const f of fakes.splice(0)) await f.close();
});

async function harness(idleMs = 60_000) {
  const m = obsModel();
  m.scenes.set("Webcam", []);
  m.scenes.set("pi-obs-probe", []);
  const f = await startFakeObs({ password: "pw", handlers: { ...m.handlers, SetCurrentProgramScene: () => ({}), GetSourceScreenshot: () => new Promise((r) => setTimeout(() => r({ imageData: "data:image/jpeg;base64,AA==" }), 100)) } });
  fakes.push(f);
  const input = new PassThrough();
  const output = new PassThrough();
  const lines: Array<Record<string, unknown>> = [];
  output.on("data", (b) => {
    for (const l of String(b).split("\n").filter(Boolean)) lines.push(JSON.parse(l));
  });
  let connects = 0;
  const done = serve({ input, output, idleMs, connect: async () => (connects++, guard(await connectObs({ url: f.url, password: "pw", source: "env" }), { via: "serve" })) });
  return { m, f, input, lines, done, connects: () => connects };
}

describe("serve", () => {
  it("exits after the idle window without requests", async () => {
    const h = await harness(150);
    const t0 = Date.now();
    await h.done;
    expect(Date.now() - t0).toBeGreaterThanOrEqual(140);
  });

  it("exits on stdin EOF", async () => {
    const h = await harness();
    h.input.end();
    await h.done;
  });

  it("answers by id (slow screenshot after fast scene), one connection, probes swept first", async () => {
    const h = await harness();
    h.input.write(`${JSON.stringify({ id: 1, op: "screenshot" })}\n`);
    h.input.write(`${JSON.stringify({ id: 2, op: "scene.switch", args: { sceneName: "Webcam" } })}\n`);
    await new Promise((r) => setTimeout(r, 400));
    h.input.end();
    await h.done;
    expect(h.lines.map((l) => l.id)).toEqual([2, 1]);
    expect(h.lines[0]).toMatchObject({ ok: true, result: { current: "Webcam" } });
    expect(h.lines[1]).toMatchObject({ ok: true, result: { imageData: "data:image/jpeg;base64,AA==" } });
    expect(h.connects()).toBe(1);
    expect(h.m.scenes.has("pi-obs-probe")).toBe(false);
  });

  it("unknown scene → error carries the available scenes", async () => {
    const h = await harness();
    h.input.write(`${JSON.stringify({ id: 7, op: "scene.switch", args: { sceneName: "Nope" } })}\n`);
    await new Promise((r) => setTimeout(r, 200));
    h.input.end();
    await h.done;
    expect(h.lines[0]).toMatchObject({ id: 7, ok: false, error: { code: "not-found", scenes: ["Webcam"] } });
  });
});

// See change: add-app-bar-status-slot (D9).
describe("serve keeps or replaces its OBS connection", () => {
  /** A scripted obs-websocket client per connect; `hang` holds `GetSceneList`, `reject` refuses it once with an OBS code. */
  function scripted() {
    const raws: EventEmitter[] = [];
    const mode = { hang: false, reject: false };
    const answer = async (type: string): Promise<unknown> => {
      if (type === "GetVersion") return { availableRequests: ["GetVersion", "GetSceneList", "GetInputList"] };
      if (type === "GetInputList") return { inputs: [] };
      if (mode.hang) return new Promise(() => {});
      if (!mode.reject) return { scenes: [{ sceneName: "Webcam" }], currentProgramSceneName: "Webcam" };
      mode.reject = false;
      throw Object.assign(new Error("refused"), { code: 703 });
    };
    const createRaw = async () => {
      const raw = Object.assign(new EventEmitter(), { connect: async () => ({}), disconnect: async () => {}, call: answer });
      raws.push(raw);
      return raw;
    };
    const connect = async () => guard(await connectObs({ url: "ws://127.0.0.1:1", source: "env" }, { createRaw }), { via: "serve" });
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: Array<{ id: number; ok: boolean; error?: { code: string } }> = [];
    output.on("data", (b) => {
      for (const l of String(b).split("\n").filter(Boolean)) lines.push(JSON.parse(l));
    });
    const done = serve({ input, output, connect });
    const ask = async (id: number) => {
      input.write(`${JSON.stringify({ id, op: "scene.list" })}\n`);
      await vi.waitFor(() => expect(lines.some((l) => l.id === id)).toBe(true));
      return lines.find((l) => l.id === id);
    };
    const end = async () => {
      input.end();
      await done;
    };
    return { raws, mode, input, lines, ask, end };
  }

  it("#X4 the socket closes while idle: the next request connects again and succeeds", async () => {
    const h = scripted();
    expect(await h.ask(1)).toMatchObject({ ok: true });
    h.raws[0].emit("ConnectionClosed");
    expect(await h.ask(2)).toMatchObject({ ok: true });
    expect(h.raws).toHaveLength(2);
    await h.end();
  });

  it("#X4 the socket closes with a call in flight: it fails unreachable at once; the next request reconnects", async () => {
    const h = scripted();
    await h.ask(1);
    h.mode.hang = true;
    h.input.write(`${JSON.stringify({ id: 2, op: "scene.list" })}\n`);
    await new Promise((r) => setImmediate(r));
    h.raws[0].emit("ConnectionClosed");
    // vi.waitFor's 1 s default is well inside the 5 s request timeout.
    await vi.waitFor(() => expect(h.lines.find((l) => l.id === 2)).toMatchObject({ ok: false, error: { code: "unreachable" } }));
    h.mode.hang = false;
    expect(await h.ask(3)).toMatchObject({ ok: true });
    expect(h.raws).toHaveLength(2);
    await h.end();
  });

  it("#X5 a request OBS rejects is `failed` and keeps the connection", async () => {
    const h = scripted();
    await h.ask(1);
    h.mode.reject = true;
    expect(await h.ask(2)).toMatchObject({ ok: false, error: { code: "failed" } });
    expect(await h.ask(3)).toMatchObject({ ok: true });
    expect(h.raws).toHaveLength(1);
    await h.end();
  });
});
