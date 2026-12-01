import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { stateDir, statusFile } from "../_lib.ts";
import report from "../report.ts";
import { cleanup, fakeCtx, tmpDir } from "./helpers.ts";

afterEach(cleanup);

function withStatus(s: object): string {
  const cwd = tmpDir();
  fs.mkdirSync(stateDir(cwd), { recursive: true });
  fs.writeFileSync(statusFile(cwd), JSON.stringify(s));
  return cwd;
}

describe("#E15 report surfaces status.detail", () => {
  it("failure message carries the detail when not launched", async () => {
    await expect(report({}, fakeCtx(withStatus({ detail: "no @coding role" })))).rejects.toThrow(/no @coding role/);
  });

  it("success summary carries the detail when launched", async () => {
    const ctx = fakeCtx(withStatus({ launched: true, detail: "ok" }));
    const out = await report({}, ctx);
    expect(out.status).toContain("ok");
    expect(ctx.summaries.join("\n")).toContain("ok");
  });
});
