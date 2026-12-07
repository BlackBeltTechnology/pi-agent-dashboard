/**
 * Registration decision table (test-plan #BE1). See change: add-dashboard-browser-tool.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../connection.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../connection.js")>();
  class FakeConnectionManager {
    constructor() {
      return new Proxy(this, { get: (t, prop) => (prop in t ? (t as never)[prop] : prop === "isConnected" ? false : vi.fn()) });
    }
  }
  return { ...actual, ConnectionManager: FakeConnectionManager };
});

const BRIDGE_KEY = "__pi_dashboard_bridge__";
const g = process as unknown as Record<string, unknown>;

function recordingPi() {
  const tools: Array<{ name: string; parameters: { required?: string[] }; description: string }> = [];
  const startHandlers: Array<(e: unknown, c: unknown) => unknown> = [];
  const pi = new Proxy({} as Record<string, unknown>, {
    get(_t, prop: string) {
      if (prop === "events") return { on: vi.fn(), emit: vi.fn() };
      if (prop === "registerTool") return (t: (typeof tools)[number]) => tools.push(t);
      if (prop === "getAllTools") return () => [];
      if (prop === "on") return (name: string, h: (e: unknown, c: unknown) => unknown) => name === "session_start" && startHandlers.push(h);
      return () => undefined;
    },
  });
  /** Fire session_start on every recorded handler (the browser tool registers there). */
  const start = async () => {
    for (const h of startHandlers) {
      try {
        await h({ type: "session_start" }, { ui: {}, sessionManager: { getSessionId: () => "sid" } });
      } catch {
        /* unrelated bridge handlers may need a fuller context */
      }
    }
  };
  return { pi, tools, start };
}

const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of ["PI_DASHBOARD_BRIDGE", "PI_DASHBOARD_BROWSER_TOOL"]) saved[k] = process.env[k];
  vi.resetModules();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  delete g[BRIDGE_KEY];
});

const cells: Array<{ bridge: "on" | "off"; tool: "unset" | "off"; child: boolean; registers: boolean }> = [];
for (const bridge of ["on", "off"] as const) {
  for (const tool of ["unset", "off"] as const) {
    for (const child of [false, true]) {
      cells.push({ bridge, tool, child, registers: bridge === "on" && tool === "unset" });
    }
  }
}

describe("browser tool registration", () => {
  for (const c of cells) {
    it(`bridge=${c.bridge} PI_DASHBOARD_BROWSER_TOOL=${c.tool} ${c.child ? "re-entry child" : "main"} → ${c.registers ? "registers" : "nothing"}`, async () => {
      process.env.PI_DASHBOARD_BRIDGE = c.bridge;
      if (c.tool === "off") process.env.PI_DASHBOARD_BROWSER_TOOL = "off";
      else delete process.env.PI_DASHBOARD_BROWSER_TOOL;
      const owner = recordingPi();
      if (c.child) g[BRIDGE_KEY] = { generation: 1, pi: owner.pi };
      const { pi, tools, start } = recordingPi();
      const { default: bridge } = await import("../bridge.js");
      await bridge(pi as never);
      expect(tools.filter((t) => t.name === "browser")).toHaveLength(0); // never at load time
      await start();
      const browser = tools.filter((t) => t.name === "browser");
      expect(browser).toHaveLength(c.registers ? 1 : 0);
      if (c.registers) {
        expect(browser[0]?.parameters.required).toEqual(["command"]);
        expect(browser[0]?.description).toContain("screenshot [--full]");
        expect(browser[0]?.description).toContain("Any valid agent-browser command works.");
      }
    });
  }
});
