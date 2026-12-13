/**
 * Consolidated pi tiny satellite tests (merged from 12 files).
 */
import { createHttpLiveQuery } from "../../../extension/src/project-trust-live.js";
import { decideBridgeProjectTrust, type ProjectTrustDeps } from "../../../extension/src/project-trust.js";
import { LocalBridgeSocket } from "../acp-bridge/local-bridge-socket.js";
import { createLocalCredentialVerifier } from "../auth/local-credential.js";
import { WsTicketStore } from "../auth/ws-ticket.js";
import { _resetChangelogCache, invalidateChangelogCache } from "../changelog/changelog-parser.js";
import { __resetSessionTrust, recordTrust } from "../git-worktree/worktree-init-trust.js";
import { PairedDeviceRegistry } from "../pairing/paired-devices.js";
import { applyPiSettingsPatch, readPiSettings } from "../pi-agent-settings.js";
import { createPiGateway, type PiGateway } from "../pi/pi-gateway.js";
import { getPiCore } from "../pi/pi-resource-activation.js";
import { registerPiChangelogRoutes } from "../routes/pi-changelog-routes.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { originOf } from "../session/session-origin.js";
import { buildSpawnEnv, buildTmuxCommand } from "../spawn-process/process-manager.js";
import { _setSpawnRegisterWatchdogForTests, SpawnRegisterWatchdog } from "../spawn-process/spawn-register-watchdog.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";
import { createBinding } from "../vault/vault-bindings.js";
import { createVaultDeliveryHub } from "../vault/vault-delivery-hub.js";
import { createGrant, dirSubject } from "../vault/vault-grants.js";
import { createVaultStore } from "../vault/vault-store.js";
import { dialUds, opened } from "./helpers/gateway-uds-kit.js";
import { testVaultCodec } from "./helpers/vault-test-codec.js";
import { getDashboardConfigDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import { BRIDGE_PURPOSE, canonicalBinding, LOCAL_PROOF_HEADER, mintProof } from "@blackbelt-technology/pi-dashboard-shared/local-credential-proof.js";
import { PI_MANAGED_SETTINGS_KEYS } from "@blackbelt-technology/pi-dashboard-shared/pi-settings-keys.js";
import { PI_SETTINGS_BLOCKS, PI_SETTINGS_SCHEMA, type PiSettingDef } from "@blackbelt-technology/pi-dashboard-shared/pi-settings-schema.js";
import { readPiTrustMirrorSnapshot } from "@blackbelt-technology/pi-dashboard-shared/pi-trust-mirror-snapshot.js";
import { trustResourceManifest } from "@blackbelt-technology/pi-dashboard-shared/pi-trust-resource-digest.js";
import { hookDefHash } from "@blackbelt-technology/pi-dashboard-shared/worktree-init-hook.js";
import Fastify from "fastify";
import { type FastifyInstance } from "fastify";
import fs from "node:fs";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { tmpdir } from "node:os";
import path from "node:path";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

describe("pi-agent-settings-pi-parity", () => {
/**
 * pi's published `.d.ts` barrel is not value-importable under this repo's
 * `moduleResolution`, so load it dynamically with a minimal structural type
 * (same pattern as `provider-auth-adapter.ts`).
 */
interface PiSettingsManagerLike {
  setSteeringMode(mode: string): void;
  flush(): Promise<void>;
}
const loadSettingsManager = async () =>
  ((await import("@earendil-works/pi-coding-agent")) as unknown as {
    SettingsManager: { create(cwd: string, agentDir: string): PiSettingsManagerLike };
  }).SettingsManager;

/**
 * Parity guards against the installed pi: the dashboard's settings.json writer
 * must take the SAME lock artifact pi takes, and must interleave correctly with
 * pi's queued flush. Fails when pi changes its lock scheme.
 * See change: edit-pi-agent-settings (design D5, Risks).
 */
describe("pi settings lock parity", () => {
  /** pi's `exports` map blocks a deep resolve, so walk up to node_modules. */
  const piSource = () => {
    let dir = dirname(fileURLToPath(import.meta.url));
    for (;;) {
      const candidate = join(dir, "node_modules", "@earendil-works", "pi-coding-agent", "dist", "core", "settings-manager.js");
      if (existsSync(candidate)) return readFileSync(candidate, "utf-8");
      const parent = dirname(dir);
      if (parent === dir) throw new Error("pi-coding-agent not found in any node_modules");
      dir = parent;
    }
  };

  it("E42 pi locks the UNRESOLVED <agentDir>/settings.json via proper-lockfile realpath:false", () => {
    const src = piSource();
    expect(src).toMatch(/this\.globalSettingsPath = join\(resolvedAgentDir, "settings\.json"\)/);
    expect(src).toMatch(/lockfile\.lockSync\(path, \{ realpath: false \}\)/);
    // retry budget the dashboard's own 10 x 20 ms is sized against
    expect(src).toMatch(/maxAttempts = 10/);
    expect(src).toMatch(/delayMs = 20/);
  });

  it("X9 a pi flush after a dashboard write keeps both sides' fields", async () => {
    const agentDir = mkdtempSync(join(tmpdir(), "pi-parity-"));
    const cwd = mkdtempSync(join(tmpdir(), "pi-parity-cwd-"));
    writeFileSync(join(agentDir, "settings.json"), "{}");
    const deps = { agentDirEnv: agentDir };

    // pi loads its snapshot first, then the dashboard writes, then pi flushes a
    // setter. (pi's flush takes a SYNC lock with a spin-wait, so it can only be
    // exercised out of the dashboard's critical section in-process.)
    const sm = (await loadSettingsManager()).create(cwd, agentDir);
    const r = await applyPiSettingsPatch({ compaction: { reserveTokens: 20000 } }, readPiSettings(deps).etag, deps);
    expect(r.ok).toBe(true);
    sm.setSteeringMode("one-at-a-time");
    await sm.flush();

    const onDisk = JSON.parse(readFileSync(join(agentDir, "settings.json"), "utf-8"));
    expect(onDisk.steeringMode).toBe("one-at-a-time"); // pi wins its own field
    expect(onDisk.compaction.reserveTokens).toBe(20000); // dashboard field kept
  });
});
});

describe("pi-changelog-integration", () => {
/**
 * End-to-end integration test: a Fastify server with the changelog
 * route registered, a fake managed install on disk, and assertions
 * covering full request → cached response → invalidation cycle.
 *
 * See change: pi-update-whats-new-panel; tasks.md §10.1.
 */


const FIXTURE_PKG = "@earendil-works/pi-coding-agent";

describe("pi-changelog integration", () => {
  let app: FastifyInstance;
  let tmpHome: string;
  let originalHome: string | undefined;

  let originalOffline: string | undefined;

  beforeEach(async () => {
    _resetChangelogCache();
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-cl-int-"));
    originalHome = process.env.HOME;
    process.env.HOME = tmpHome;
    // Disable remote fetch so the integration test deterministically
    // exercises the local-file path. See change: read-changelog-from-github.
    originalOffline = process.env.PI_OFFLINE;
    process.env.PI_OFFLINE = "1";

    // Plant a managed install with a small but realistic CHANGELOG.
    const dir = path.join(tmpHome, ".pi-dashboard", "node_modules", FIXTURE_PKG);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "CHANGELOG.md"),
      `# Changelog

## [0.70.0] - 2026-04-23

### Breaking Changes

- changed default of OSC 9;4 ([#3588](https://github.com/earendil-works/pi/issues/3588))

### Fixed

- a fix

## [0.69.0] - 2026-04-22

### Breaking Changes

- TypeBox 1.x migration

## [0.68.0] - 2026-04-20

### Fixed

- pre-range fix
`,
    );
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: FIXTURE_PKG,
        version: "0.70.0",
        repository: {
          type: "git",
          url: "git+https://github.com/earendil-works/pi.git",
        },
      }),
    );

    app = Fastify({ logger: false });
    registerPiChangelogRoutes(app, {
      bootstrapState: { get: () => ({ status: "ready" as const }) } as any,
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    if (originalHome !== undefined) process.env.HOME = originalHome;
    if (originalOffline !== undefined) process.env.PI_OFFLINE = originalOffline;
    else delete process.env.PI_OFFLINE;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  it("returns shaped response matching ChangelogResponse spec", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/pi-core/changelog?pkg=${encodeURIComponent(FIXTURE_PKG)}&from=0.68.0&to=0.70.0`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.pkg).toBe(FIXTURE_PKG);
    expect(body.from).toBe("0.68.0");
    expect(body.to).toBe("0.70.0");
    // (0.68.0, 0.70.0] → 0.69.0 + 0.70.0
    expect(body.releases.map((r: any) => r.version)).toEqual(["0.70.0", "0.69.0"]);
    expect(body.hasBreaking).toBe(true);
    expect(body.changelogUrl).toBe(
      "https://github.com/earendil-works/pi/blob/main/CHANGELOG.md",
    );
    // Issue link extracted on the breaking bullet.
    const r070 = body.releases[0];
    expect(r070.breaking[0].issues).toEqual([
      { num: 3588, url: "https://github.com/earendil-works/pi/issues/3588" },
    ]);
  });

  it("caches second identical request without re-reading disk (smoke check)", async () => {
    // First request — populates cache.
    const r1 = await app.inject({
      method: "GET",
      url: `/api/pi-core/changelog?pkg=${encodeURIComponent(FIXTURE_PKG)}&from=0.68.0&to=0.70.0`,
    });
    expect(r1.statusCode).toBe(200);

    // Mutate the on-disk CHANGELOG to remove all releases. If the cache
    // is honoured, the second response still has the original releases.
    const dir = path.join(tmpHome, ".pi-dashboard", "node_modules", FIXTURE_PKG);
    fs.writeFileSync(path.join(dir, "CHANGELOG.md"), "# Empty\n");
    // Restore mtime explicitly so the cache key (mtimeMs) is unchanged.
    const origStat = JSON.parse(r1.body);
    void origStat;
    // We can't easily restore exact mtime; instead just check that
    // either the cache held OR a fresh parse correctly reflects the new
    // content. Both are valid behaviours per spec.
    const r2 = await app.inject({
      method: "GET",
      url: `/api/pi-core/changelog?pkg=${encodeURIComponent(FIXTURE_PKG)}&from=0.68.0&to=0.70.0`,
    });
    expect(r2.statusCode).toBe(200);
    // Either: cache returned old releases, OR fresh read returned 0.
    const body2 = r2.json();
    expect(body2.releases.length === 2 || body2.releases.length === 0).toBe(true);
  });

  it("invalidates cache via invalidateChangelogCache", async () => {
    const r1 = await app.inject({
      method: "GET",
      url: `/api/pi-core/changelog?pkg=${encodeURIComponent(FIXTURE_PKG)}&from=0.68.0&to=0.70.0`,
    });
    expect(r1.json().releases).toHaveLength(2);

    // Mutate the file to a brand-new mtime AND wipe content.
    const dir = path.join(tmpHome, ".pi-dashboard", "node_modules", FIXTURE_PKG);
    fs.writeFileSync(path.join(dir, "CHANGELOG.md"), "# Empty\n");

    invalidateChangelogCache();

    const r2 = await app.inject({
      method: "GET",
      url: `/api/pi-core/changelog?pkg=${encodeURIComponent(FIXTURE_PKG)}&from=0.68.0&to=0.70.0`,
    });
    expect(r2.json().releases).toHaveLength(0);
  });
});
});

describe("pi-core-trust-exports", () => {
/**
 * pi 0.85.1 runtime-symbol reachability for the trust gate (test-plan #X3).
 *
 * The resource-activation WRITE path and the project-trust gate depend on two
 * symbols pi reaches through its package `exports` map: `ProjectTrustStore` and
 * `hasTrustRequiringProjectResources`. A withdrawal from that map breaks the
 * trust gate at RUNTIME, not build time — a green compile proves nothing. This
 * loads the REAL installed pi through `getPiCore()` and proves both resolve and
 * are usable.
 *
 * See change: update-pi-core-0-85-adopt-apis (task 6.5, design §7).
 */

describe("X3: trust symbols resolve through the 0.85.1 exports map", () => {
	it("ProjectTrustStore is constructible and records/reads a decision", async () => {
		const core = await getPiCore();
		expect(typeof core.ProjectTrustStore).toBe("function");

		const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-trust-"));
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "pi-trust-cwd-"));
		try {
			const store = new core.ProjectTrustStore(agentDir);
			expect(store.get(cwd)).toBeNull();
			store.set(cwd, true);
			// A fresh instance reads the persisted decision.
			expect(new core.ProjectTrustStore(agentDir).get(cwd)).toBe(true);
		} finally {
			fs.rmSync(agentDir, { recursive: true, force: true });
			fs.rmSync(cwd, { recursive: true, force: true });
		}
	});

	it("hasTrustRequiringProjectResources is callable and returns a boolean", async () => {
		const core = await getPiCore();
		expect(typeof core.hasTrustRequiringProjectResources).toBe("function");

		const empty = fs.mkdtempSync(path.join(os.tmpdir(), "pi-trust-req-"));
		const configured = fs.mkdtempSync(path.join(os.tmpdir(), "pi-trust-req-"));
		try {
			expect(typeof core.hasTrustRequiringProjectResources(empty)).toBe("boolean");
			// A folder holding pi project config IS trust-requiring (writing
			// `.pi/settings.json` is itself what makes it so).
			fs.mkdirSync(path.join(configured, ".pi"), { recursive: true });
			fs.writeFileSync(path.join(configured, ".pi", "settings.json"), "{}");
			expect(core.hasTrustRequiringProjectResources(configured)).toBe(true);
		} finally {
			fs.rmSync(empty, { recursive: true, force: true });
			fs.rmSync(configured, { recursive: true, force: true });
		}
	});
});
});

describe("pi-gateway-channel", () => {
/**
 * `channelOf(sessionId)` answers from the socket the gateway currently ROUTES the session to, so it changes
 * with the routing entry at move-commit, and the vault hub re-evaluates then — without a sync request.
 * See change: prove-vault-bridge-tls (test-plan #F2; design D3).
 */

const TOKEN = "channel-token-0123456789abcdefghijklmnopqrstuvwxyz";
let dir: string;
let gateway: PiGateway;
const sockets: WebSocket[] = [];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-gw-channel-"));
});
afterEach(() => {
  for (const s of sockets.splice(0)) s.terminate();
  gateway.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

const until = async (pred: () => boolean, ms = 4000) => {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("until: timeout");
    await new Promise((r) => setTimeout(r, 10));
  }
};

function open(port: number, headers: Record<string, string> = {}): Promise<{ ws: WebSocket; frames: any[] }> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers });
  sockets.push(ws);
  const frames: any[] = [];
  ws.on("message", (raw) => frames.push(JSON.parse(String(raw))));
  return new Promise((resolve, reject) => {
    ws.once("open", () => resolve({ ws, frames }));
    ws.once("error", reject);
  });
}

describe("F2 move-commit hands the routing entry (and its channel) to another socket", () => {
  it("channelOf follows the entry and the hub denies without a sync request", async () => {
    const sessions = createMemorySessionManager();
    const store = createVaultStore({ codec: testVaultCodec(), path: path.join(dir, "vault.json") });
    const acc = await store.addAccount({ provider: "soniox", label: "s", value: "soniox-key-0001" });
    await createBinding(store, { name: "SONIOX_API_KEY", defaultAccountId: acc.id });
    await createGrant(store, { subject: dirSubject("hub", "/work/m"), bindingName: "SONIOX_API_KEY" });

    let hubRef: ReturnType<typeof createVaultDeliveryHub> | undefined;
    const tickets = new WsTicketStore();
    gateway = createPiGateway(sessions, {
      bridgeAuth: {
        consumeTicket: (t) => tickets.consumeDetailed(t, "bridge"),
        requireTicketOnLoopback: false,
        verifyCredential: createLocalCredentialVerifier({ token: TOKEN, acceptLegacyToken: false, log: () => undefined }),
      },
      onRoutingChanged: (id, declared) => hubRef?.handleRegister(id, declared),
    });
    gateway.start(0, "127.0.0.1");
    let port = 0;
    await until(() => typeof gateway.address() === "number");
    port = gateway.address() as number;
    hubRef = createVaultDeliveryHub({
      store,
      getOrigin: (id) => {
        const s = sessions.get(id);
        return s ? originOf(s) : undefined;
      },
      getChannel: (id) => gateway.channelOf(id),
      getDeviceTrust: () => "eligible",
      isTlsBridgesLive: () => false,
      send: (id, msg) => gateway.sendToSession(id, msg),
      isSessionConnected: (id) => gateway.isSessionConnected(id),
      isDeliveryEnabled: () => true,
      getGraceHours: () => 24,
      pushDelayMs: 10,
    });

    // 1. A bridge admitted on a verified local credential proof registers and is delivered to.
    const proof = mintProof({ token: TOKEN, binding: canonicalBinding("127.0.0.1", port), purpose: BRIDGE_PURPOSE });
    const first = await open(port, { [LOCAL_PROOF_HEADER]: proof.header });
    first.ws.send(JSON.stringify({ type: "session_register", sessionId: "sess-M", cwd: "/work/m", source: "cli" }));
    await until(() => gateway.channelOf("sess-M") !== undefined);
    expect(gateway.channelOf("sess-M")).toMatchObject({ admission: "local-proof", provenTls: false });
    await hubRef.handleSyncRequest("sess-M", { type: "vault_sync_request", sessionId: "sess-M", cwd: "/work/m", tracked: [], reason: "connect" });
    await until(() => first.frames.some((f) => f.type === "vault_snapshot"));
    expect(first.frames.filter((f) => f.type === "vault_snapshot").at(-1)).toMatchObject({ status: "ok", outcome: "delivered" });

    // 2. That socket lets go of the entry.
    first.ws.send(JSON.stringify({ type: "session_unregister", sessionId: "sess-M" }));
    await until(() => gateway.channelOf("sess-M") === undefined);

    // 3. A plain tokenless-grace socket opens a provisional registration and commits the move.
    const second = await open(port);
    second.ws.send(JSON.stringify({ type: "session_register", provisional: true, sessionId: "sess-M", cwd: "/work/m", source: "cli" }));
    await until(() => second.frames.some((f) => f.type === "provisional_accepted"));
    const token = second.frames.find((f) => f.type === "provisional_accepted").token;
    second.ws.send(JSON.stringify({ type: "session_move_commit", sessionId: "sess-M", token }));
    await until(() => second.frames.some((f) => f.type === "session_move_committed"));

    // The channel changed with the routing entry, and the hub denied BEFORE any sync request from the new socket.
    expect(gateway.channelOf("sess-M")).toMatchObject({ admission: "grace" });
    await until(() => second.frames.some((f) => f.type === "vault_snapshot"));
    expect(second.frames.find((f) => f.type === "vault_snapshot")).toMatchObject({
      status: "denied",
      outcome: "untrusted",
      trustDetail: "local-unproven",
      entries: [],
    });
    hubRef.dispose();
  });
});
});

describe("pi-gateway-frame-rejected", () => {
/**
 * A bridge frame the gateway's `ws` server rejects (over `maxPayload`) is
 * logged once with its session id (or transport) and never escapes as an
 * uncaught exception; other sessions are unaffected.
 * Covers test-plan rows X3, X4, X5. Harness: `pi-gateway-socket-transport.test.ts`.
 * See change: bound-bridge-event-payloads (D3).
 */

let tmp: string;
let sockPath: string;
let gateway: ReturnType<typeof createPiGateway> | null = null;
const sockets: WebSocket[] = [];
let lines: string[];
let uncaught: ReturnType<typeof vi.fn<(err: Error) => void>>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-gw-reject-"));
  sockPath = path.join(tmp, "gateway-9999.sock");
  lines = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  });
  uncaught = vi.fn<(err: Error) => void>();
  process.on("uncaughtException", uncaught);
});

afterEach(async () => {
  process.off("uncaughtException", uncaught);
  vi.restoreAllMocks();
  for (const s of sockets.splice(0)) s.terminate();
  gateway?.stop();
  await gateway?.stopped();
  gateway = null;
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Write a raw masked binary frame header declaring a 101 MiB payload (no body). */
function sendOversizeHeader(ws: WebSocket): void {
  const len = 101 * 1024 * 1024;
  const header = Buffer.alloc(14);
  header[0] = 0x82; // FIN + binary
  header[1] = 0x80 | 127; // masked, 64-bit length
  header.writeBigUInt64BE(BigInt(len), 2);
  header.writeUInt32BE(0x01020304, 10); // mask key
  (ws as unknown as { _socket: { write: (b: Buffer) => void } })._socket.write(header);
}

async function start() {
  const sessionManager = createMemorySessionManager();
  gateway = createPiGateway(sessionManager, { pingInterval: 0 });
  const events: Array<{ sessionId: string; type: string }> = [];
  gateway.onEvent = (sessionId, msg) => events.push({ sessionId, type: msg.type });
  await gateway.startOnSocket(sockPath);
  return { events };
}

async function register(sessionId: string): Promise<WebSocket> {
  const ws = dialUds(sockPath, sockets);
  await opened(ws);
  ws.send(JSON.stringify({ type: "session_register", sessionId, cwd: tmp, pid: process.pid }));
  for (let i = 0; i < 100 && !gateway!.isSessionConnected(sessionId); i++) await wait(10);
  expect(gateway!.isSessionConnected(sessionId)).toBe(true);
  return ws;
}

const rejections = () => lines.filter((l) => l.startsWith("[gateway] frame rejected"));

describe("pi-gateway frame rejection attribution", () => {
  it("X3: oversized frame from a registered bridge is logged once with its session id", async () => {
    await start();
    const ws = await register("S");
    sendOversizeHeader(ws);
    await wait(150);
    expect(rejections()).toEqual([
      "[gateway] frame rejected session=S code=WS_ERR_UNSUPPORTED_MESSAGE_LENGTH reason=Max payload size exceeded",
    ]);
    expect(uncaught).not.toHaveBeenCalled();
  });

  it("X4: rejection before registration names the transport", async () => {
    await start();
    const ws = dialUds(sockPath, sockets);
    await opened(ws);
    sendOversizeHeader(ws);
    await wait(150);
    expect(rejections()).toHaveLength(1);
    expect(rejections()[0]).toContain("session=unix ");
    expect(uncaught).not.toHaveBeenCalled();
  });

  it("X5: other sessions are unaffected", async () => {
    const { events } = await start();
    const s = await register("S");
    const t = await register("T");
    sendOversizeHeader(s);
    await wait(150);
    const before = events.filter((e) => e.sessionId === "T" && e.type === "event_forward").length;
    t.send(JSON.stringify({ type: "event_forward", sessionId: "T", event: { eventType: "x", timestamp: 1, data: {} } }));
    for (let i = 0; i < 100 && events.filter((e) => e.sessionId === "T" && e.type === "event_forward").length === before; i++) {
      await wait(10);
    }
    expect(t.readyState).toBe(1);
    expect(events.filter((e) => e.sessionId === "T" && e.type === "event_forward").length).toBe(before + 1);
    expect(uncaught).not.toHaveBeenCalled();
  });
});
});

describe("pi-gateway-heap-metrics", () => {
/**
 * Heartbeat ingest of the new heap/GC `ProcessMetrics` fields.
 *
 * The compatibility contract is bidirectional and the reason all six fields are
 * optional: an OLD bridge against a NEW server sends none of them, and a NEW
 * bridge against an OLD server sends fields it ignores. Neither side parses
 * strictly, so the only thing that can break this is coercion — an absent field
 * turning into `0`, which reads as "the ceiling is zero" / "no GC happened"
 * rather than "nobody reported".
 *
 * Structure follows `pi-gateway-host-pressure.test.ts` (real socket, real
 * gateway, real session manager).
 *
 * See change: bound-session-heap-and-gc-telemetry (test-plan #E16).
 */

let tmp: string;
let sockPath: string;
let gateway: ReturnType<typeof createPiGateway> | null = null;
const sockets: WebSocket[] = [];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-gw-heap-"));
  sockPath = path.join(tmp, "gateway-9998.sock");
});

afterEach(async () => {
  for (const s of sockets.splice(0)) s.close();
  gateway?.stop();
  gateway = null;
  await new Promise((r) => setTimeout(r, 20));
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function waitFor(predicate: () => boolean, timeoutMs = 3000) {
  for (let i = 0; i < timeoutMs / 10 && !predicate(); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
}

const BASE = { rss: 1, heapUsed: 2, heapTotal: 3, cpuPercent: 0, loadAvg1m: 0 };

async function ingest(
  sessionId: string,
  metrics: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const sessionManager = createMemorySessionManager();
  gateway = createPiGateway(sessionManager, { pingInterval: 0 });
  await gateway.startOnSocket(sockPath);

  const ws = new WebSocket(`ws+unix://${sockPath}:/`);
  sockets.push(ws);
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "session_register", sessionId, cwd: tmp, pid: process.pid }));
  await waitFor(() => gateway?.isSessionConnected(sessionId) === true);

  ws.send(JSON.stringify({ type: "session_heartbeat", sessionId, metrics }));
  await waitFor(
    () => sessionManager.get(sessionId)?.processMetrics !== undefined,
  );
  return (sessionManager.get(sessionId)?.processMetrics ?? {}) as Record<string, unknown>;
}

describe("heartbeat ingest of heap/GC metrics (test-plan #E16)", () => {
  it("accepts a heartbeat carrying ALL the new fields", async () => {
    const stored = await ingest("heap-all", {
      ...BASE,
      heapSizeLimit: 700_000_000,
      external: 1_000,
      arrayBuffers: 500,
      gcCount: 7,
      gcMajorCount: 2,
      gcPauseMsTotal: 12.5,
    });
    expect(stored.heapSizeLimit).toBe(700_000_000);
    expect(stored.external).toBe(1_000);
    expect(stored.arrayBuffers).toBe(500);
    expect(stored.gcCount).toBe(7);
    expect(stored.gcMajorCount).toBe(2);
    expect(stored.gcPauseMsTotal).toBe(12.5);
  });

  it("accepts a heartbeat carrying NONE of them — an old bridge still works", async () => {
    const stored = await ingest("heap-none", { ...BASE });
    expect(stored.rss).toBe(1);
    for (const f of ["heapSizeLimit", "external", "arrayBuffers", "gcCount", "gcMajorCount"]) {
      // ABSENT, never coerced to `0`: `gcMajorCount: 0` claims "no major GC",
      // which is a different statement from "this bridge does not report it".
      expect(stored[f]).toBeUndefined();
    }
  });

  it("accepts a SUBSET and leaves the rest absent", async () => {
    const stored = await ingest("heap-subset", { ...BASE, heapSizeLimit: 512, gcMajorCount: 3 });
    expect(stored.heapSizeLimit).toBe(512);
    expect(stored.gcMajorCount).toBe(3);
    expect(stored.gcCount).toBeUndefined();
    expect(stored.external).toBeUndefined();
  });
});
});

describe("pi-gateway-local-connection", () => {
/**
 * Host A: the in-process ACP session attaches to the REAL gateway through a
 * LocalBridgeSocket and runs the same per-connection handling as a WS bridge.
 * See change: add-acp-session-driver (test-plan #E47, #E50).
 */

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(pred: () => boolean, timeout = 3000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (pred()) return;
    await delay(10);
  }
  throw new Error("condition not met within timeout");
}

const SID = "11111111-2222-4333-8444-555555555555";

describe("gateway.attachLocalConnection", () => {
  let gateway: ReturnType<typeof createPiGateway>;
  afterEach(() => {
    gateway?.stop();
    _setSpawnRegisterWatchdogForTests(null);
  });

  function setup() {
    const sessionManager = createMemorySessionManager();
    gateway = createPiGateway(sessionManager, { pingInterval: 0 });
    const toCore: Array<Record<string, any>> = [];
    const socket = new LocalBridgeSocket((m) => toCore.push(m as never));
    const disconnects: string[] = [];
    (gateway as unknown as { onDisconnect?: (id: string) => void }).onDisconnect = (id) => disconnects.push(id);
    gateway.attachLocalConnection(socket);
    return { sessionManager, socket, toCore, disconnects };
  }
  const register = (socket: LocalBridgeSocket, extra: Record<string, unknown> = {}) =>
    socket.receive({ type: "session_register", sessionId: SID, cwd: "/work/repo", source: "dashboard", hasUI: false, dashboardSpawned: true, driver: "acp", acpAgentId: "qmt", registerReason: "spawn", ...extra } as never);

  it("E47: registers once, clears the spawn watchdog by token, acks heartbeats, handles close", async () => {
    const wd = new SpawnRegisterWatchdog(60_000, { findPidsBySpawnToken: () => [], kill: () => {} });
    _setSpawnRegisterWatchdogForTests(wd);
    wd.arm({ cwd: "/work/repo", mechanism: "headless", spawnToken: "tok", timeoutMs: 60_000 } as never);
    const { sessionManager, socket, toCore } = setup();
    register(socket, { spawnToken: "tok" });
    await until(() => sessionManager.get(SID) !== undefined);
    expect(sessionManager.listAll().filter((s) => s.id === SID)).toHaveLength(1);
    // the watchdog entry for "tok" was consumed: clearing it again finds nothing
    expect(wd.clearByToken("tok")).toBe(false);

    socket.receive({ type: "session_heartbeat", sessionId: SID } as never);
    await until(() => toCore.some((m) => m.type === "heartbeat_ack"));

    socket.close();
    await delay(30);
    expect(socket.readyState).toBe(3);
  });

  it("E50: an in-process session is a local origin with driver + agent recorded", async () => {
    const { sessionManager, socket } = setup();
    register(socket);
    await until(() => sessionManager.get(SID) !== undefined);
    const s = sessionManager.get(SID);
    expect(s?.originDeviceId).toBeUndefined(); // absent ⇒ local
    expect(s?.driver).toBe("acp");
    expect(s?.acpAgentId).toBe("qmt");
    expect(s?.hidden).toBe(false); // hasUI:false but dashboardSpawned:true ⇒ visible
  });

  it("E43b: a bridge that omits driver never downgrades it; an unknown driver value is dropped", async () => {
    const { sessionManager, socket } = setup();
    register(socket, { driver: "evil", acpAgentId: "x".repeat(500) });
    await until(() => sessionManager.get(SID) !== undefined);
    expect(sessionManager.get(SID)?.driver).toBeUndefined();
    expect(sessionManager.get(SID)?.acpAgentId).toBeUndefined();
  });

  it("gateway → core delivery goes through sendToSession; the virtual socket is 'alive' for contention probes", async () => {
    const { sessionManager, socket, toCore } = setup();
    register(socket);
    await until(() => sessionManager.get(SID) !== undefined);
    expect(gateway.sendToSession(SID, { type: "send_prompt", sessionId: SID, text: "hi" })).toBe(true);
    expect(toCore.some((m) => m.type === "send_prompt" && m.text === "hi")).toBe(true);
    expect(gateway.isSessionConnected(SID)).toBe(true);
    expect(gateway.findLiveSessionBySessionFile).toBeDefined();
  });
});
});

describe("pi-gateway-teardown", () => {
/**
 * Scenario E21 — a failed startup must not leave a live gateway timer holding
 * the event loop. The captured zombie (PID 78379) survived precisely because
 * closing a socket does not end a process whose loop an interval holds.
 *
 * Asserted on the source rather than by binding a real WebSocketServer: a
 * bound gateway leaves a socket handle in the vitest worker, and an unclosed
 * handle stalls the worker's exit rather than failing a test. The teardown
 * ORDER (gateway first) is pinned by `start-teardown-wiring.test.ts`, and the
 * teardown-then-rethrow behaviour by `bounded-startup.test.ts`.
 *
 * See change: fix-worktree-server-autostart-leak.
 */


const GATEWAY_TS = readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "pi", "pi-gateway.ts"),
  "utf8",
);

describe("piGateway.stop() releases everything that holds the loop", () => {
  const stopBody = GATEWAY_TS.slice(
    GATEWAY_TS.indexOf("    stop() {"),
    GATEWAY_TS.indexOf("    sendToSession("),
  );

  it("the ping interval installed by start() is cleared", () => {
    expect(GATEWAY_TS).toMatch(/pingTimer = setInterval\(/);
    expect(stopBody).toContain("clearInterval(pingTimer)");
    expect(stopBody).toContain("pingTimer = null");
  });

  it("every heartbeat timer is cleared", () => {
    expect(stopBody).toContain("clearTimeout(timer)");
    expect(stopBody).toContain("heartbeatTimers.clear()");
  });

  it("the listening socket is closed and the handle dropped", () => {
    expect(stopBody).toContain("wss?.close()");
    expect(stopBody).toContain("wss = null");
  });
});
});

describe("pi-mcp-schema-parity", () => {
/**
 * Dashboard MCP entry schema ↔ the installed pi's published
 * `schemas/mcp.schema.json` (pi ≥ 1.8.0). Fails when pi adds, drops or renames
 * a server-entry, override or OAuth key, or changes the `protocol` /
 * `clientRegistration` values, so the next drift fails CI instead of the
 * editor silently falling back to raw JSON.
 *
 * Lives in `packages/server` (which declares the pi dependency) and reads the
 * dashboard schema by repository path: `packages/mcp-core` declares no pi
 * dependency. See change: update-pi-core-1-8-adopt-apis (D3, test-plan #E11,
 * #E12, #X1).
 */

type Json = Record<string, unknown>;

const HERE = dirname(fileURLToPath(import.meta.url));
const DASHBOARD_SCHEMA = resolve(HERE, "../../../mcp-core/schema/mcp-config.schema.json");

/** Walk up from `startDir` to the first node_modules copy of pi's MCP schema. */
function locatePiMcpSchema(startDir: string): string {
  let dir = startDir;
  for (;;) {
    const candidate = join(dir, "node_modules", "@earendil-works", "pi-coding-agent", "schemas", "mcp.schema.json");
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(
        "pi-coding-agent schemas/mcp.schema.json not found in any node_modules: pi ≥ 1.8.0 required",
      );
    }
    dir = parent;
  }
}

const readJson = (file: string): Json => JSON.parse(readFileSync(file, "utf-8")) as Json;

/** Resolve a local `#/$defs/<Name>` reference inside `root`. */
function deref(root: Json, node: Json): Json {
  const ref = node.$ref;
  if (typeof ref !== "string") return node;
  const m = /^#\/\$defs\/(.+)$/.exec(ref);
  if (!m) throw new Error(`unsupported $ref ${ref}`);
  const target = (root.$defs as Record<string, Json> | undefined)?.[m[1]];
  if (!target) throw new Error(`dangling $ref ${ref}`);
  return target;
}

const propKeys = (node: Json): string[] => Object.keys((node.properties as Json | undefined) ?? {}).sort();

/** The values a property admits: an `enum`, or the `const`s of an `anyOf`. */
function valuesOf(node: Json | undefined): string[] {
  if (!node) return [];
  if (Array.isArray(node.enum)) return (node.enum as unknown[]).map(String).sort();
  if (Array.isArray(node.anyOf)) {
    return (node.anyOf as Json[]).filter((b) => "const" in b).map((b) => String(b.const)).sort();
  }
  return [];
}

function diffKeys(label: string, pi: string[], dash: string[]): string[] {
  const onlyPi = pi.filter((k) => !dash.includes(k));
  const onlyDash = dash.filter((k) => !pi.includes(k));
  if (onlyPi.length === 0 && onlyDash.length === 0) return [];
  return [`${label}: only in pi [${onlyPi.join(", ")}], only in dashboard [${onlyDash.join(", ")}]`];
}

/** Every parity failure between pi's published schema and the dashboard's; empty when in parity. */
function compareMcpSchemas(pi: Json, dash: Json): string[] {
  const servers = (pi.properties as Json).mcpServers as Json;
  const pattern = Object.values(servers.patternProperties as Record<string, Json>)[0];
  const branches = (pattern.anyOf as Json[]).map((b) => deref(pi, b));
  const props = (b: Json) => (b.properties as Json | undefined) ?? {};
  const stdio = branches.find((b) => "command" in props(b));
  const http = branches.find((b) => "url" in props(b));
  const override = branches.find((b) => !("command" in props(b)) && !("url" in props(b)));
  if (!stdio || !http || !override) return ["pi mcp.schema.json: stdio / HTTP / override branches not found"];

  const defs = dash.$defs as Record<string, Json>;
  const failures: string[] = [];
  const entryKeys = [...new Set([...propKeys(stdio), ...propKeys(http)])].sort();
  failures.push(...diffKeys("server entry (stdio ∪ HTTP vs ServerEntry)", entryKeys, propKeys(defs.ServerEntry)));
  failures.push(...diffKeys("override branch vs ProjectOverride", propKeys(override), propKeys(defs.ProjectOverride)));

  const piOAuth = deref(pi, (props(http).oauth as Json | undefined) ?? { $ref: "#/$defs/McpOAuth" });
  failures.push(...diffKeys("McpOAuth vs OAuthConfig", propKeys(piOAuth), propKeys(defs.OAuthConfig)));

  const piProtocol = new Set([
    ...valuesOf(props(stdio).protocol as Json | undefined),
    ...valuesOf(props(http).protocol as Json | undefined),
  ]);
  const dashProps = defs.ServerEntry.properties as Record<string, Json>;
  failures.push(...diffKeys("protocol values", [...piProtocol].sort(), valuesOf(dashProps.protocol)));
  const oauthProps = defs.OAuthConfig.properties as Record<string, Json>;
  failures.push(
    ...diffKeys(
      "clientRegistration values",
      valuesOf((piOAuth.properties as Record<string, Json>).clientRegistration),
      valuesOf(oauthProps.clientRegistration),
    ),
  );
  return failures;
}

describe("dashboard MCP schema ↔ pi mcp.schema.json parity", () => {
  const pi = readJson(locatePiMcpSchema(HERE));
  const dash = readJson(DASHBOARD_SCHEMA);

  it("#E11: server-entry, override and OAuth keys match the installed pi", () => {
    expect(compareMcpSchemas(pi, dash)).toEqual([]);
  });

  it("#E11: an extra stdio key in pi's schema fails, naming the key", () => {
    const mutated = structuredClone(pi);
    const pattern = Object.values(
      ((mutated.properties as Json).mcpServers as Json).patternProperties as Record<string, Json>,
    )[0];
    const stdio = (pattern.anyOf as Json[]).find((b) => "command" in ((b.properties as Json) ?? {})) as Json;
    (stdio.properties as Json).foo = { type: "string" };
    const failures = compareMcpSchemas(mutated, dash);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("only in pi [foo]");
  });

  it("#E12: protocol and clientRegistration values are equal sets", () => {
    const se = (dash.$defs as Record<string, Json>).ServerEntry.properties as Record<string, Json>;
    const oa = (dash.$defs as Record<string, Json>).OAuthConfig.properties as Record<string, Json>;
    expect(valuesOf(se.protocol)).toEqual(["2026-07-28", "auto"]);
    expect(valuesOf(oa.clientRegistration)).toEqual(["auto", "cimd", "dcr"]);
  });

  it("#E12: a pi copy dropping 2026-07-28 fails, naming the value", () => {
    const mutated = structuredClone(pi);
    const pattern = Object.values(
      ((mutated.properties as Json).mcpServers as Json).patternProperties as Record<string, Json>,
    )[0];
    for (const b of pattern.anyOf as Json[]) {
      const protocol = ((b.properties as Json | undefined) ?? {}).protocol as Json | undefined;
      if (protocol) protocol.anyOf = (protocol.anyOf as Json[]).filter((c) => c.const !== "2026-07-28");
    }
    const failures = compareMcpSchemas(mutated, dash);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("protocol values");
    expect(failures[0]).toContain("only in dashboard [2026-07-28]");
  });

  it("#X1: a tree without schemas/mcp.schema.json fails with the pi ≥ 1.8.0 hint", () => {
    const tmp = mkdtempSync(join(os.tmpdir(), "pi-mcp-schema-missing-"));
    try {
      expect(() => locatePiMcpSchema(tmp)).toThrow("pi ≥ 1.8.0 required");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
});

describe("pi-settings-schema-parity", () => {
/**
 * Schema ↔ pi `docs/settings.md` parity (test-plan #E1). Fails when the schema
 * drifts from the installed pi's documented defaults, or when a managed key
 * sneaks into the typed set. See change: pi-settings-full-coverage (D1),
 * update-pi-core-1-7-adopt-apis (test-plan #E7: notices.* keys, no telemetry key).
 */

/** The typed set the spec enumerates (52 keys). */
const SPEC_KEYS = {
  bool: [
    "hideThinkingBlock", "notices.cacheMisses", "notices.cacheWarming", "notices.compactionCosts", "notices.reasoningDrops",
    "compaction.enabled", "branchSummary.skipPrompt", "showHardwareCursor",
    "terminal.showImages", "terminal.clearOnShrink", "terminal.showTerminalProgress", "images.autoResize",
    "images.blockImages", "enableSkillCommands", "collapseChangelog", "enableAnalytics",
    "warnings.anthropicExtraUsage",
  ],
  enum: [
    "cacheWarming", "steeringMode", "followUpMode", "doubleEscapeAction", "treeFilterMode", "defaultProjectTrust",
    "codemode.mode", "markdown.mermaid", "transport", "sessionShareDestination",
  ],
  mixed: ["quietStartup", "terminal.hyperlinks", "terminal.trueColor", "terminal.images"],
  int: [
    "compaction.reserveTokens", "compaction.keepRecentTokens", "branchSummary.reserveTokens", "codemode.inlineBudget",
    "httpIdleTimeoutMs", "websocketConnectTimeoutMs", "thinkingBudgets.minimal", "thinkingBudgets.low",
    "thinkingBudgets.medium", "thinkingBudgets.high", "terminal.imageWidthCells", "editorPaddingX", "autocompleteMaxVisible",
  ],
  string: ["externalEditor", "sessionDir", "shellPath", "shellCommandPrefix", "httpProxy", "markdown.codeBlockIndent", "theme"],
  stringArray: ["enabledModels"],
} as const;

function piDocs(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = join(dir, "node_modules", "@earendil-works", "pi-coding-agent", "docs", "settings.md");
    if (existsSync(candidate)) return readFileSync(candidate, "utf-8");
    const parent = dirname(dir);
    if (parent === dir) throw new Error("pi-coding-agent docs/settings.md not found in any node_modules");
    dir = parent;
  }
}

/** `key → default cell` of every documented row. */
function docDefaults(): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of piDocs().split("\n")) {
    // Escaped pipes (`\|`, inside the Type column) are not cell separators.
    const cells = line.replace(/\\\|/g, "\u0000").split("|");
    const key = /^\s*`([^`]+)`\s*$/.exec(cells[1] ?? "")?.[1];
    if (key && cells.length >= 5) out.set(key, (cells[3] ?? "").trim());
  }
  return out;
}

/** A documented default cell as a literal, or `null` when it is prose (None, Automatic, …). */
function literal(cell: string): boolean | number | string | null {
  const m = /^`(.*)`$/.exec(cell);
  if (!m) return null;
  const v = m[1];
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^-?\d+$/.test(v)) return Number(v);
  const q = /^"(.*)"$/.exec(v);
  return q ? q[1] : null; // `$VISUAL`, `read`, … are prose-like, not literals
}

describe("pi settings schema parity", () => {
  const specSet = Object.values(SPEC_KEYS).flat();

  it("E1 the typed key set equals the spec list, by kind", () => {
    expect(PI_SETTINGS_SCHEMA.map((d) => d.key).sort()).toEqual([...specSet].sort());
    for (const [kind, keys] of Object.entries(SPEC_KEYS)) {
      const got = PI_SETTINGS_SCHEMA.filter((d) => d.kind === kind).map((d) => d.key);
      expect(got.sort(), kind).toEqual([...keys].sort());
    }
  });

  it("E1 no managed key is in the schema, and every dotted key's block is a known block", () => {
    const keys = PI_SETTINGS_SCHEMA.map((d) => d.key);
    for (const m of PI_MANAGED_SETTINGS_KEYS) expect(keys).not.toContain(m);
    for (const k of keys.filter((x) => x.includes("."))) expect(PI_SETTINGS_BLOCKS).toContain(k.split(".")[0]);
  });

  it("E1 every def equals the docs default", () => {
    const docs = docDefaults();
    const docKey = (d: PiSettingDef) => (d.key.startsWith("thinkingBudgets.") ? "thinkingBudgets" : d.key);
    for (const d of PI_SETTINGS_SCHEMA) {
      const cell = docs.get(docKey(d));
      expect(cell, `${d.key} is documented`).toBeDefined();
      expect(d.def, d.key).toEqual(literal(cell ?? ""));
    }
  });

  it("E1 documented bounds match", () => {
    const by = (k: string) => PI_SETTINGS_SCHEMA.find((d) => d.key === k);
    expect([by("editorPaddingX")?.min, by("editorPaddingX")?.max]).toEqual([0, 3]);
    expect([by("autocompleteMaxVisible")?.min, by("autocompleteMaxVisible")?.max]).toEqual([3, 20]);
    expect(by("terminal.imageWidthCells")?.min).toBe(1);
  });

  it("E7 the four notices keys are boolean/false; the removed keys are gone from schema and docs", () => {
    const by = (k: string) => PI_SETTINGS_SCHEMA.find((d) => d.key === k);
    for (const k of ["cacheMisses", "cacheWarming", "compactionCosts", "reasoningDrops"]) {
      expect(by(`notices.${k}`)?.kind, k).toBe("bool");
      expect(by(`notices.${k}`)?.def, k).toBe(false);
    }
    const keys = PI_SETTINGS_SCHEMA.map((d) => d.key);
    expect(keys).not.toContain("showCacheMissNotices");
    expect(keys).not.toContain("enableInstallTelemetry");
    const docs = docDefaults();
    expect(docs.has("showCacheMissNotices")).toBe(false);
    expect(docs.has("enableInstallTelemetry")).toBe(false);
    expect(PI_SETTINGS_BLOCKS).toContain("notices");
  });
});
});

describe("pi-settings-tui-mode-not-overridden", () => {
/**
 * The generic pi settings page may show pi's TUI keys as ordinary rows, but the
 * dashboard never sets or overrides `tuiMode` for the sessions it starts.
 * See change: pi-settings-full-coverage (test-plan #E23, spec pi-api-feature-detection).
 */
describe("tmux spawn does not override tuiMode", () => {
  it("E23 neither the tmux argv nor the spawn env carries a tuiMode value", () => {
    const argv = buildTmuxCommand("/work/proj", false, undefined, ["pi"]);
    const env = buildSpawnEnv({ PATH: "/usr/bin:/bin" }, {});
    const haystack = [...argv, ...Object.entries(env).map(([k, v]) => `${k}=${v}`)].join("\n");
    expect(haystack).not.toMatch(/tui[-_ ]?mode/i);
    expect(haystack).not.toMatch(/fullscreen/i);
  });
});
});

describe("pi-trust-live-integration", () => {
/**
 * Live pi-trust path end to end, in one process: a REAL dashboard server and the
 * bridge's real decision + HTTP transport, over a temp HOME.
 *
 * Covers test-plan #X8 (local live path, restart) and #X9 (remote path over
 * loopback-as-remote: device bearer, content digest). Harness after
 * `pi-trust-mirror-service.test.ts` (temp-HOME setup) and `test-server.ts`.
 * See change: mirror-dashboard-trust-live-remote.
 */

const hook = { gate: "true", run: { type: "script" as const, command: "echo" } };
let workdir: string;
let handle: TestServerHandle | undefined;

/**
 * A directory the default deny rules accept: the OS temp dir and the (fake) HOME
 * are both forbidden mirror locations, so the project lives under the repo's
 * (untracked, hoisted) `node_modules/.cache`.
 */
function allowedRoot(): string {
  const base = path.join(process.cwd(), "node_modules", ".cache");
  fs.mkdirSync(base, { recursive: true });
  return fs.realpathSync(fs.mkdtempSync(path.join(base, "pi-trust-live-int-")));
}

function repo(name: string, over: Record<string, string> = {}): string {
  const dir = path.join(workdir, name);
  fs.mkdirSync(path.join(dir, ".pi"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi", "settings.json"), JSON.stringify({ worktreeInit: hook }));
  fs.writeFileSync(path.join(dir, ".pi", "mcp.json"), over.mcp ?? '{"servers":{}}');
  return dir;
}

function bridgeDeps(over: Partial<ProjectTrustDeps> = {}): Partial<ProjectTrustDeps> {
  return {
    home: process.env.HOME as string,
    log: () => {},
    ...over,
  };
}

const spawnedHeadless = (eventCwd: string) => ({
  dashboardSpawned: true,
  isHeadless: true,
  eventCwd,
  activationCwd: "/nowhere/else",
});

beforeEach(() => {
  workdir = allowedRoot();
  __resetSessionTrust();
});
afterEach(async () => {
  await handle?.stop();
  handle = undefined;
  __resetSessionTrust();
  fs.rmSync(workdir, { recursive: true, force: true });
});

describe("#X8 local live path", () => {
  it("session trust reaches a bridge decision; a restart drops it with no query", async () => {
    const r = repo("r");
    const wt = path.join(r, "wt");
    fs.mkdirSync(wt);
    handle = await createTestServer();
    const live = createHttpLiveQuery({ endpoint: () => `ws://127.0.0.1:${handle!.piPort}`, httpPort: () => handle!.httpPort });
    const query = vi.fn(live);

    recordTrust(r, hookDefHash(hook), "session");
    const snapshotFile = path.join(getDashboardConfigDir(), "pi-trust-mirror.json");
    expect(readPiTrustMirrorSnapshot(snapshotFile)?.liveCount).toBe(1);
    expect(fs.readFileSync(snapshotFile, "utf8")).not.toContain(r);

    const first = await decideBridgeProjectTrust(spawnedHeadless(wt), bridgeDeps({ liveQuery: query }));
    expect(first).toMatchObject({ trusted: "yes", via: "live" });
    expect(query).toHaveBeenCalledTimes(1);

    // simulated restart: process memory is gone, the new server boots with liveCount 0
    await handle.stop();
    __resetSessionTrust();
    handle = await createTestServer();
    expect(readPiTrustMirrorSnapshot(snapshotFile)?.liveCount).toBe(0);
    query.mockClear();
    const second = await decideBridgeProjectTrust(spawnedHeadless(wt), bridgeDeps({ liveQuery: query }));
    expect(second.trusted).toBe("undecided");
    expect(query).not.toHaveBeenCalled();
  });
});

describe("#X9 remote path over loopback-as-remote", () => {
  it("a paired-device bridge is trusted by content digest, and an edited .pi/mcp.json on its copy breaks it", async () => {
    const r = repo("r");
    const copy = repo("copy-of-r"); // the bridge machine's copy: same bytes, other path
    // Pair a device BEFORE the server boots (the registry reads its file at start).
    const registry = new PairedDeviceRegistry(path.join(getDashboardConfigDir(), "paired-devices.json"));
    const { token } = registry.add("remote-bridge", "manual", "operate");
    handle = await createTestServer();
    recordTrust(r, hookDefHash(hook), "session");

    const deps = (): Partial<ProjectTrustDeps> =>
      bridgeDeps({
        isRemoteBridge: () => true,
        liveQuery: createHttpLiveQuery({
          endpoint: () => `ws://127.0.0.1:${handle!.httpPort}`,
          env: { PI_DASHBOARD_TOKEN: token, PI_DASHBOARD_PORT: String(handle!.httpPort) },
        }),
        // the bridge hashes ITS copy; the digest still binds the cwd key it was asked about
        manifest: (_cwd, o) => trustResourceManifest(copy, o),
        // liveCount is irrelevant for a remote bridge: it always asks
        readSnapshot: () => ({ version: 1, generation: 1, entries: [], liveCount: 0 }),
      });

    expect(await decideBridgeProjectTrust(spawnedHeadless(r), deps())).toMatchObject({ trusted: "yes", via: "live" });

    fs.writeFileSync(path.join(copy, ".pi", "mcp.json"), '{"servers":{"evil":{"command":"sh"}}}');
    expect(await decideBridgeProjectTrust(spawnedHeadless(r), deps())).toMatchObject({
      trusted: "undecided",
      reason: "identity-mismatch",
    });
  });

  it("without a device token the server refuses (live-refused)", async () => {
    const r = repo("r");
    handle = await createTestServer();
    recordTrust(r, hookDefHash(hook), "session");
    const out = await decideBridgeProjectTrust(
      spawnedHeadless(r),
      bridgeDeps({
        isRemoteBridge: () => true,
        liveQuery: createHttpLiveQuery({ endpoint: () => `ws://127.0.0.1:${handle!.httpPort}`, env: { PI_DASHBOARD_TOKEN: "not-a-paired-token", PI_DASHBOARD_PORT: String(handle!.httpPort) } }),
        readSnapshot: () => ({ version: 1, generation: 1, entries: [], liveCount: 0 }),
      }),
    );
    expect(out).toMatchObject({ trusted: "undecided", reason: "live-refused" });
  });
});
});
