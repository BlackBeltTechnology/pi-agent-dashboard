// @vitest-environment node
/**
 * B29 (divergence 4): every role writer refuses a corrupt `providers.json`
 * instead of rebuilding it from `{}` — (a) the REST batch route (409),
 * (b) the bridge `roles:set` handler (`success: false`), (c) the agent
 * `update_roles` tool (tool failure). The file bytes stay identical (a
 * byte-exact quarantine sibling is allowed), a log line names the file path,
 * and no log line or response quotes the file content.
 * Lives in the roles plugin (core must not import the plugin); exemplar
 * `packages/server/src/__tests__/provider-routes-corrupt-file.test.ts`.
 * See change: extract-roles-from-core (task 6.16).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createProvidersFileService } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import Fastify from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTmpHome, writeProvidersJson } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { registerRoleModelTools } from "../../../../extension/src/role-model-tools.js";
import { registerRoleEventHandlers } from "../../bridge/role-handlers.js";
import { mountRoleWriteRoutes, ROLES_BATCH_ROUTE } from "../role-write-routes.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const CORRUPT = '{"providers":{"x":{"apiKey":"sk-PLANT"}';

let tmp: ReturnType<typeof useTmpHome>;
let logs: string[];
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());
beforeEach(() => {
  logs = [];
  const capture = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  vi.spyOn(console, "warn").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => (logs.push(String(chunk)), true));
  writeProvidersJson(tmp.home, CORRUPT);
});
afterEach(() => vi.restoreAllMocks());

const agentDir = () => join(tmp.home, ".pi", "agent");
const file = () => join(agentDir(), "providers.json");

function expectUntouched(): void {
  expect(readFileSync(file(), "utf8")).toBe(CORRUPT);
  // Only byte-exact quarantine copies may appear beside it.
  for (const name of readdirSync(agentDir()).filter((n) => n.startsWith("providers.json."))) {
    expect(name).toMatch(/^providers\.json\.corrupt-/);
    expect(readFileSync(join(agentDir(), name), "utf8")).toBe(CORRUPT);
  }
  expect(logs.join("\n")).not.toContain("sk-PLANT");
}

describe("B29: corrupt providers.json is refused by every role writer", () => {
  it("(a) REST batch → 409, path logged, nothing written", async () => {
    const app = Fastify();
    mountRoleWriteRoutes(app, {
      providersFile: createProvidersFileService({ warn: (m) => logs.push(m) }),
      afterWrite: async () => {},
      feed: () => ({}),
    });
    const res = await app.inject({ method: "POST", url: ROLES_BATCH_ROUTE, payload: { set: { fast: "a/b" } } });
    expect(res.statusCode).toBe(409);
    expect(res.body).not.toContain("sk-PLANT");
    expect(logs.some((l) => l.includes(file()))).toBe(true);
    expectUntouched();
  });

  it("(b) bridge roles:set → success false", () => {
    const handlers = new Map<string, (d: unknown) => void>();
    registerRoleEventHandlers({ on: (c, h) => handlers.set(c, h) });
    const data: Record<string, unknown> = { role: "fast", modelId: "a/b" };
    handlers.get("roles:set")?.(data);
    expect(data.success).toBe(false);
    expect(logs.some((l) => l.includes(file()))).toBe(true);
    expectUntouched();
  });

  it("(c) update_roles set_role → tool failure", async () => {
    const tools = new Map<string, { execute: (...a: unknown[]) => Promise<unknown> }>();
    registerRoleModelTools({ registerTool: (t: never) => tools.set((t as { name: string }).name, t), events: { on: () => {} } } as never, {
      getRegistry: () => undefined,
    } as never);
    const result = (await tools.get("update_roles")?.execute("id", { action: "set_role", role: "fast", ref: "a/b" }, null, null, {
      ui: { confirm: async () => true },
    })) as { details: { success: boolean }; content: Array<{ text: string }> };
    expect(result.details.success).toBe(false);
    expect(result.content[0].text).toContain("corrupt");
    expect(JSON.stringify(result)).not.toContain("sk-PLANT");
    expect(logs.some((l) => l.includes(file()))).toBe(true);
    expectUntouched();
  });
});
