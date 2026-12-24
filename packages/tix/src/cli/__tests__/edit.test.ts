/** Editor mode: what is started, and what of the edited text is written. */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { expect, it } from "vitest";
import { World } from "../../../../tix-api/test-support/world.js";
import { type RunOptions, run } from "../../../test-support/run.js";
import { shellWords } from "../editor.js";

/** `tix edit T-1` on a terminal, with an editor that applies `change` to the text and ends with `code`. */
async function edited(world: World, change: (text: string) => string | Promise<string>, { code = 0, error, ...options }: RunOptions & { code?: number; error?: string } = {}) {
  const started: string[][] = [];
  const ran = await run(world, ["edit", "T-1"], {
    interactive: true,
    exec: {
      background: () => {},
      async interactive(file, args) {
        started.push([file, ...args]);
        if (error) return { code: null, error };
        const path = args.at(-1) as string;
        writeFileSync(path, await change(readFileSync(path, "utf8")));
        return { code };
      },
    },
    ...options,
  });
  return { ...ran, started };
}

const SEED = { "T-1": { static: { priority: "Low" }, description: "Old text.\n" } };

it("starts the editor from its words, and writes one edit event (E32 a)", async () => {
  const world = await World.create(SEED);
  const { code, started } = await edited(world, (text) => text.replace("priority: Low", "priority: High"), { env: { EDITOR: `"/tmp/my editor/ed.sh" --wait` } });
  expect(code).toBe(0);
  expect(started).toEqual([["/tmp/my editor/ed.sh", "--wait", expect.stringMatching(/T-1\.md$/)]]);
  expect(world.events("T-1").at(-1)).toMatchObject({ op: "edit", fields: ["priority"] });
  expect(existsSync(dirname(started[0][2]))).toBe(false);
});

it("writes title, description, added and removed keys", async () => {
  const world = await World.create({ "T-1": { static: { labels: "[a, b]", priority: "Low" }, description: "Old text.\n" } });
  await edited(world, (text) => `\uFEFF${text.replace(/^title: .*$/m, "title: New title").replace("labels: [a, b]", "labels: [b, c]").replace("Old text.", "New text.\n\n- [ ] open").replaceAll("\n", "\r\n")}`);
  expect(world.events("T-1").at(-1)).toMatchObject({ op: "edit", fields: ["description", "labels", "title"] });
  expect(world.front("T-1")).toMatchObject({ title: "New title", labels: ["b", "c"] });
  expect(world.read("tickets/T-1/ticket.md")).toContain("New text.\n\n- [ ] open");
  await edited(world, (text) => text.replace(/^priority: .*\n/m, "priority:\n"));
  expect(world.front("T-1").priority).toBe(null);
});

it("writes nothing for an unchanged text", async () => {
  const world = await World.create(SEED);
  const before = world.snapshot();
  const { code, stderr } = await edited(world, (text) => text);
  expect([code, world.snapshot()]).toEqual([0, before]);
  expect(stderr).toContain("nothing was changed");
});

it("refuses a derived key and an unreadable text, and keeps what was typed (E32 b)", async () => {
  const world = await World.create(SEED);
  const before = world.snapshot();
  for (const [from, to] of [["priority: Low", "priority: Low\nstatus: done"], ["priority: Low", "priority: [Low"]]) {
    const { code, stderr } = await edited(world, (text) => text.replace(from, to));
    expect([to, code]).toEqual([to, 2]);
    const kept = /your text is kept in (.*)$/m.exec(stderr)?.[1] as string;
    expect(readFileSync(kept, "utf8")).toContain(to);
    rmSync(dirname(kept), { recursive: true });
  }
  expect(world.snapshot()).toEqual(before);
});

it("fails when the editor fails, without an event (E32 c)", async () => {
  const world = await World.create(SEED);
  const before = world.snapshot();
  expect((await edited(world, (text) => text, { code: 1 })).code).toBe(4);
  const missing = await edited(world, (text) => text, { error: "spawn vi ENOENT" });
  expect(missing.code).toBe(4);
  expect(missing.stderr).toContain("`--title`");
  expect(world.snapshot()).toEqual(before);
});

it("starts no shell (E32 d)", async () => {
  const world = await World.create(SEED);
  const { started } = await edited(world, (text) => text, { env: { EDITOR: "vi; touch /tmp/pwned" } });
  expect(started[0].slice(0, 3)).toEqual(["vi;", "touch", "/tmp/pwned"]);
  expect((await edited(world, (text) => text)).started[0][0]).toBe("vi");
});

it("follows the rules of Windows (E32 e, f, g)", async () => {
  const world = await World.create(SEED);
  const on = (EDITOR?: string) => edited(world, (text) => text, { platform: "win32", env: { EDITOR } });
  const [unset, shim, exe] = [await on(), await on("code.cmd"), await on("C:\\Tools\\ed.exe")];
  expect([unset.code, shim.code, exe.code]).toEqual([2, 4, 0]);
  for (const { stderr, started } of [unset, shim]) expect([started, stderr]).toEqual([[], expect.stringContaining("`--priority`")]);
  expect(exe.started[0][0]).toBe("C:\\Tools\\ed.exe");
});

it("splits words as a shell does", () => {
  expect(shellWords(String.raw`a "b c" 'd "e' f\ g "h\"i\j" ""`, false)).toEqual(["a", "b c", 'd "e', "f g", 'h"i\\j', ""]);
  expect(shellWords("", false)).toEqual([]);
  expect(() => shellWords(`vi "x`, false)).toThrow(/open/);
});

it("leaves no file behind after a success", async () => {
  const world = await World.create(SEED);
  const { started } = await edited(world, (text) => text.replace("Old", "New"));
  expect(readdirSync(dirname(dirname(started[0].at(-1) as string)))).not.toContain(basename(dirname(started[0].at(-1) as string)));
});
