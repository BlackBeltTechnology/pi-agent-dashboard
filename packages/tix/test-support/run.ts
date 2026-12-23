/** The command line in this process: real files and `git`, the test clock, and nothing of the user's environment. */
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import { expect } from "vitest";
import { initTicketsWith } from "../../tix-api/src/api/init.js";
import { openTicketsWith } from "../../tix-api/src/api/open.js";
import { type FakeSeams, NOW } from "../../tix-api/test-support/fakes.js";
import type { World } from "../../tix-api/test-support/world.js";
import type { Context } from "../src/cli/context.js";
import type { Exec } from "../src/cli/exec.js";
import { exitCodeOf, main } from "../src/cli/main.js";

type Json = Record<string, any>;

// ── published schemas ────────────────────────────────────────────────────────

const require = createRequire(import.meta.url);
/** Through the package's own `exports`, as a consumer finds it. */
export const schemaPath = (name: string): string => require.resolve(`@blackbelt-technology/tix/cli-schemas/${name}@1.json`);
export const readSchema = (name: string): Json => structuredClone(require(schemaPath(name)));

/** The schemas allow more fields than they name, so that they can grow. A test must notice an unnamed one. */
export function strict(schema: Json): Json {
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== "object" || node === null) return;
    const object = node as Json;
    for (const [name, value] of Object.entries(object)) if (name !== "if" && name !== "then") visit(value);
    if (object.type === "object" && object.properties && object.additionalProperties === undefined) object.additionalProperties = false;
  };
  visit(schema);
  return schema;
}

const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addSchema(strict(readSchema("common")));

/** Problems of a value against a published schema, undeclared fields included. */
export function problems(name: string, value: unknown): string[] {
  const id = `${name}@1.json`;
  const validate = ajv.getSchema(id) ?? ajv.compile(strict(readSchema(name)));
  return validate(value) ? [] : (validate.errors ?? []).map((e) => `${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`);
}

export const ERROR_CODES = [
  ...["not-a-ticket-repo", "usage", "unknown-key", "unknown-value", "move-backward", "create-done", "assigned-to-other", "no-identity"],
  ...["lock-busy", "stale", "conflict", "validation-failed", "external-tool", "io", "not-found", "exists"],
];

/** The contract every `--json` answer keeps (spec "JSON output contract", "Result shapes"). */
export function checkAnswer(stdout: string, code: number): Json {
  expect(stdout.endsWith("\n") && stdout.trimEnd().split("\n").length === 1, `one JSON document on stdout: ${stdout.slice(0, 200)}`).toBe(true);
  const answer = JSON.parse(stdout) as Json;
  expect(answer.v).toBe(1);
  if (answer.ok) {
    expect(code).toBe(0);
    expect(problems(answer.command, answer.result)).toEqual([]);
  } else {
    expect(ERROR_CODES).toContain(answer.error.code);
    expect(code).toBe(exitCodeOf(answer.error.code));
    if (answer.error.details) expect(problems(`error-${answer.error.code}`, answer.error.details)).toEqual([]);
  }
  return answer;
}

// ── runs ─────────────────────────────────────────────────────────────────────

export interface Ran {
  code: number;
  stdout: string;
  stderr: string;
  /** The parsed answer of a `--json` run. */
  json: Json;
  /** `git` command lines the API ran. */
  git: string[];
}

export interface RunOptions extends Partial<Omit<Context, "env">> {
  /** Added to `USER=levente` and no update check; `undefined` removes a variable. */
  env?: Record<string, string | undefined>;
  seams?: FakeSeams;
}

/** No process is started unless the test says so. */
export const noExec: Exec = {
  interactive: (file) => Promise.reject(new Error(`unexpected start of ${file}`)),
  background: (script) => {
    throw new Error(`unexpected start of ${script}`);
  },
};

export async function run(world: World, line: readonly string[], { env, seams = world.seams(), ...context }: RunOptions = {}): Promise<Ran> {
  let [stdout, stderr] = ["", ""];
  const code = await main(line, {
    openTickets: (options, call = {}) => openTicketsWith(options, call, seams),
    initTickets: (options, call = {}) => initTicketsWith(options, call, seams),
    env: { USER: "levente", TIX_NO_UPDATE_CHECK: "1", ...env },
    exec: noExec,
    cwd: world.root,
    home: world.home,
    platform: "linux",
    interactive: false,
    version: "1.4.0",
    now: () => NOW,
    readStdin: () => "",
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    ...context,
  });
  const end = line.indexOf("--");
  const json = (end < 0 ? line : line.slice(0, end)).includes("--json") ? checkAnswer(stdout, code) : {};
  return { code, stdout, stderr, json, git: seams.calls.map((c) => c.args.join(" ")) };
}

/** A line without texts that hold spaces. */
export const words = (line: string): string[] => line.split(" ");
