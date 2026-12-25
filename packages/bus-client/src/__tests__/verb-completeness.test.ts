/**
 * S2 — every generated verb resolves to a server receiver.
 * Exemplar: packages/server/src/__tests__/browser-gateway-register-handler.test.ts
 * Triple: generated verb set · enumerate helpers · each resolves to a server
 * receiver, fail if none (test-plan #S2).
 *
 * Receivers are collected statically from the four places the server accepts a
 * `BrowserToServerMessage`:
 *   1. `browser-gateway.ts`      — `case "<verb>":` in the dispatch switch
 *   2. `directory-handler.ts`    — `case "<verb>":` in `handlePiGatewayForward`
 *   3. `server.ts`               — `registerHandler("<verb>", …)`
 *   4. `<plugin>/src/server/*`   — `registerBrowserHandler("<verb>", …)`
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GENERATED_VERBS, VERB_INTERFACE } from "../generated/verbs.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..", "..");
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

function collectReceivers(): Set<string> {
  const recv = new Set<string>();
  const gw = read("packages/server/src/pairing/browser-gateway.ts");
  const dh = read("packages/server/src/browser-handlers/directory-handler.ts");
  const srv = read("packages/server/src/server.ts");
  for (const m of `${gw}${dh}`.matchAll(/case\s+"([a-zA-Z_]+)"/g)) recv.add(m[1]);
  for (const m of srv.matchAll(/registerHandler\(\s*"([a-zA-Z_]+)"/g)) recv.add(m[1]);

  // Plugin server entries register handlers via the plugin runtime. The doc
  // above says `<plugin>/src/server/*` — walk the whole server subtree, not
  // just `index.ts`. The browser-relay plugin registers its three verbs in
  // `status.ts` (`browser_relay_subscribe|unsubscribe|input`), so an
  // index-only scan reported them missing and silently kept the generated verb
  // file stale (a `codegen` run produced a file this test rejected).
  // See change: persist-folder-collapse-server-side (regenerated `verbs.ts`).
  const pkgsDir = path.join(REPO_ROOT, "packages");
  for (const pkg of fs.readdirSync(pkgsDir)) {
    const serverDir = path.join(pkgsDir, pkg, "src", "server");
    if (!fs.existsSync(serverDir)) continue;
    for (const file of serverTsFiles(serverDir)) {
      const src = fs.readFileSync(file, "utf8");
      for (const m of src.matchAll(/registerBrowserHandler\(\s*"([a-zA-Z_]+)"/g)) recv.add(m[1]);
    }
  }
  return recv;
}

/** All non-test `.ts` files under `dir`, recursively. */
function serverTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...serverTsFiles(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

/**
 * @structural-pin receivers are collected statically from four server dispatch sites that cannot be loaded without booting the server
 */
describe("verb completeness (S2)", () => {
  it("every generated verb has a server-side receiver", () => {
    const receivers = collectReceivers();
    const missing = GENERATED_VERBS.filter((v) => !receivers.has(v));
    expect(missing).toEqual([]);
  });

  // See change: worktree-init-confirm-over-ws (test-plan #E9).
  it("#E9 worktree_init_confirm is generated and has a receiver", () => {
    expect(GENERATED_VERBS).toContain("worktree_init_confirm");
    expect(collectReceivers()).toContain("worktree_init_confirm");
  });
});

/** E43: the retired flow verbs are not generated. See change: update-flows-plugin. */
describe("retired flow verbs (E43)", () => {
  it("GENERATED_VERBS has no flow_control / flow_management", () => {
    expect(GENERATED_VERBS).not.toContain("flow_control");
    expect(GENERATED_VERBS).not.toContain("flow_management");
  });
});

/**
 * A34 (task 7.9): the role WS verbs are deleted from core (role writes moved to
 * the roles plugin's REST routes), so the bus-client exposes none of them.
 * See change: extract-roles-from-core (D6).
 */
describe("removed role verbs (A34)", () => {
  it("GENERATED_VERBS / VERB_INTERFACE carry no request_roles or role_* verb", () => {
    const roleVerbs = ["request_roles", "role_set", "role_preset_load", "role_preset_save", "role_preset_delete", "role_remove"];
    for (const v of roleVerbs) expect(GENERATED_VERBS as readonly string[]).not.toContain(v);
    const src = read("packages/bus-client/src/generated/verbs.ts");
    for (const v of roleVerbs) expect(src).not.toContain(`"${v}"`);
    for (const v of roleVerbs) expect(Object.hasOwn(VERB_INTERFACE, v)).toBe(false);
  });
});
