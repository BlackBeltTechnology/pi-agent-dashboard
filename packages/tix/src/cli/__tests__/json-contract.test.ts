import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { World } from "../../../../tix-api/test-support/world.js";
import { BIN, start } from "../../../test-support/bin.js";
import { checkAnswer, ERROR_CODES, problems, readSchema, run, schemaPath, words } from "../../../test-support/run.js";
import { COMMANDS } from "../commands.js";
import { exitCodeOf } from "../main.js";

type Json = Record<string, any>;

it("tells a domain error from a usage error (E3)", async () => {
  const world = await World.create({ "T-1": {} });
  const [unknown, usage, plain] = [await run(world, words("show T-999 --json")), await run(world, words("move T-1 --json")), await run(world, words("move T-1"))];
  expect([unknown.code, unknown.json.error.code, unknown.json.v]).toEqual([1, "unknown-key", 1]);
  expect([usage.code, usage.json.error.code]).toEqual([2, "usage"]);
  expect([plain.code, plain.stdout]).toEqual([2, ""]);
  expect(plain.stderr).toContain("<status>");
});

it("gives show for a PR body, and every diagnostic of a failed validate (E4)", async () => {
  const world = await World.create({ "T-1": { static: { title: "Fix login" }, description: "Steps:\n1. open /login\n" }, "T-2": {}, "T-3": { events: [{ op: "assign", assignee: "Anna Szabó", ts: "2026-12-06T10:00:00Z" }] } });
  const { result } = (await run(world, words("show T-1 --json"))).json;
  expect([result.title, result.description]).toEqual(["Fix login", "Steps:\n1. open /login"]);

  world.write("tickets/T-1/events.jsonl", `${world.read("tickets/T-1/events.jsonl")}{"id":"AAA`);
  world.replace("tickets/T-2/ticket.md", "type: Task", "type: [Task");
  const { code, json, stderr } = await run(world, words("validate --json"));
  expect([code, json.error.code, stderr]).toEqual([1, "validation-failed", ""]);
  const files = json.error.details.diagnostics.map((d: Json) => `${d.file} ${d.severity}`);
  for (const file of ["T-1/events.jsonl", "T-2/ticket.md", "T-3/events.jsonl"]) expect(files).toContain(`tickets/${file} error`);
  const text = await run(world, words("validate"));
  expect([text.code, text.stdout]).toEqual([1, ""]);
  for (const file of ["T-1/events.jsonl", "T-2/ticket.md", "T-3/events.jsonl"]) expect(text.stderr).toContain(file);
});

it("has a schema for each command and error, and an exit code for each error (E4)", () => {
  const names = readdirSync(dirname(schemaPath("common"))).filter((f) => f.endsWith(".json")).map((f) => f.replace("@1.json", ""));
  expect(names.sort()).toEqual(["common", "help", "version", ...Object.keys(COMMANDS), ...ERROR_CODES.map((c) => `error-${c}`)].sort());
  for (const name of names) if (name !== "common") problems(name, {});
  const codes = Object.fromEntries(ERROR_CODES.map((c) => [c, exitCodeOf(c as "io")]));
  expect(Object.fromEntries(Object.entries(codes).filter(([, code]) => code !== 1))).toEqual({ usage: 2, "lock-busy": 3, "external-tool": 4, io: 5 });
});

it("notices a field no schema declares (task 1.4)", () => {
  expect(problems("version", { version: "1.0.0" })).toEqual([]);
  expect(problems("version", { version: "1.0.0", extra: 1 })).toHaveLength(1);
  expect(problems("claim", { ticket: {}, warnings: [] })).not.toEqual([]);
  expect(problems("error-conflict", { cause: "merge" })).not.toEqual([]);
  expect(problems("error-conflict", { cause: "journal", journal: "x" })).toEqual([]);
});

/** Ways in which a schema of version 1 is not the published one plus optional properties. */
function broken(was: unknown, is: unknown, path = ""): string[] {
  if (Array.isArray(was) || typeof was !== "object" || was === null) return JSON.stringify(was) === JSON.stringify(is) ? [] : [path];
  if (typeof is !== "object" || is === null) return [path];
  const [old, now] = [was as Json, is as Json];
  const lost = Object.entries(old).flatMap(([name, value]) => {
    // Order carries no meaning there, and descriptions may be reworded.
    if (name === "required") return JSON.stringify([...value].sort()) === JSON.stringify([...(now.required ?? [])].sort()) ? [] : [`${path}/required`];
    return name === "description" && typeof value === "string" ? [] : broken(value, now[name], `${path}/${name}`);
  });
  // A keyword that was not there may refuse what was valid. New names below `properties` and `$defs` are the growth.
  const grows = /\/(?:properties|\$defs)$/.test(path);
  return [...lost, ...(grows ? [] : Object.keys(now).filter((name) => !(name in old) && name !== "description").map((name) => `${path}/${name}`))];
}

it("only gains optional properties within version 1 (E5)", () => {
  const baseline = JSON.parse(readFileSync(new URL("./__fixtures__/cli-schemas-v1.json", import.meta.url), "utf8")) as Record<string, Json>;
  for (const [file, schema] of Object.entries(baseline)) expect([file, broken(schema, readSchema(file.replace("@1.json", "")))]).toEqual([file, []]);

  const { "note@1.json": note } = baseline;
  const changed = (edit: (schema: Json) => void) => {
    const copy = structuredClone(note);
    edit(copy);
    return broken(note, copy);
  };
  expect(changed((s) => (s.properties.extra = { type: "string" }))).toEqual([]);
  expect(changed((s) => s.required.push("extra"))).toEqual(["/required"]);
  expect(changed((s) => (s.properties.id.type = "integer"))).toEqual(["/properties/id/type"]);
  expect(changed((s) => delete s.properties.id)).toEqual(["/properties/id"]);
  expect(changed((s) => (s.properties.id.maxLength = 3))).toEqual(["/properties/id/maxLength"]);
});

it("prints a ticket without what a terminal obeys or hides", async () => {
  const world = await World.create({ "T-1": { description: "a\u001B[31mred\u001B[0m\u00ADb \u{E0041}c\n\n  - 👩\u200D💻 \u202Eend\n" } });
  const { stdout } = await run(world, words("show T-1"));
  expect(stdout).toContain("\n\nared b  c\n\n  - 👩\u200D💻  end\n");
});

it("answers in JSON without a build, and hides no broken one (X1)", async () => {
  const world = await World.createTree();
  const bin = world.path("install/bin/tix.mjs");
  mkdirSync(dirname(bin), { recursive: true });
  copyFileSync(BIN, bin);
  world.write("install/package.json", `{"type":"module"}`);
  const missing = await start(words("show T-1 --json"), { cwd: world.root, bin });
  expect([missing.code, checkAnswer(missing.stdout, 4).error.code]).toEqual([4, "external-tool"]);
  const plain = await start(words("show T-1"), { cwd: world.root, bin });
  expect([plain.code, plain.stdout]).toEqual([4, ""]);
  expect(plain.stderr).toContain("npm run build");

  world.write("install/dist/cli/main.js", "export const = ;\n");
  const damaged = await start(words("show T-1 --json"), { cwd: world.root, bin });
  expect(damaged.code).not.toBe(4);
  expect(damaged.stderr).toContain("SyntaxError");
});

it("runs from the build, and ends with the exit code of the answer", async () => {
  const world = await World.create({ "T-1": {} });
  writeFileSync(join(world.base, "note.txt"), "From a file.");
  const env = { ...world.env(), USER: "levente" };
  const noted = await start(["note", "T-1", "--body-file", join(world.base, "note.txt"), "--json"], { cwd: world.root, env });
  expect(checkAnswer(noted.stdout, noted.code as number).result.ticket.key).toBe("T-1");
  const wrong = await start(words("move T-1 nowhere --json"), { cwd: world.root, env });
  expect(checkAnswer(wrong.stdout, wrong.code as number).error.code).toBe("unknown-value");
});
