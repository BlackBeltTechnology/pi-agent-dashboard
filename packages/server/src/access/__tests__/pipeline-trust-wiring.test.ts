/**
 * `installPipelineTrust` (change: dashboard-grant-pipeline-trust, task 2.3 wiring + 3.2 handler logic).
 * A fake gateway port (sockets are plain tokens) over the real registry; the trust core is an in-memory
 * fake. Gateway-level tests of the handler registration (3.3–3.7) live with the gateway change.
 */
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { isAdmissionLive } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { captureAdmissions, failingRunner } from "../../__tests__/helpers/admission-test-kit.js";
import type { PipelineTrustCore } from "../pipeline-trust-registry.js";
import { type InstalledPipelineTrust, installPipelineTrust } from "../pipeline-trust-wiring.js";

const HASH = `6af91300${"0".repeat(56)}`;
const asWs = (name: string): WebSocket => ({ name }) as unknown as WebSocket;

let dir: string;
let trusted: Set<string>;
let operatorSockets: Set<WebSocket>;
let capabilitySockets: Set<WebSocket>;
let toOperators: ServerToBrowserMessage[];
let toClient: Array<{ ws: WebSocket; msg: ServerToBrowserMessage }>;
const installed: InstalledPipelineTrust[] = [];

const fakeCore = (): PipelineTrustCore => ({
  resolveConfigIn: (cwd) => ({ projectRoot: cwd, commandsHash: HASH }),
  describeTrusted: () => ['verify.test = "npm test"'],
  findMainRootAsync: async (cwd) => cwd,
  isTrusted: (m, h) => trusted.has(`${m}\0${h}`),
  async recordTrust(m, h) {
    trusted.add(`${m}\0${h}`);
  },
  trustFilePath: () => "/home/u/.pi/openspec-pipeline-trust.json",
});

function install(admitOptions?: Parameters<typeof installPipelineTrust>[0]["admission"]["admitOptions"]) {
  const p = installPipelineTrust({
    gateway: {
      holdsLiveCapability: (ws) => capabilitySockets.has(ws),
      isOperatorSocket: (ws) => capabilitySockets.has(ws) && operatorSockets.has(ws),
      operatorSocketCount: () => [...operatorSockets].filter((s) => capabilitySockets.has(s)).length,
      sendToOperators: (msg) => {
        toOperators.push(msg);
        return 1;
      },
      sendToClient: (ws, msg) => toClient.push({ ws, msg }),
    },
    admission: { knownCwds: () => [dir], ...(admitOptions ? { admitOptions } : {}) },
    deps: {
      core: fakeCore(),
      log: () => {},
      electronInstance: () => false,
      bootParentAlive: () => false,
      ladder: { killSwitch: () => false, promptEnabled: () => true, hostGateMode: () => "enforce" },
    },
  });
  installed.push(p);
  return p;
}

const tick = () => new Promise((r) => setTimeout(r, 20));
/** Poll until `cond` holds (admission may spawn git); the caller then asserts on the settled state. */
async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
}

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pt-wiring-")));
  trusted = new Set();
  operatorSockets = new Set();
  capabilitySockets = new Set();
  toOperators = [];
  toClient = [];
});

afterEach(() => {
  for (const p of installed.splice(0)) p.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("delivery", () => {
  it("announces a created request and every terminal state to operator sockets only, payload fields only", async () => {
    const ws = asWs("op");
    operatorSockets.add(ws);
    capabilitySockets.add(ws);
    const p = install();
    p.onOpen({ type: "pipeline_trust_open", cwd: dir, clientRequestId: "c1" }, ws);
    await tick();
    expect(toOperators).toHaveLength(1);
    const req = toOperators[0] as Record<string, unknown>;
    expect(Object.keys(req).sort()).toEqual(
      ["commandsHash", "createdAt", "expiresAt", "id", "lines", "mainRoot", "nativeOnly", "projectRoot", "type"].sort(),
    );
    expect(req).toMatchObject({ type: "pipeline_trust_request", projectRoot: dir, nativeOnly: false });

    p.onResponse({ type: "pipeline_trust_response", id: req.id as string, decision: "deny", phrase: "" }, ws);
    expect(toOperators[1]).toEqual({ type: "pipeline_trust_state", id: req.id, state: "denied" });
  });

  it("operatorCount comes from the gateway: no operator socket → no request", async () => {
    const ws = asWs("tab");
    capabilitySockets.add(ws); // capability but not operate tier
    const p = install();
    const reg = p.registry.checkEligibility("ws");
    expect(reg).toBe("no_operator");
    operatorSockets.add(ws);
    expect(p.registry.checkEligibility("ws")).toBeNull();
  });

  it("snapshot lists the pending requests as pipeline_trust_request messages", async () => {
    const ws = asWs("op");
    operatorSockets.add(ws);
    capabilitySockets.add(ws);
    const p = install();
    expect(p.snapshot()).toEqual([]);
    p.onOpen({ type: "pipeline_trust_open", cwd: dir, clientRequestId: "c1" }, ws);
    await tick();
    expect(p.snapshot()).toMatchObject([{ type: "pipeline_trust_request", projectRoot: dir, commandsHash: HASH }]);
  });
});

describe("onOpen", () => {
  it("drops a socket without a live capability (counted) and one below operate tier", async () => {
    const plain = asWs("plain");
    const observer = asWs("observer");
    capabilitySockets.add(observer); // capability, not operator
    const p = install();
    p.onOpen({ type: "pipeline_trust_open", cwd: dir, clientRequestId: "c1" }, plain);
    p.onOpen({ type: "pipeline_trust_open", cwd: dir, clientRequestId: "c2" }, observer);
    await tick();
    expect(toClient).toEqual([]);
    expect(p.registry.stats()).toMatchObject({ pending: 0, droppedResponses: 1 });
  });

  it("replies ok with the clientRequestId and the request id; a repeat open re-sends it to that socket only", async () => {
    const ws = asWs("op");
    operatorSockets.add(ws);
    capabilitySockets.add(ws);
    const p = install();
    p.onOpen({ type: "pipeline_trust_open", cwd: dir, clientRequestId: "c1" }, ws);
    await tick();
    const [reply] = toClient;
    expect(reply.msg).toMatchObject({ type: "pipeline_trust_reply", clientRequestId: "c1", ok: true });
    toClient.length = 0;
    toOperators.length = 0;
    p.onOpen({ type: "pipeline_trust_open", cwd: dir, clientRequestId: "c2" }, ws);
    await tick();
    expect(toOperators).toEqual([]);
    expect(toClient.map((c) => c.msg.type)).toEqual(["pipeline_trust_request", "pipeline_trust_reply"]);
  });

  it("an unadmitted cwd replies cwd_not_admitted and creates nothing", async () => {
    const ws = asWs("op");
    operatorSockets.add(ws);
    capabilitySockets.add(ws);
    const stranger = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pt-wiring-stranger-")));
    try {
      const p = install();
      p.onOpen({ type: "pipeline_trust_open", cwd: stranger, clientRequestId: "c1" }, ws);
      await until(() => toClient.length > 0);
      expect(toClient[0].msg).toMatchObject({ type: "pipeline_trust_reply", clientRequestId: "c1", ok: false, code: "cwd_not_admitted" });
      expect(p.registry.stats().pending).toBe(0);
    } finally {
      fs.rmSync(stranger, { recursive: true, force: true });
    }
  });

  it("an indeterminate admission replies cwd_admission_unavailable; an admitted open releases its token", async () => {
    const ws = asWs("op");
    operatorSockets.add(ws);
    capabilitySockets.add(ws);
    const cap = captureAdmissions();
    try {
      const unavailable = install({ runner: failingRunner });
      const unknown = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pt-wiring-unknown-")));
      unavailable.onOpen({ type: "pipeline_trust_open", cwd: unknown, clientRequestId: "c1" }, ws);
      await until(() => toClient.length > 0);
      expect(toClient[0].msg).toMatchObject({ ok: false, code: "cwd_admission_unavailable" });
      fs.rmSync(unknown, { recursive: true, force: true });

      const p = install();
      p.onOpen({ type: "pipeline_trust_open", cwd: dir, clientRequestId: "c2" }, ws);
      await tick();
      expect(cap.tokens).toHaveLength(1);
      expect(cap.tokens.filter((t) => isAdmissionLive(t))).toEqual([]);
    } finally {
      cap.restore();
    }
  });

  it("malformed opens are answered invalid_request (or dropped without an id to echo)", async () => {
    const ws = asWs("op");
    operatorSockets.add(ws);
    capabilitySockets.add(ws);
    const p = install();
    p.onOpen({ type: "pipeline_trust_open", cwd: 5 as unknown as string, clientRequestId: "c1" }, ws);
    p.onOpen({ type: "pipeline_trust_open", cwd: dir, clientRequestId: 7 as unknown as string }, ws);
    await tick();
    expect(toClient).toHaveLength(1);
    expect(toClient[0].msg).toMatchObject({ clientRequestId: "c1", ok: false, code: "invalid_request" });
  });
});

describe("onResponse", () => {
  async function pending(p: InstalledPipelineTrust, ws: WebSocket): Promise<string> {
    p.onOpen({ type: "pipeline_trust_open", cwd: dir, clientRequestId: "c1" }, ws);
    await tick();
    return (toOperators[0] as { id: string }).id;
  }

  it("a wrong phrase replies phrase and writes nothing; the exact phrase records trust and replies ok", async () => {
    const ws = asWs("op");
    operatorSockets.add(ws);
    capabilitySockets.add(ws);
    const p = install();
    const id = await pending(p, ws);
    toClient.length = 0;
    p.onResponse({ type: "pipeline_trust_response", id, decision: "approve", phrase: "trust 6af9130" }, ws);
    await tick();
    expect(toClient[0].msg).toMatchObject({ type: "pipeline_trust_reply", id, ok: false, code: "phrase" });
    expect(trusted.size).toBe(0);

    p.onResponse({ type: "pipeline_trust_response", id, decision: "approve", phrase: "trust 6af91300" }, ws);
    await tick();
    expect(toClient[1].msg).toMatchObject({ id, ok: true });
    expect(trusted.has(`${dir}\0${HASH}`)).toBe(true);
    expect(toOperators.at(-1)).toEqual({ type: "pipeline_trust_state", id, state: "approved" });
  });

  it("drops a response from a socket without a live capability", async () => {
    const op = asWs("op");
    operatorSockets.add(op);
    capabilitySockets.add(op);
    const p = install();
    const id = await pending(p, op);
    toClient.length = 0;
    p.onResponse({ type: "pipeline_trust_response", id, decision: "approve", phrase: "trust 6af91300" }, asWs("agent"));
    await tick();
    expect(toClient).toEqual([]);
    expect(trusted.size).toBe(0);
    expect(p.registry.get(id)?.state).toBe("pending");
    expect(p.registry.stats().droppedResponses).toBe(1);
  });
});
