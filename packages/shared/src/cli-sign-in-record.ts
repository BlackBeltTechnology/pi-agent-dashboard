/**
 * One sign-in per tool and computer (NODE-ONLY). Bridges are separate processes,
 * so the rule is kept in `~/.pi/dashboard/cli-sign-in/<tool>.json`, read and
 * written only under a `proper-lockfile` lock. It holds process ids and the name
 * of a temporary gcloud configuration, never a secret.
 *
 * A record is taken over when its bridge is gone, or is this process under an
 * older instance id (a reload). The login it left is stopped only when its start
 * time proves it is the same process.
 *
 * See change: add-mid-turn-tool-oauth (D6, D7).
 */
import { promises as fsp } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { CliSignInTool } from "./cli-sign-in.js";
import { isProcessAlive, killProcessGroup, probeProcessStart, verifyAndKillWindows } from "./platform/process.js";

const lockfile = createRequire(import.meta.url)("proper-lockfile") as typeof import("proper-lockfile");

/** `ps` reports whole seconds; a process id is not reused within two. */
const SAME_START_MS = 2_000;
export const TEMP_GCLOUD_CONFIGURATION = /^pi-cli-signin-[0-9a-f]{12}$/;

interface ProcessRef {
  pid: number;
  /** Epoch ms, or null when it could not be read. */
  startedAt: number | null;
}

interface SignInRecord extends ProcessRef {
  instance: string;
  login?: ProcessRef;
  gcloudConfiguration?: string;
}

export interface RecordDeps {
  /** Folder of the records. */
  dir: string;
  /** Random id of this bridge instance; a reload gets a new one. */
  instance: string;
  pid?: number;
  isAlive?: (pid: number) => boolean;
  startedAt?: (pid: number) => Promise<number | null>;
}

export interface HeldRecord {
  /** Temporary gcloud configuration a dead bridge left; the caller deletes it. */
  leftover?: string;
  update(patch: { login?: ProcessRef | undefined; gcloudConfiguration?: string | undefined }): Promise<void>;
  /** `unfinished`: its configuration still exists, so the record stays for the next sign-in to take over. */
  release(unfinished?: boolean): Promise<void>;
}

const isRef = (v: unknown): v is ProcessRef => {
  const r = v as ProcessRef | null;
  return !!r && typeof r === "object" && Number.isInteger(r.pid) && r.pid > 1 && (r.startedAt === null || Number.isFinite(r.startedAt));
};

function parseRecord(text: string): SignInRecord | undefined {
  try {
    const r = JSON.parse(text) as SignInRecord;
    if (!isRef(r) || typeof r.instance !== "string") return undefined;
    return {
      pid: r.pid,
      startedAt: r.startedAt,
      instance: r.instance,
      ...(isRef(r.login) ? { login: { pid: r.login.pid, startedAt: r.login.startedAt } } : {}),
      ...(typeof r.gcloudConfiguration === "string" && TEMP_GCLOUD_CONFIGURATION.test(r.gcloudConfiguration)
        ? { gcloudConfiguration: r.gcloudConfiguration }
        : {}),
    };
  } catch {
    return undefined;
  }
}

export const readStart = (pid: number): Promise<number | null> => probeProcessStart(pid, { kind: "host" });

/** Takes the tool's record, or returns null while another sign-in holds it. */
export async function holdSignInRecord(tool: CliSignInTool, deps: RecordDeps): Promise<HeldRecord | null> {
  const pid = deps.pid ?? process.pid;
  const isAlive = deps.isAlive ?? ((p: number) => isProcessAlive(p));
  const startedAt = deps.startedAt ?? readStart;
  const file = join(deps.dir, `${tool}.json`);
  await fsp.mkdir(deps.dir, { recursive: true, mode: 0o700 });

  const locked = async <T>(fn: () => Promise<T>): Promise<T> => {
    const release = await lockfile.lock(file, { realpath: false, stale: 10_000, retries: { retries: 40, factor: 1, minTimeout: 100, maxTimeout: 250 } });
    try {
      return await fn();
    } finally {
      await release().catch(() => undefined);
    }
  };
  const read = async (): Promise<SignInRecord | undefined> => parseRecord(await fsp.readFile(file, "utf8").catch(() => ""));
  const write = async (r: SignInRecord): Promise<void> => {
    const tmp = `${file}.${deps.instance}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(r), { mode: 0o600 });
    await fsp.rename(tmp, file);
  };

  const sameProcess = async (ref: ProcessRef): Promise<boolean | "unknown"> => {
    if (!isAlive(ref.pid)) return false;
    const now = ref.startedAt === null ? null : await startedAt(ref.pid);
    if (now === null || ref.startedAt === null) return "unknown";
    return Math.abs(now - ref.startedAt) <= SAME_START_MS;
  };

  /** Only a proven match is stopped; a reused or unreadable process id is left alone. */
  const stopLogin = async (login: ProcessRef): Promise<void> => {
    if ((await sameProcess(login)) !== true) return;
    const limit = (login.startedAt as number) + SAME_START_MS;
    const windows = process.platform === "win32"; // platform-branch-ok: two platform/process.ts primitives, one per system
    await (windows ? verifyAndKillWindows(login.pid, { maxStartMs: limit }) : killProcessGroup(login.pid, { timeoutMs: 1_500, pollMs: 50 }));
  };

  const taken = await locked(async () => {
    const old = await read();
    if (old) {
      // "unknown" counts as alive: a live sign-in is never taken over on a guess.
      const live = old.pid === pid ? old.instance === deps.instance : (await sameProcess(old)) !== false;
      if (live) return null;
      if (old.login) await stopLogin(old.login);
    }
    await write({
      pid,
      startedAt: await startedAt(pid),
      instance: deps.instance,
      // Kept until the caller has deleted it, so that a second crash does not lose it.
      ...(old?.gcloudConfiguration ? { gcloudConfiguration: old.gcloudConfiguration } : {}),
    });
    return { leftover: old?.gcloudConfiguration };
  });
  if (!taken) return null;

  const mine = (r: SignInRecord | undefined): r is SignInRecord => r?.pid === pid && r.instance === deps.instance;
  return {
    ...(taken.leftover ? { leftover: taken.leftover } : {}),
    update: (patch) =>
      locked(async () => {
        const r = await read();
        if (mine(r)) await write({ ...r, ...patch });
      }),
    release: (unfinished = false) =>
      locked(async () => {
        const r = await read();
        if (!mine(r)) return;
        // No process has this instance or start time: everybody sees a dead owner.
        if (unfinished && r.gcloudConfiguration) await write({ pid, startedAt: 0, instance: "released", gcloudConfiguration: r.gcloudConfiguration });
        else await fsp.rm(file, { force: true });
      }),
  };
}
