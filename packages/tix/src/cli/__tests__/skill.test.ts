/**
 * @structural-pin the skill is instructions for an agent: its text is the product, so the tests read it. What the
 * commands do is tested elsewhere.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { ERROR_CODES, schemaPath } from "../../../test-support/run.js";
import { GLOBAL_FLAGS } from "../args.js";
import { COMMANDS } from "../commands.js";
import { exitCodeOf } from "../main.js";

const directory = join(import.meta.dirname, "../../../.pi/skills/ticket-cycle");
const read = (path: string): string => readFileSync(join(directory, path), "utf8");
const [, front, body] = /^---\n(.*?)\n---\n(.*)$/s.exec(read("SKILL.md")) as RegExpExecArray;
const commands = read("references/commands.md");
const all = `${body}\n${commands}`;

/** Text below a heading that starts with these words, up to the next heading of the same or a higher level. */
function section(title: string): string {
  const lines = body.split("\n");
  const at = lines.findIndex((l) => new RegExp(`^#+ .*${title}`).test(l));
  if (at < 0) throw new Error(`no section ${title}`);
  const level = lines[at].indexOf(" ");
  const end = lines.findIndex((l, i) => i > at && /^#+ /.test(l) && l.indexOf(" ") <= level);
  return lines.slice(at + 1, end < 0 ? undefined : end).join("\n");
}
/** The parts occur in this order. */
function inOrder(text: string, ...parts: string[]): void {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    if (at < 0) throw new Error(`\`${part}\` is missing, or comes too early, in:\n${text}`);
    from = at + part.length;
  }
}
const row = (text: string, start: string): string => text.split("\n").find((l) => l.startsWith(`| ${start}`)) ?? "";

describe("structure (E65)", () => {
  it("has the frontmatter of skill-creator, with its triggers", () => {
    const data = parse(front) as Record<string, string>;
    expect(Object.keys(data)).toEqual(["name", "description"]);
    expect(data.description.length).toBeLessThanOrEqual(400);
    for (const word of ["creat", "claim", "mov", "clos", "tix"]) expect(data.description).toContain(word);
  });

  it("keeps the body short and the detail in linked references", () => {
    expect(body.split("\n").length).toBeLessThan(500);
    expect(body).not.toMatch(/^#+ .*when to use/im);
    for (const name of readdirSync(join(directory, "references"))) {
      expect(body).toContain(`(references/${name})`);
      const text = read(`references/${name}`);
      if (text.split("\n").length > 100) expect(text).toMatch(/^- \[.*\]\(#/m);
    }
    for (const path of ["SKILL.md", "references/commands.md", "references/format.md"]) {
      for (const [, target] of read(path).matchAll(/\]\((?!https?:)([^)#]*)(?:#[^)]*)?\)/g)) if (target) expect(existsSync(join(dirname(join(directory, path)), target)), `${path} → ${target}`).toBe(true);
    }
  });

  it("keeps the format section word for word", () => {
    expect(read("references/format.md")).toBe(readFileSync(join(import.meta.dirname, "__fixtures__/format-section.md"), "utf8"));
  });
});

describe("references/commands.md matches the code (E66, task 6.3)", () => {
  const cells = (line: string): string[] => line.split("|").slice(1, -1).map((c) => c.trim());
  const table = (text: string, start: RegExp): string[][] => text.split("\n").filter((l) => start.test(l)).map(cells);

  /** Differences between the document and the code. */
  function gaps(document: string): string[] {
    const rows = new Map(table(document, /^\| `tix /).map((c) => [/^`tix (\w+)/.exec(c[0])?.[1] ?? "", c]));
    const errors = new Map(table(document.split("## Errors")[1] ?? "", /^\| `[a-z-]+` \| \d/).map((c) => [c[0].replaceAll("`", ""), c]));
    const differ = (what: string, a: Iterable<string>, b: Iterable<string>): string[] => {
      const [x, y] = [new Set(a), new Set(b)];
      return [...x].filter((v) => !y.has(v)).map((v) => `${what} ${v} is undocumented`).concat([...y].filter((v) => !x.has(v)).map((v) => `${what} ${v} does not exist`));
    };
    const named = new Set([...document.matchAll(/`([a-z-]+)@1`/g)].map((m) => m[1]));
    const shipped = readdirSync(dirname(schemaPath("common"))).filter((f) => f.endsWith(".json")).map((f) => f.replace("@1.json", ""));
    return [
      ...differ("command", Object.keys(COMMANDS), rows.keys()),
      ...differ("error", ERROR_CODES, errors.keys()),
      ...differ("schema", shipped, named),
      ...Object.entries(COMMANDS).flatMap(([name, { flags }]) => differ(`${name} flag`, Object.keys(flags), [...(rows.get(name)?.[2] ?? "").matchAll(/`--([a-z-]+)/g)].map((m) => m[1]))),
      ...differ("flag", Object.keys(GLOBAL_FLAGS), [...(document.split("## Flags of every command")[1]?.split("## ")[0] ?? "").matchAll(/^\| `--([a-z]+)/gm)].map((m) => m[1])),
      ...[...errors].filter(([code, c]) => c[1] !== String(exitCodeOf(code as "io"))).map(([code]) => `exit code of ${code}`),
    ];
  }

  it("on both sides", () => {
    expect(gaps(commands)).toEqual([]);
    expect(gaps(commands.replace(/^\| `tix claim .*\n/m, ""))).toContain("command claim is undocumented");
    expect(gaps(commands.replace("| `stale` |", "| `rotten` |"))).toEqual(expect.arrayContaining(["error stale is undocumented", "error rotten does not exist"]));
    expect(gaps(commands.replace("`note@1`", "`memo@1`"))).toEqual(["schema note is undocumented", "schema memo does not exist"]);
  });

  it("names only commands and flags that exist", () => {
    for (const [text, name] of all.matchAll(/`(?:npx [^`]* )?tix ([a-z]+)[^`]*`/g)) {
      const command = COMMANDS[name];
      expect(command, text).toBeDefined();
      for (const [, flag] of text.matchAll(/ --([a-z-]+)/g)) expect({ ...GLOBAL_FLAGS, ...command.flags, no: 1, y: 1 }, text).toHaveProperty(flag);
    }
  });
});

describe("content (E66)", () => {
  it("shows a move with its error codes, and forbids hand edits", () => {
    const line = body.split("\n").find((l) => l.startsWith("`tix move <KEY> <status> --json`")) as string;
    for (const code of ["unknown-key", "unknown-value", "no-identity", "lock-busy", "conflict", "validation-failed"]) expect(line).toContain(`\`${code}\``);
    expect(body).toMatch(/never by hand: `events\.jsonl` and the derived files are written only by `tix`/);
  });

  it("maps the openspec steps", () => {
    const steps = section("Tickets and openspec changes");
    inOrder(row(steps, "propose"), "tix new", "`backlog`", "`ticket: <KEY>`", "tix link <KEY> --change");
    inOrder(row(steps, "apply"), "tix claim <KEY>", "`workflow.start`");
    inOrder(row(steps, "PR opened"), "tix link <KEY> --pr", "tix move <KEY> in-review");
    inOrder(row(steps, "archive"), "tix link <KEY> --change <name> --archived", "tix note <KEY>", "tix move <KEY> done", "`--theme resolution`", "only when `comment_themes`");
    expect(row(steps, "cancel")).toContain("tix move <KEY> not-planned --reason");
    expect(row(steps, "duplicate")).toContain("tix move <KEY> duplicate --of <OTHER> --reason");
    inOrder(row(steps, "reopen"), "tix move <KEY> todo", "`move-backward`", "tix claim <KEY> --backward");
    expect(steps).toMatch(/`move-backward`, `reason-missing` and `duplicate-target-missing` never fail a move/);
    expect(steps).toMatch(/`duplicate`.*`duplicates`.*fixed names.*no longer use `--of`/);
    inOrder(steps, "`tix next` fails with `move-backward`", "ask", "Run `tix next --backward` only after the user confirms");
  });

  it("describes merge, follow-ups and remedies", () => {
    const text = section("Merge and follow-ups");
    inOrder(text, "never rebase", "git merge", "tix resolve", "`git add` exactly the paths", "commit the merge", "`result.followUps`", "Rename the branch", "Only then run `tix link <KEY> --pr <url>` and `tix move <KEY> in-review`", "tix move <KEY> backlog", "tix unlink <KEY> --rel blocks <KEY2>");
    inOrder(text, "always targets `workflow.initial`", "reopens the ticket", "Close it again with `tix move");
    inOrder(row(text, "an event only this branch has"), "move-from-stale", "tix resolve --drop-event <KEY> <id>", "tix move <KEY>");
    expect(text).toContain("tix resolve --reid <KEY> <id>");
    expect(all).not.toContain("--reid-event");
  });

  it("describes the change loop, renames and retirements", () => {
    const text = section("Changing the config or a schema");
    expect(text).toContain("in the same PR as the config change");
    inOrder(text, "`tix validate` lists", "`tix validate --fix`", "tix edit <KEY> --set", "tix move <KEY> <active state>", "tix unlink", "`tix validate` again");
    inOrder(text, "{name: review, formerly: [in-review]}", "`workflow.initial`", "`workflow.category`", "`in-review:` becomes `review:`", "`search_weights`", "`inverse_formerly`");
    expect(text).toMatch(/`retired: true`/);
    expect(text).toMatch(/Delete\*\* an entry only when no event names it/);
    expect(text).toMatch(/Never use a name from a `formerly` list as an active name again/);
    const pair = text.split("\n").find((l) => l.includes("`name-former-duplicate`")) as string;
    inOrder(pair, "ask the user which value to keep", "tix edit <KEY> --unset <former key>", "--set <key>=<old value> --unset <former key>", "`--fix` leaves this one alone");
    expect(all).not.toMatch(/tix (?:config|migrate)/);
  });

  it("gives the git remedy for an event in the future, and the triage branch", () => {
    const future = section("An event in the future");
    expect(future).toMatch(/reverts the commit that added the event/);
    expect(future.match(/`tix [a-z]+/g)).toEqual(["`tix validate"]);
    inOrder(section("Triage"), "chore/tickets-<date>", "one squash PR", "the moved ticket only");
  });
});

it("asks before a key with a role is renamed (E97)", () => {
  const text = section("`key-role-unbound`");
  inOrder(text, "Ask the user", "Name the role, both keys, and what moves with it", "Yes: `tix validate --fix --rename-key <role>=<key>`", "--rename-key priority=severity", "then `tix validate`", "No: revert the edit of `tickets/.schema/ticket.json`", "Never run `--fix` without");
  expect(text).toMatch(/never rename the key by hand/);
});

it("asks before a ticket is created done (E99)", () => {
  inOrder(section("Creating a ticket that is already done"), "`workflow.initial`", "rare", "Ask the user first, naming type, title, state and resolution", "Only after a yes", "--confirm-done", "`create-done`", "never add `--confirm-done` unasked");
});

it("runs the base check before a PR and after a resolve (E101)", () => {
  inOrder(row(section("Tickets and openspec changes"), "PR opened"), "git fetch origin", "tix validate --base origin/<default branch>", "tix link <KEY> --pr");
  const text = section("Base check before a PR");
  inOrder(text, "git fetch", "tix validate --base origin/<default branch>", "before a PR is opened", "after `tix resolve` once the merge is committed", "before the push", "No CI repeats the check", "best effort");
  const version = section("Which `tix` runs");
  inOrder(version, "enforces no version", "devDependency", "lockfile", "npx --no -- tix", "npx -y -p @blackbelt-technology/tix@<version> tix");
  expect(all).not.toMatch(/`tix:/);
});

it("brings the branch up to date before the merge, and validates after a pull (E104)", () => {
  inOrder(section("Base check before a PR").split("Right before a PR merges")[1], "git merge", "tix resolve", "commit", "follow-ups", "tix validate --base origin/<default branch>", "push", "merge the PR");
  inOrder(section("After a pull"), "Run `tix validate` after every pull", "already on the default branch", "`tix validate --fix`", "Do not fix it unasked");
});

it("passes the outdated warning on (E106)", () => {
  inOrder(section("Which `tix` runs"), "outdated", "tell the user once per session, with both versions and the update command, and carry on", "Never update `tix` unasked");
});
