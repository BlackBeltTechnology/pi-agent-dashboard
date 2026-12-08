import { existsSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type BusOptions, repoWithChange, runDispatch, type Stub, startStub } from "./helpers/implement-it-cli.js";

let stub: Stub | undefined;
let repo: string;
let worktree: string;
beforeEach(() => {
  repo = repoWithChange("c");
  worktree = realpathSync(mkdtempSync(join(tmpdir(), "ii-wt-")));
});
afterEach(async () => {
  await stub?.close();
  stub = undefined;
});

const cli = (args: string[]) => runDispatch(args, { port: stub?.port ?? 0, cwd: repo });

async function promptFile(text: string): Promise<string> {
  const r = await cli(["prompt-file", "--change", "c"]);
  writeFileSync(r.json.path as string, text);
  return r.json.path as string;
}

const spawnArgs = (file: string, extra: string[] = []) => ["spawn", "--change", "c", "--cwd", worktree, "--prompt-file", file, ...extra];

/** A headless server: `spawn_result` success, then `session_added` carrying the request id. */
const answering: BusOptions = {
  onMessage: (m, send) => {
    if (m.type !== "spawn_session") return;
    send({ type: "spawn_result", requestId: m.requestId, success: true });
    send({ type: "session_added", spawnRequestId: m.requestId, session: { id: "sess-1", cwd: m.cwd, status: "idle" } });
  },
};
/**
 * Vitest timeout for the two `--spawn-timeout 800` cases: well below the CLI's default spawn wait,
 * so an ignored flag fails the test without a wall-clock assertion in this blocking lane
 * (scripts/check-budget-assertions.mjs; change: migrate-budget-assertions).
 */
const SPAWN_TIMEOUT_HONORED_MS = 20_000;
const spawnMessages = () => (stub?.busMessages ?? []).filter((m) => m.type === "spawn_session");

describe("dispatch.ts spawn (real CLI against a stub bus)", () => {
  it("delivers the prompt verbatim and deletes the prompt file (test-plan E7)", async () => {
    stub = await startStub(undefined, answering);
    const text = "/ship-it\nHints: A — no trailing newline";
    const file = await promptFile(text);
    const { code, json } = await cli(spawnArgs(file, ["--delete-prompt-file"]));
    expect(code).toBe(0);
    expect(json).toMatchObject({ ok: true, sessionId: "sess-1" });
    expect(spawnMessages().map((m) => m.initialPrompt)).toEqual([text]);
    expect(existsSync(file)).toBe(false);
  }, 60_000);

  it("refuses when a live session already runs in the worktree (test-plan E10)", async () => {
    stub = await startStub(undefined, { ...answering, sessions: () => [{ id: "busy-1", cwd: `${worktree}/`, status: "streaming" }] });
    const { code, json } = await cli(spawnArgs(await promptFile("/ship-it")));
    expect(code).toBe(1);
    expect(json).toMatchObject({ ok: false, code: "session_live", sessionIds: ["busy-1"] });
    expect(json.message).toContain("busy-1");
    expect(spawnMessages()).toEqual([]);
  }, 60_000);

  it("carries the dispatch context: canonical cwd, base ref, attached change (test-plan E11)", async () => {
    stub = await startStub(undefined, answering);
    const { code } = await cli(spawnArgs(await promptFile("/ship-it"), ["--base", "origin/feat"]));
    expect(code).toBe(0);
    expect(spawnMessages()).toHaveLength(1);
    expect(spawnMessages()[0]).toMatchObject({ cwd: realpathSync(worktree), gitWorktreeBase: "origin/feat", attachProposal: "c" });
  }, 60_000);

  it("a refused spawn is spawn_failed with the server's message (test-plan X2)", async () => {
    stub = await startStub(undefined, {
      onMessage: (m, send) => {
        if (m.type === "spawn_session") send({ type: "spawn_result", requestId: m.requestId, success: false, message: "no slot" });
      },
    });
    const { code, json } = await cli(spawnArgs(await promptFile("/ship-it")));
    expect(code).toBe(1);
    expect(json.code).toBe("spawn_failed");
    expect(json.message).toContain("no slot");
  }, 60_000);

  it("a bus that never sends its snapshot is spawn_failed within the spawn timeout, nothing sent (PR #1289 review)", async () => {
    stub = await startStub(undefined, { snapshot: false });
    const { code, json } = await cli(spawnArgs(await promptFile("/ship-it"), ["--spawn-timeout", "800"]));
    expect(code).toBe(1);
    expect(json.code).toBe("spawn_failed");
    expect(json.message).toContain("bus connect timed out");
    expect(spawnMessages()).toEqual([]);
  }, SPAWN_TIMEOUT_HONORED_MS);

  it("an unanswered spawn is spawn_unconfirmed: one send, one outcome line (test-plan X3)", async () => {
    stub = await startStub(undefined, {});
    const file = await promptFile("/ship-it");
    const { code, stdout } = await cli(spawnArgs(file, ["--spawn-timeout", "800"]));
    expect(spawnMessages()).toHaveLength(1);
    const lines = stdout.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "{}").code).toBe("spawn_unconfirmed");
    expect(code).toBe(1);
  }, SPAWN_TIMEOUT_HONORED_MS);
});
