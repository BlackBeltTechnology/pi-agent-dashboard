/**
 * Durable 0600 write order of the shared providers.json store (change:
 * extract-roles-from-core, P2 task 2.22 / test-plan B30): open `.tmp-<id>`
 * mode 0600 → fsync(tmp fd) → rename onto the file → fsync(dir fd); the final
 * file is 0600 even when the previous file was 0644.
 *
 * (b) the bridge store (`shared/role-config-store.ts`), hardened in place in
 * P6 (design D6, divergence 4): same write order + 0600; corrupt refused.
 *
 * Run with an ephemeral HOME (`HOME=$(mktemp -d) npx vitest run ...`).
 */
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const log = vi.hoisted(() => ({ calls: [] as string[], fds: new Map<number, string>() }));

vi.mock("node:fs", async (orig) => {
  const actual = await orig<typeof import("node:fs")>();
  const openSync = (p: import("node:fs").PathLike, flags?: import("node:fs").OpenMode, mode?: import("node:fs").Mode) => {
    const fd = actual.openSync(p, flags as import("node:fs").OpenMode, mode);
    log.fds.set(fd, String(p));
    log.calls.push(`open ${String(p)} ${flags ?? ""} ${mode === undefined ? "" : (mode as number).toString(8)}`.trim());
    return fd;
  };
  const fsyncSync = (fd: number) => {
    log.calls.push(`fsync ${log.fds.get(fd) ?? fd}`);
    return actual.fsyncSync(fd);
  };
  const renameSync = (a: import("node:fs").PathLike, b: import("node:fs").PathLike) => {
    log.calls.push(`rename ${String(a)} -> ${String(b)}`);
    return actual.renameSync(a, b);
  };
  const wrapped = { ...actual, openSync, fsyncSync, renameSync };
  return { ...wrapped, default: wrapped };
});

import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createProvidersFileService } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import {
  CORRUPT_PROVIDERS_WRITE_ERROR,
  loadRoleConfig,
  saveRoleConfig,
} from "@blackbelt-technology/pi-dashboard-shared/role-config-store.js";

const AGENT_DIR = join(process.env.HOME as string, ".pi", "agent");
const FILE = join(AGENT_DIR, "providers.json");

afterEach(() => {
  rmSync(FILE, { force: true });
  log.calls.length = 0;
  log.fds.clear();
});

describe("B30: providers.json write order and mode", () => {
  it("(a) providersFile.update: open tmp 0600 → fsync tmp → rename → fsync dir; final 0600", async () => {
    mkdirSync(AGENT_DIR, { recursive: true });
    writeFileSync(FILE, JSON.stringify({ providers: {}, roles: {} }));
    chmodSync(FILE, 0o644);
    log.calls.length = 0;

    const res = await createProvidersFileService({ path: () => FILE }).update(["roles"], (d) => ({
      ...d,
      roles: { fast: "a/b" },
    }));
    expect(res).toEqual({ ok: true, changed: true });

    const writes = log.calls.filter((c) => c.includes(".tmp-") || c.startsWith("rename") || c === `fsync ${AGENT_DIR}`);
    expect(writes).toHaveLength(4);
    expect(writes[0]).toMatch(new RegExp(`^open ${FILE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.tmp-\\S+ w 600$`));
    expect(writes[1]).toMatch(/^fsync .*providers\.json\.tmp-/);
    expect(writes[2]).toMatch(new RegExp(`^rename .*providers\\.json\\.tmp-\\S+ -> ${FILE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    expect(writes[3]).toBe(`fsync ${AGENT_DIR}`);
    expect(statSync(FILE).mode & 0o777).toBe(0o600);
  });

  it("(b) bridge store saveRoleConfig: open tmp 0600 → fsync tmp → rename → fsync dir; final 0600; corrupt refused", () => {
    mkdirSync(AGENT_DIR, { recursive: true });
    writeFileSync(FILE, JSON.stringify({ providers: { x: { apiKey: "k" } }, roles: {} }));
    chmodSync(FILE, 0o644);
    log.calls.length = 0;

    const cfg = loadRoleConfig();
    cfg.roles.fast = "a/b";
    saveRoleConfig(cfg);

    const writes = log.calls.filter((c) => c.includes(".tmp-") || c.startsWith("rename") || c === `fsync ${AGENT_DIR}`);
    expect(writes).toHaveLength(4);
    expect(writes[0]).toMatch(new RegExp(`^open ${FILE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.tmp-\\S+ w 600$`));
    expect(writes[1]).toMatch(/^fsync .*providers\.json\.tmp-/);
    expect(writes[2]).toMatch(new RegExp(`^rename .*providers\\.json\\.tmp-\\S+ -> ${FILE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    expect(writes[3]).toBe(`fsync ${AGENT_DIR}`);
    expect(statSync(FILE).mode & 0o777).toBe(0o600);

    // Divergence 4: a corrupt file is refused, never rebuilt from `{}`.
    const corrupt = '{"providers":{"x":{"apiKey":"k"}}';
    writeFileSync(FILE, corrupt);
    log.calls.length = 0;
    expect(() => saveRoleConfig(cfg)).toThrow(CORRUPT_PROVIDERS_WRITE_ERROR);
    expect(readFileSync(FILE, "utf8")).toBe(corrupt);
    expect(log.calls.filter((c) => c.startsWith("rename"))).toEqual([]);
  });
});
