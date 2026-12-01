import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import build from "../build.ts";
import launch from "../launch.ts";
import pull from "../pull.ts";
import report from "../report.ts";
import { cleanup, dashboardCheckout, fakeCtx, installFacade } from "./helpers.ts";

afterEach(cleanup);

describe("#E17 the flow never writes under .pi/automation", () => {
  it("pull → build → launch → report writes only flow-owned state", async () => {
    const cwd = dashboardCheckout();
    installFacade((cmd) => (cmd === "pi-dashboard status" ? { ok: false, out: "dashboard not running" } : undefined));
    const ctx = fakeCtx(cwd);
    expect((await pull({}, ctx)).branch).toBe("ok");
    expect((await build({}, ctx)).branch).toBe("ok");
    await launch({}, ctx);
    await report({}, ctx);
    expect(fs.existsSync(path.join(cwd, ".pi/automation"))).toBe(false);
    expect(fs.existsSync(path.join(cwd, ".pi/flows/state/update-dashboard/status.json"))).toBe(true);
  });
});
