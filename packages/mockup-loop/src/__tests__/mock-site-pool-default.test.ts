/**
 * The mock site follows the EFFECTIVE tier-3 range: the configured `portPool`, or the built-in default `18600-18699`
 * when none is configured; nothing when it is `"off"` or invalid (tier 3 is then off server-side). `mockup-loop` cannot
 * import `shared`, so `DEFAULT_POOL` is a duplicate constant pinned to `PREVIEW_POOL_DEFAULT` by a parity test.
 * See change: enable-remote-preview-origins-by-default (D6; test-plan #RE8, mock-site half).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PREVIEW_POOL_DEFAULT } from "@blackbelt-technology/pi-dashboard-shared/preview-origins.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import frontendMockupLoop from "../extension.js";
import { children, DEFAULT_POOL } from "../mock-site-serve.js";
import { portRefused } from "./mock-site-fake-launcher";

type Tool = { name: string; execute: (id: string, p: any) => Promise<{ content: { text: string }[]; details: any }> };
function serveTool(): Tool {
  const tools = new Map<string, Tool>();
  frontendMockupLoop({ registerTool: (t: Tool) => tools.set(t.name, t), registerCommand() {}, on() {} } as never);
  return tools.get("serve_mock_site")!;
}

let home: string;
let origHome: string | undefined;
const roots: string[] = [];
const writeDashboardConfig = (cfg: object) => {
  const f = path.join(home, ".pi", "dashboard", "config.json");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(cfg));
};
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "pool-default-"));
  origHome = process.env.HOME;
  process.env.HOME = home;
});
afterEach(() => {
  process.env.HOME = origHome;
  for (const c of children.values()) c.kill("SIGKILL");
  children.clear();
  for (const r of [home, ...roots.splice(0)]) fs.rmSync(r, { recursive: true, force: true });
});

/** A bare directory: a port that passes the reserved-port gate fails later with "no app build config found". */
const probePort = async (tool: Tool, port: number): Promise<string> => {
  const bare = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pool-default-bare-")));
  roots.push(bare);
  return (await tool.execute("t", { dir: bare, port })).content[0].text;
};

describe("T.RE8 — forbiddenPorts() follows the effective pool", () => {
  it("parity: DEFAULT_POOL is exactly the shared PREVIEW_POOL_DEFAULT", () => {
    expect(DEFAULT_POOL).toBe(PREVIEW_POOL_DEFAULT);
    expect(DEFAULT_POOL).toBe("18600-18699");
  });

  it("no portPool (no config file, `{}`, no previewOrigins block) → the default range is reserved at both edges and the middle; the ports just outside are not", async () => {
    const tool = serveTool();
    for (const cfg of [undefined, {}, { liveServer: {} }, { liveServer: { previewOrigins: { enabled: true } } }]) {
      if (cfg) writeDashboardConfig(cfg);
      for (const port of [18600, 18650, 18699]) {
        const r = await probePort(tool, port);
        expect(r, `${JSON.stringify(cfg)} port ${port}`).toContain(`port ${port} is reserved`);
        expect(children.size).toBe(0);
      }
      for (const port of [18599, 18700]) {
        const r = await probePort(tool, port);
        expect(r, `${JSON.stringify(cfg)} port ${port}`).not.toContain("is reserved");
      }
    }
  });

  it('"off" (and an invalid / oversized value) frees the range: nothing is reserved', async () => {
    const tool = serveTool();
    for (const portPool of ["off", "abc", "18600-18800", "18699-18600"]) {
      writeDashboardConfig({ liveServer: { previewOrigins: { portPool } } });
      for (const port of [18600, 18650, 18699]) expect(await probePort(tool, port), `${portPool} ${port}`).not.toContain("is reserved");
    }
  });

  it("an explicit range replaces the default: its ports are reserved, the default ports are not", async () => {
    const tool = serveTool();
    writeDashboardConfig({ liveServer: { previewOrigins: { portPool: "8100-8199" } } });
    expect(await probePort(tool, 8150)).toContain("port 8150 is reserved");
    expect(await probePort(tool, 18650)).not.toContain("is reserved");
  });

  it("a refused default-pool port starts nothing and binds nothing", async () => {
    const tool = serveTool();
    const r = await probePort(tool, 18650);
    expect(r).toContain("port 18650 is reserved");
    expect(r).toContain("pick another port");
    expect(children.size).toBe(0);
    expect(await portRefused(18650)).toBe(true);
  });
});
