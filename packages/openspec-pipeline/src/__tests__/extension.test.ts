/**
 * Task tick guard wired to pi: modes, the before/after comparison and its notice, calls whose ticks
 * are not the agent's own, and fail-open handling. Drives the default export through the fake pi
 * runner, firing `tool_execution_end` for blocked and aborted calls as pi does.
 * See change: guard-task-ticks (test-plan #E7, #E12–#E17, #X1–#X3, #X5).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createFakePi, fromPiFactory } from "../../../context-manager/src/__tests__/helpers/fake-pi.ts";
import taskTickGuard from "../extension.ts";
import { tmpDir, writeConfig } from "./helpers/config-fixture.ts";

const REL = "openspec/changes/x/tasks.md";
const ids = (n: number) => Array.from({ length: n }, (_, i) => `1.${i + 1}`);
const open = (n: number) => ids(n).map((id) => `- [ ] ${id} Task ${id}\n`).join("");
const RESULT = [{ type: "text", text: "original output" }];

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** A project with `text` as its task list, and a pi session in it with the guard loaded. */
async function session(text: string, config: unknown = { version: 1 }) {
  const root = tmpDir("osp-ext-");
  dirs.push(root);
  if (config !== null) writeConfig(root, config);
  const file = path.join(root, REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  const pi = createFakePi({ cwd: root, extensions: [fromPiFactory("guard", taskTickGuard as never)] });
  await pi.start();
  let n = 0;
  const begin = async (toolName: string, input: unknown) => {
    const base = { toolName, toolCallId: `c${++n}`, input };
    const gate = await pi.toolCall(base);
    const end = () => pi.emit("tool_execution_end", { ...base, isError: false });
    if (gate?.block) await end();
    return {
      blocked: gate?.block ? (gate.reason ?? "") : null,
      /** `tool_result` then `tool_execution_end`; the changed result, or undefined. */
      finish: async (result: Record<string, unknown> = {}) => {
        const changed = await pi.toolResult({ ...base, content: RESULT, isError: false, ...result });
        await end();
        return changed;
      },
      abort: end,
    };
  };
  const read = () => fs.readFileSync(file, "utf8");
  const tick = (...which: string[]) => fs.writeFileSync(file, which.reduce((t, id) => t.replace(`- [ ] ${id} `, `- [x] ${id} `), read()));
  /** One whole call: begin, let `run` change the disk, finish. */
  const call = async (toolName: string, input: unknown, run: () => void = () => {}, result?: Record<string, unknown>) => {
    const c = await begin(toolName, input);
    if (c.blocked !== null) return { blocked: c.blocked, changed: undefined };
    run();
    return { blocked: null, changed: await c.finish(result) };
  };
  return { root, file, pi, begin, call, read, tick };
}
const editOf = (...which: string[]) => ({ path: REL, edits: which.map((id) => ({ oldText: `- [ ] ${id} `, newText: `- [x] ${id} ` })) });
const firstBlock = (changed: Record<string, unknown> | undefined): unknown => (changed?.content as unknown[] | undefined)?.[0];
const notice = (changed: Record<string, unknown> | undefined): string => (changed?.content as { text: string }[] | undefined)?.at(-1)?.text ?? "";

describe("#E7 modes", () => {
  it.each([undefined, "block"])("tickGuard %s blocks a two-task edit", async (mode) => {
    const s = await session(open(3), { version: 1, ...(mode ? { tasks: { tickGuard: mode } } : {}) });
    const r = await s.call("edit", editOf("1.1", "1.2"));
    expect(r.blocked).toContain("1.1");
    expect(r.blocked).toContain("1.2");
  });
  it("warn runs it and appends a notice naming both", async () => {
    const s = await session(open(3), { version: 1, tasks: { tickGuard: "warn" } });
    const r = await s.call("edit", editOf("1.1", "1.2"), () => s.tick("1.1", "1.2"));
    expect(r.blocked).toBeNull();
    expect(firstBlock(r.changed)).toEqual(RESULT[0]);
    expect(notice(r.changed)).toMatch(/1\.1.*1\.2/);
  });
  it.each([
    ["off", { version: 1, tasks: { tickGuard: "off" } }],
    ["no config file", null],
  ])("%s: runs, result unchanged", async (_n, config) => {
    const s = await session(open(3), config);
    expect(await s.call("edit", editOf("1.1", "1.2"), () => s.tick("1.1", "1.2"))).toEqual({ blocked: null, changed: undefined });
  });
});

describe("bulk ticks that could not be foreseen", () => {
  it("#E13 a script that ticks four tasks: output and structured content kept, notice added, file left alone", async () => {
    const s = await session(open(4));
    const structuredContent = { exitCode: 0, nested: { a: [1] } };
    const r = await s.call("bash", { command: `python3 tick-all.py ${REL}` }, () => s.tick(...ids(4)), { structuredContent });
    expect(firstBlock(r.changed)).toEqual(RESULT[0]);
    for (const id of ids(4)) expect(notice(r.changed)).toContain(id);
    expect(r.changed?.structuredContent).toEqual({ exitCode: 0, nested: { a: [1] } });
    expect(s.read()).toBe(open(4).replaceAll("[ ]", "[x]"));
  });

  it("#E14 an edit that applies only through pi's fuzzy matching is reported", async () => {
    const s = await session("- [ ] 1.1 Say “hi”\n- [ ] 1.2 Say “ho”\n");
    const input = { path: REL, edits: [{ oldText: '- [ ] 1.1 Say "hi"\n- [ ] 1.2 Say "ho"', newText: "- [x] 1.1 Say “hi”\n- [x] 1.2 Say “ho”" }] };
    const r = await s.call("edit", input, () => s.tick("1.1", "1.2"));
    expect(r.blocked).toBeNull();
    expect(notice(r.changed)).toMatch(/1\.1.*1\.2/);
  });

  it("one tick through a script is not reported; one tick plus `git commit` is", async () => {
    const s = await session(open(3));
    expect((await s.call("bash", { command: `python3 t.py ${REL}` }, () => s.tick("1.1"))).changed).toBeUndefined();
    expect(notice((await s.call("bash", { command: `python3 t.py ${REL} && git commit -m x` }, () => s.tick("1.2"))).changed)).toContain("1.2");
  });

  it("#X3 an aborted call does not hide the ticks of a later one", async () => {
    const s = await session(open(3));
    const input = { command: `python3 t.py ${REL}` };
    await (await s.begin("bash", input)).abort();
    const r = await s.call("bash", input, () => s.tick(...ids(3)));
    for (const id of ids(3)) expect(notice(r.changed)).toContain(id);
  });
});

describe("#E12 context-mode tools", () => {
  const LIST2 = "- [ ] 2.4 A\n- [ ] 2.5 B\n";
  const tickCmd = (id: string) => `sed -i '' "s/^- \\[ \\] ${id} /- [x] ${id} /" ${REL}`;
  it.each([
    ["(a) ctx_execute shell loop", "ctx_execute", { language: "shell", code: `for i in 2.4 2.5; do ${tickCmd("$i")}; done` }],
    ["(b) ctx_batch, one tick per command", "ctx_batch", { commands: [tickCmd("2.4"), tickCmd("2.5")], queries: ["x"] }],
    [
      "ctx_batch_execute (older context-mode) with labelled commands",
      "ctx_batch_execute",
      {
        commands: [
          { label: "a", command: tickCmd("2.4") },
          { label: "b", command: tickCmd("2.5") },
        ],
      },
    ],
  ])("%s is blocked", async (_n, tool, input) => {
    const r = await (await session(LIST2)).call(tool, input);
    expect(r.blocked).toContain("2.4");
    expect(r.blocked).toContain("2.5");
  });
  it.each([
    ["(c) python code", { language: "python", code: `p = "${REL}"\nopen(p, "w")` }],
    ["the `file` field", { language: "python", code: "import os", file: REL }],
  ])("%s is not blocked, but its bulk tick is reported", async (_n, input) => {
    const s = await session(LIST2);
    const r = await s.call("ctx_execute", input, () => s.tick("2.4", "2.5"));
    expect(r.blocked).toBeNull();
    expect(notice(r.changed)).toMatch(/2\.4.*2\.5/);
  });
  it("each ctx_batch command starts in the session directory", async () => {
    const s = await session(LIST2);
    const r = await s.call("ctx_batch", { commands: ["cd /", tickCmd("2.4"), tickCmd("2.5")] });
    expect(r.blocked).toContain("2.5");
  });
});

describe("ticks that are not the agent's own", () => {
  it.each([
    ["(a) git merge", "bash", { command: `git merge main && cat ${REL}` }],
    ["(b) git -C dir pull", "bash", { command: `git -C . pull; cat ${REL}` }],
    ["(c) manifest defer --write", "bash", { command: `node dist/cli.js manifest defer --tasks ${REL} --write` }],
    ["(d) Agent", "Agent", { prompt: `Work through ${REL}` }],
    ["(e) read", "read", { path: REL }],
  ])("#E15 %s: result unchanged", async (_n, tool, input) => {
    const s = await session(open(3));
    expect(await s.call(tool, input, () => s.tick(...ids(3)))).toEqual({ blocked: null, changed: undefined });
  });

  it("#E15 (f) two overlapping bash calls: results unchanged", async () => {
    const s = await session(open(3));
    const a = await s.begin("bash", { command: `python3 a.py ${REL}` });
    const b = await s.begin("bash", { command: `python3 b.py ${REL}` });
    s.tick(...ids(3));
    expect(await a.finish()).toBeUndefined();
    expect(await b.finish()).toBeUndefined();
  });

  it("#E16 `manifest defer --write` followed by `git commit` in one call is reported", async () => {
    const s = await session(open(1));
    const r = await s.call("bash", { command: `cli manifest defer --write --tasks ${REL}; git commit -m x` }, () => s.tick("1.1"));
    expect(notice(r.changed)).toContain("1.1");
  });

  it("#E17 two single-tick edits in one message both run without a notice", async () => {
    const s = await session(open(2));
    const a = await s.begin("edit", editOf("1.1"));
    const b = await s.begin("edit", editOf("1.2"));
    expect([a.blocked, b.blocked]).toEqual([null, null]);
    s.tick("1.1", "1.2");
    expect(await a.finish()).toBeUndefined();
    expect(await b.finish()).toBeUndefined();
  });
});

describe("never breaks a session", () => {
  it("#X1 tasks.md is a directory", async () => {
    const s = await session("");
    fs.rmSync(s.file);
    fs.mkdirSync(s.file);
    expect(await s.call("edit", editOf("1.1", "1.2"))).toEqual({ blocked: null, changed: undefined });
  });
  it("#X2 the config is not valid JSON", async () => {
    const s = await session(open(3), "{");
    expect(await s.call("edit", editOf("1.1", "1.2"), () => s.tick("1.1", "1.2"))).toEqual({ blocked: null, changed: undefined });
  });
  it("#X5 malformed events never throw or block", async () => {
    const s = await session(open(3));
    const inputs = [undefined, null, 7, {}, { path: null }, { path: 7, edits: 7 }, { path: REL, edits: [null, 7, {}] }, { path: REL, content: 7 }, { command: 7 }, { commands: [null, 7] }, { language: null, code: 7 }];
    for (const tool of ["edit", "write", "bash", "ctx_execute", "ctx_batch", undefined]) {
      for (const input of inputs) {
        const event = { toolName: tool, toolCallId: "x", input };
        expect(await s.pi.toolCall(event)).toBeUndefined();
        expect(await s.pi.toolResult(event)).toBeUndefined();
        await s.pi.emit("tool_execution_end", event);
      }
    }
    await s.pi.toolCall({});
    await s.pi.toolResult({});
    await s.pi.emit("tool_execution_end", {});
    expect(s.pi.errors).toEqual([]);
  });
});
