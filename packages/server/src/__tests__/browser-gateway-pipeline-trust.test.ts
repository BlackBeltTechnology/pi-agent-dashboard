/**
 * Pipeline-trust WebSocket handlers over the REAL browser gateway (change: dashboard-grant-pipeline-trust,
 * tasks 3.2–3.7; test-plan #E13, #E14, #E16, #F5, #X8). Real gateway + real registry + the real wiring
 * (`installPipelineTrust`) + the handlers registered exactly as `server.ts` does; only the sockets are fakes
 * and the trust core is in-memory. Exemplar: the "provisioning over the browser gateway" block of
 * `browser-gateway-satellites.test.ts`.
 */
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isAdmissionLive } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import * as guard from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetPromptChannels } from "../access/prompt-channel.js";
import type { PipelineTrustCore } from "../access/pipeline-trust-registry.js";
import { type InstalledPipelineTrust, installPipelineTrust } from "../access/pipeline-trust-wiring.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { type PiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { captureAdmissions, failingRunner } from "./helpers/admission-test-kit.js";

const HASH = `6af91300${"0".repeat(56)}`;
const OTHER_HASH = `ffffffff${"0".repeat(56)}`;

type FakeWs = EventEmitter & {
  send: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  readyState: number;
  OPEN: number;
  bufferedAmount: number;
  sessionTier?: () => string;
};

function makeFakeWs(): FakeWs {
  const ws = new EventEmitter() as FakeWs;
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  ws.bufferedAmount = 0;
  return ws;
}

function makeStubPiGateway(): PiGateway {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
}

const browserReq = { headers: { origin: "http://127.0.0.1:8000", host: "127.0.0.1:8000" } };
/** State-class frames are deferred; wait for the flush before asserting. */
const flush = () => new Promise((r) => setTimeout(r, 20));
/** Poll until `cond` holds (admission may spawn git); the caller then asserts on the settled state. */
async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
}

const framesOfType = (ws: FakeWs, type: string): Array<Record<string, unknown>> =>
  ws.send.mock.calls.map(([raw]) => JSON.parse(String(raw)) as Record<string, unknown>).filter((m) => m?.type === type);
const replies = (ws: FakeWs) => framesOfType(ws, "pipeline_trust_reply");

describe("pipeline trust over the browser gateway", () => {
  let tmp: string;
  let trusted: Set<string>;
  let currentHash: string;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let gateway: ReturnType<typeof createBrowserGateway>;
  let pipelineTrust: InstalledPipelineTrust;

  const core = (): PipelineTrustCore => ({
    resolveConfigIn: (cwd) => ({ projectRoot: cwd, commandsHash: currentHash }),
    describeTrusted: () => ['verify.test = "npm test"'],
    findMainRootAsync: async (cwd) => cwd,
    isTrusted: (m, h) => trusted.has(`${m}\0${h}`),
    async recordTrust(m, h) {
      trusted.add(`${m}\0${h}`);
    },
    trustFilePath: () => "/home/u/.pi/openspec-pipeline-trust.json",
  });

  const install = (admitOptions?: Parameters<typeof installPipelineTrust>[0]["admission"]["admitOptions"]): void => {
    pipelineTrust?.dispose();
    pipelineTrust = installPipelineTrust({
      gateway,
      admission: { knownCwds: () => [tmp], ...(admitOptions ? { admitOptions } : {}) },
      deps: {
        core: core(),
        log: () => {},
        electronInstance: () => false,
        bootParentAlive: () => false,
        ladder: { killSwitch: () => false, promptEnabled: () => true, hostGateMode: () => "enforce" },
      },
    });
    // Registered exactly as in server.ts (literal calls, so the bus-client verb-completeness test finds them).
    gateway.registerHandler("pipeline_trust_open", pipelineTrust.onOpen);
    gateway.registerHandler("pipeline_trust_response", pipelineTrust.onResponse);
    gateway.setCapabilitySnapshot(pipelineTrust.snapshot);
  };

  /** A socket that connects with headers the policy accepts (capability) or not, at an optional tier. */
  const connect = async (opts: { capability: boolean; tier?: "observe" | "operate" }): Promise<FakeWs> => {
    const ws = makeFakeWs();
    if (opts.tier) ws.sessionTier = () => opts.tier as string;
    gateway.wss.emit("connection", ws, opts.capability ? browserReq : { headers: {} });
    await flush();
    return ws;
  };
  const send = (ws: FakeWs, msg: Record<string, unknown>): void => {
    ws.emit("message", Buffer.from(JSON.stringify(msg)));
  };
  const approve = (ws: FakeWs, id: string, phrase: string): void =>
    send(ws, { type: "pipeline_trust_response", id, decision: "approve", phrase });

  /** A pending human-origin request, created through the registry like an admitted open would. */
  const createPending = async (): Promise<string> => {
    const out = await pipelineTrust.registry.create({ origin: "ws", canonCwd: tmp });
    if (!out.ok) throw new Error(`refused: ${out.code}`);
    return out.request.id;
  };

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pt-gw-")));
    trusted = new Set();
    currentHash = HASH;
    gateway = createBrowserGateway(createMemorySessionManager(), createMemoryEventStore(() => false), makeStubPiGateway());
    gateway.setPromptCapabilityPolicy((h) => typeof h.origin === "string");
    install();
  });
  afterEach(async () => {
    pipelineTrust.dispose();
    errorSpy.mockRestore();
    __resetPromptChannels();
    fs.rmSync(tmp, { recursive: true, force: true });
    await new Promise((r) => setTimeout(r, 0));
  });

  it("3.3 / #E13 only a capability+operate socket records trust; the others are dropped, counter +1, request still pending", async () => {
    const operator = await connect({ capability: true, tier: "operate" });
    const plain = await connect({ capability: false });
    const observer = await connect({ capability: true, tier: "observe" });
    expect(gateway.operatorSocketCount()).toBe(1);
    const id = await createPending();
    await flush();

    // The two non-operators answer first with the correct phrase: nothing is recorded.
    approve(plain, id, "trust 6af91300");
    approve(observer, id, "trust 6af91300");
    await flush();
    expect(trusted.size).toBe(0);
    expect(pipelineTrust.registry.get(id)?.state).toBe("pending");
    expect(pipelineTrust.registry.stats().droppedResponses).toBe(1); // the no-capability socket; observe is refused by tier before the registry
    expect(replies(plain)).toEqual([]);
    expect(replies(observer)).toEqual([]);

    // The operator's identical answer records trust, and only it is replied to.
    approve(operator, id, "trust 6af91300");
    await flush();
    expect(trusted).toEqual(new Set([`${tmp}\0${HASH}`]));
    expect(pipelineTrust.registry.get(id)?.state).toBe("approved");
    expect(replies(operator)).toEqual([{ type: "pipeline_trust_reply", id, ok: true }]);
  });

  it("3.4 / #E14 only the exact phrase records; every other phrase replies `phrase` and the file is untouched", async () => {
    const operator = await connect({ capability: true, tier: "operate" });
    const id = await createPending();
    await flush();

    const wrong = ["trust 6af9130", "trust 6af913000", "Trust 6af91300", ""];
    for (const phrase of wrong) approve(operator, id, phrase);
    await flush();
    expect(replies(operator)).toEqual(wrong.map(() => ({ type: "pipeline_trust_reply", id, ok: false, code: "phrase" })));
    expect(trusted.size).toBe(0);
    expect(pipelineTrust.registry.get(id)?.state).toBe("pending");

    approve(operator, id, "trust 6af91300");
    await flush();
    expect(replies(operator).at(-1)).toEqual({ type: "pipeline_trust_reply", id, ok: true });
    expect(trusted).toEqual(new Set([`${tmp}\0${HASH}`]));
  });

  it("3.5 / #E16 a config edited after create replies `hash_mismatch` and writes nothing", async () => {
    const operator = await connect({ capability: true, tier: "operate" });
    const id = await createPending();
    await flush();

    currentHash = OTHER_HASH; // the file changed between create and approve
    approve(operator, id, "trust 6af91300");
    await flush();

    expect(replies(operator)).toEqual([{ type: "pipeline_trust_reply", id, ok: false, code: "hash_mismatch" }]);
    expect(trusted.size).toBe(0);
  });

  it("3.6 / #F5 a socket issued a capability is sent the pending snapshot, and no other socket is", async () => {
    const first = await connect({ capability: true, tier: "operate" });
    const id = await createPending();
    await flush();
    expect(framesOfType(first, "pipeline_trust_request").map((m) => m.id)).toEqual([id]); // live announce

    // A reloaded tab: a new socket is issued its capability while the request is pending.
    const reloaded = await connect({ capability: true, tier: "operate" });
    expect(framesOfType(reloaded, "pipeline_trust_request")).toMatchObject([
      { type: "pipeline_trust_request", id, projectRoot: tmp, commandsHash: HASH, nativeOnly: false },
    ]);
    expect(framesOfType(first, "pipeline_trust_request")).toHaveLength(1); // not re-sent to the first socket

    // No capability, or an observe-tier capability, gets no snapshot.
    const plain = await connect({ capability: false });
    const observer = await connect({ capability: true, tier: "observe" });
    expect(framesOfType(plain, "pipeline_trust_request")).toEqual([]);
    expect(framesOfType(observer, "pipeline_trust_request")).toEqual([]);
  });

  describe("3.7 / #X8 create path over WebSocket", () => {
    const open = (ws: FakeWs, cwd: string, clientRequestId: string): void =>
      send(ws, { type: "pipeline_trust_open", cwd, clientRequestId });

    it("an admission that throws replies cwd_admission_unavailable and creates nothing", async () => {
      const operator = await connect({ capability: true, tier: "operate" });
      const spy = vi.spyOn(guard, "admitCwd").mockRejectedValueOnce(new Error("boom"));
      try {
        open(operator, tmp, "c1");
        await until(() => replies(operator).length > 0);
      } finally {
        spy.mockRestore();
      }
      expect(replies(operator)).toEqual([{ type: "pipeline_trust_reply", clientRequestId: "c1", ok: false, code: "cwd_admission_unavailable" }]);
      expect(pipelineTrust.registry.stats().pending).toBe(0);
    });

    it("an indeterminate admission replies cwd_admission_unavailable and creates nothing", async () => {
      install({ runner: failingRunner });
      const operator = await connect({ capability: true, tier: "operate" });
      const unknown = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pt-gw-unknown-")));
      try {
        open(operator, unknown, "c1");
        await until(() => replies(operator).length > 0);
      } finally {
        fs.rmSync(unknown, { recursive: true, force: true });
      }
      expect(replies(operator)).toEqual([{ type: "pipeline_trust_reply", clientRequestId: "c1", ok: false, code: "cwd_admission_unavailable" }]);
      expect(pipelineTrust.registry.stats().pending).toBe(0);
    });

    it("an unadmitted cwd replies cwd_not_admitted; an admitted open replies ok and releases its admission token", async () => {
      const operator = await connect({ capability: true, tier: "operate" });
      const stranger = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pt-gw-stranger-")));
      const cap = captureAdmissions();
      try {
        open(operator, stranger, "c1");
        await until(() => replies(operator).length > 0);
        expect(replies(operator)[0]).toMatchObject({ clientRequestId: "c1", ok: false, code: "cwd_not_admitted" });

        open(operator, tmp, "c2");
        await until(() => replies(operator).length > 1);
        expect(replies(operator)[1]).toMatchObject({ clientRequestId: "c2", ok: true });
        expect(pipelineTrust.registry.stats().pending).toBe(1);
        expect(cap.tokens.length).toBeGreaterThan(0);
        expect(cap.tokens.filter((t) => isAdmissionLive(t))).toEqual([]);
      } finally {
        cap.restore();
        fs.rmSync(stranger, { recursive: true, force: true });
      }
    });

    it("an open from a socket without a capability is dropped and counted", async () => {
      const plain = await connect({ capability: false });
      open(plain, tmp, "c1");
      await flush();
      expect(replies(plain)).toEqual([]);
      expect(pipelineTrust.registry.stats()).toMatchObject({ pending: 0, droppedResponses: 1 });
    });
  });
});
