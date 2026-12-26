/**
 * One full local test run at a time per machine (change: prevent-flaky-tests, design decisions 1 and 2).
 *
 * The slot is a port on 127.0.0.1: the operating system frees it when the holder dies, so there is no stale
 * lock. A waiting run connects and reads one JSON line about the holder. Any program may own the port, so the
 * line is untrusted: limited in size and time, validated, and printed without control characters.
 */
import net from "node:net";
import { groupAlive } from "./process-tree.mjs";

/** Below the ephemeral port ranges of macOS and Linux. */
const PORT = 28417;
const KIND = "pi-test-slot";
const MAX_REPLY_BYTES = 4096;
const REPLY_ATTEMPTS = 3;
const POLL_MS = 500;
const STATUS_MS = 30_000;
const OLD_TESTS_LIMIT_MS = 10_000;

export const positive = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);

export const gateSettings = (env) => ({
  port: positive(env.PI_TEST_GATE_PORT, PORT),
  replyMs: positive(env.PI_TEST_GATE_REPLY_MS, 5000),
  holderLimitMs: positive(env.PI_TEST_GATE_HOLDER_LIMIT_MS, 30 * 60_000),
  totalLimitMs: positive(env.PI_TEST_GATE_TOTAL_LIMIT_MS, 2 * 60 * 60_000),
  calmLimitMs: positive(env.PI_TEST_GATE_CALM_LIMIT_MS, 3 * 60_000),
  measureMs: positive(env.PI_TEST_GATE_MEASURE_MS, 3000),
  stopGraceMs: positive(env.PI_TEST_STOP_GRACE_MS, 10_000),
});

/** CI, `PI_TEST_GATE=off` and nested runs neither take the slot nor wait. */
export const gateEnabled = (env) => !env.CI && env.PI_TEST_GATE !== "off" && !env.PI_TEST_RUNNER_ACTIVE;

const clean = (text) => text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").slice(0, 300);

/** The validated holder line, or null. */
function parseHolder(text) {
  let line;
  try {
    line = JSON.parse(text);
  } catch {
    return null;
  }
  const id = (n) => Number.isSafeInteger(n) && n > 1;
  if (line?.kind !== KIND || !id(line.pid) || !(line.pgid === null || id(line.pgid))) return null;
  if (![line.tool, line.worktree].every((s) => typeof s === "string") || !Number.isFinite(line.startedAt)) return null;
  return { pid: line.pid, pgid: line.pgid, startedAt: line.startedAt, tool: clean(line.tool), worktree: clean(line.worktree) };
}

/** Listen on the port: the server, `null` when it is in use, or an error. */
function listen(port, holderLine) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      socket.on("error", () => {});
      socket.end(`${JSON.stringify({ kind: KIND, ...holderLine() })}\n`);
      socket.resume();
    });
    server.once("error", (e) => (e.code === "EADDRINUSE" ? resolve(null) : reject(e)));
    server.listen({ port, host: "127.0.0.1", exclusive: true }, () => {
      server.on("error", () => {});
      server.unref();
      resolve(server);
    });
  });
}

/** @returns {Promise<{ state: "holder", holder: object } | { state: "gone" | "silent" | "foreign" }>} */
function ask(port, replyMs) {
  return new Promise((resolve) => {
    let text = "";
    const socket = net.connect({ port, host: "127.0.0.1" });
    const finish = (result) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ state: text ? "foreign" : "silent" }), replyMs);
    const ended = () => {
      if (!text) return finish({ state: "gone" });
      const holder = parseHolder(text);
      finish(holder ? { state: "holder", holder } : { state: "foreign" });
    };
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      text += chunk;
      if (text.length > MAX_REPLY_BYTES) finish({ state: "foreign" });
    });
    socket.on("end", ended);
    socket.on("error", ended);
  });
}

const minutes = (ms) => `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;

const sameHolder = (a, b) => a?.pid === b.pid && a.startedAt === b.startedAt;

/** What to do after each answer of the port: a warning to stop waiting, or null and `delay` ms to the next try. */
class SlotWait {
  constructor({ settings, log, now }) {
    Object.assign(this, { settings, log, now });
    this.start = now();
    this.holder = null;
    this.silent = 0;
    this.goneSince = null;
  }

  next(reply) {
    if (reply.state === "foreign") return { giveUp: "belongs to another program" };
    if (reply.state === "silent") return ++this.silent >= REPLY_ATTEMPTS ? { giveUp: "is in use but does not answer" } : { delay: 0 };
    this.silent = 0;
    if (reply.state === "gone") return this.gone();
    this.goneSince = null;
    return this.held(reply.holder);
  }

  /** The holder has just ended. A program that always hangs up must not keep us here. */
  gone() {
    this.goneSince ??= this.now();
    const tooLong = this.now() - this.goneSince >= REPLY_ATTEMPTS * this.settings.replyMs;
    return tooLong ? { giveUp: "is in use but gives no answer" } : { delay: 100 };
  }

  held(holder) {
    const now = this.now();
    if (!sameHolder(this.holder, holder)) {
      this.holderSince = now;
      this.statusAt = -Infinity;
    }
    this.holder = holder;
    const who = `${holder.tool} in ${holder.worktree} (PID ${holder.pid})`;
    const waited = minutes(now - this.start);
    if (now - this.holderSince >= this.settings.holderLimitMs || now - this.start >= this.settings.totalLimitMs) {
      return { giveUp: `is still held after ${waited}: another full run is still active, ${who}` };
    }
    if (now - this.statusAt >= STATUS_MS) {
      this.statusAt = now;
      this.log(`waiting for ${who}; waited ${waited}. PI_TEST_GATE=off skips the wait.`);
    }
    return { delay: POLL_MS };
  }
}

/**
 * The waiting rules, without sockets.
 * @returns {Promise<{ slot: object | null, previous: object | null }>} `slot` null = run without one (warned)
 */
export async function waitForSlot({ tryTake, askHolder, settings, log, now = Date.now, sleep }) {
  const wait = new SlotWait({ settings, log, now });
  const without = (reason) => {
    log(`warning: ${reason}; running without the machine-wide slot`);
    return { slot: null, previous: null };
  };
  for (;;) {
    let slot;
    try {
      slot = await tryTake();
    } catch (e) {
      return without(`cannot listen on port ${settings.port} (${e.code ?? "error"})`);
    }
    if (slot) return { slot, previous: wait.holder };
    const { giveUp, delay } = wait.next(await askHolder());
    if (giveUp) return without(`port ${settings.port} ${giveUp}`);
    if (delay) await sleep(delay);
  }
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Take the slot, or warn and go on without it.
 * @param {{ tool: string, env: object, log(text: string): void }} options
 * @returns {Promise<{ held: boolean, setGroup(pgid: number | null): void, release(): void }>}
 */
export async function takeSlot({ tool, env, log }) {
  const settings = gateSettings(env);
  const line = { tool, pid: process.pid, pgid: null, worktree: process.cwd(), startedAt: Date.now() };
  const { slot, previous } = await waitForSlot({
    tryTake: () => listen(settings.port, () => line),
    askHolder: () => ask(settings.port, settings.replyMs),
    settings,
    log,
    sleep: pause,
  });
  // A killed holder frees the slot slightly before its tests are gone. Only look: the pid is untrusted.
  if (slot && previous?.pgid && groupAlive(previous.pgid)) {
    log(`waiting for the tests of the ended run (PID ${previous.pid}) to stop`);
    const deadline = Date.now() + OLD_TESTS_LIMIT_MS;
    while (groupAlive(previous.pgid) && Date.now() < deadline) await pause(100);
  }
  return {
    held: slot !== null,
    setGroup(pgid) {
      line.pgid = pgid;
    },
    release() {
      slot?.close();
    },
  };
}
