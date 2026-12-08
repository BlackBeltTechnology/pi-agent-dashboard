import { afterEach, describe, expect, it } from "vitest";
import { type Route, repoWithChange, runDispatch, type Stub, startStub } from "./helpers/implement-it-cli.js";

let stub: Stub | undefined;
afterEach(async () => {
  await stub?.close();
  stub = undefined;
});

const cwd = repoWithChange("implement-it");
const patch = "+line\n".repeat(1200); // 7200 chars
const report = (session: string) => runDispatch(["report", "--change", "implement-it", "--session", session], { port: stub?.port ?? 0, cwd });
const diffRoute =
  (status: number, json: unknown): Route =>
  (r) =>
    r.url.startsWith("/api/session-diff") ? { status, json } : undefined;

describe("dispatch.ts report (real CLI against a stub dashboard)", () => {
  it("queries only the given session (test-plan E16)", async () => {
    stub = await startStub(diffRoute(200, { success: true, data: { isGitRepo: true, files: [{ path: "a.ts", changes: [], gitDiff: "+x" }] } }));
    const { code, json } = await report("sess-123");
    expect(stub.requests.map((r) => r.url)).toEqual(["/api/session-diff?sessionId=sess-123"]);
    expect(code).toBe(0);
    expect(json).toMatchObject({ ok: true, sessionId: "sess-123", diff: { ok: true, files: [{ path: "a.ts", diff: "+x" }] } });
  }, 60_000);

  it("delivers a report larger than a pipe buffer whole (test-plan X4)", async () => {
    const files = Array.from({ length: 8 }, (_, i) => ({ path: `f${i}.ts`, changes: [], gitDiff: patch }));
    stub = await startStub(diffRoute(200, { success: true, data: { isGitRepo: true, files } }));
    const { code, stdout } = await report("s");
    expect(code).toBe(0);
    expect(Buffer.byteLength(stdout)).toBeGreaterThan(65_536);
    const r = JSON.parse(stdout.trim());
    expect(r.diff.files).toHaveLength(8);
    expect(r.diff.files.at(-1).path).toBe("f7.ts");
  }, 60_000);

  it("a non-2xx diff is not a diff, even with a success-shaped body (test-plan X8)", async () => {
    stub = await startStub(diffRoute(500, { success: true, data: { files: [{ path: "a.ts", changes: [] }] } }));
    const { code, json } = await report("s");
    expect(code).toBe(1);
    expect(json).toMatchObject({ ok: false, diff: { ok: false, message: "session diff unavailable (HTTP 500)" } });
  }, 60_000);
});
