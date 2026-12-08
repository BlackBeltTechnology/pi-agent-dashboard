/**
 * Shared fixtures of `role-bindings.test.ts` (blocking) and `role-bindings.budget.test.ts` (timed copies): a tmp-dir
 * role-bindings store, a fake projector, and the providers.json watcher fixture.
 * See change: migrate-budget-assertions (B-roles-01, B-roles-02).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";
import { type Concrete, createRoleBindings, type Projector } from "../../role-bindings.js";

export const A: Concrete = { provider: "anthropic", id: "claude-haiku-4-5" };

export function setup(initialRoles: Record<string, string> = { fast: "anthropic/claude-haiku-4-5" }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rb-"));
  const storePath = path.join(dir, "role-bindings.json");
  const roles = { ...initialRoles };
  const logs: string[] = [];
  const logger = { info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
  const make = () => createRoleBindings({ storePath, readRoleConfig: () => ({ roles }), logger });
  return { dir, storePath, roles, logs, make };
}

export function fakeProjector(owner: string, initial: Record<string, Concrete> = {}) {
  const target: Record<string, Concrete> = { ...initial };
  const write = vi.fn(async (f: string, r: Concrete) => {
    target[f] = r;
  });
  const p: Projector = {
    owner,
    acceptsField: (f) => /^(observerModel|reflectorModel|slot\d+)$/.test(f),
    read: (f) => target[f],
    write,
  };
  return { p, target, write };
}

/** providers.json watcher fixture (a tmp dir with `{ roles: { fast: "a/A" } }` and a tolerant reader). */
export function wsetup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rw-"));
  const file = path.join(dir, "providers.json");
  fs.writeFileSync(file, JSON.stringify({ roles: { fast: "a/A" } }));
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf-8")).roles as Record<string, string>;
    } catch {
      return {};
    }
  };
  return { dir, file, read };
}
