/**
 * Task tick guard, pure part: what counts as a tick, which files are watched, and what is refused
 * before a call runs. Runs against real temp projects, no pi.
 * See change: guard-task-ticks (test-plan #E1–#E6, #E8–#E11).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readCommands } from "../shell-reader.ts";
import { countTicks, inspectCall } from "../tick-guard.ts";
import { tmpDir, writeConfig } from "./helpers/config-fixture.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const REL = "openspec/changes/x/tasks.md";
const CONFIG = { version: 1 };
const list = (...lines: string[]) => `${lines.join("\n")}\n`;
const OPEN3 = list("- [ ] 1.1 Alpha", "- [ ] 1.2 Beta", "- [ ] 1.3 Gamma");

/** A temp project; `files` maps relative paths to contents. */
function project(files: Record<string, string>, config: unknown = CONFIG): string {
  const root = tmpDir("osp-guard-");
  dirs.push(root);
  if (config !== null) writeConfig(root, config);
  put(root, files);
  return root;
}
function put(root: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
}
/** The refusal reason, or null when the call may run. */
const refused = (root: string, tool: string, input: Record<string, unknown>) => inspectCall(tool, input, root)?.refuse ?? null;
const edit = (root: string, pairs: [string, string][], file = REL) =>
  refused(root, "edit", { path: file, edits: pairs.map(([oldText, newText]) => ({ oldText, newText })) });

describe("file edits", () => {
  it("#E1 two ticks in one edit are refused, naming exactly those tasks", () => {
    const root = project({ [REL]: OPEN3 });
    const reason = edit(root, [
      ["- [ ] 1.1", "- [x] 1.1"],
      ["- [ ] 1.2", "- [x] 1.2"],
    ]);
    expect(reason).toContain("1.1");
    expect(reason).toContain("1.2");
    expect(reason).not.toContain("1.3");
    expect(fs.readFileSync(path.join(root, REL), "utf8")).toBe(OPEN3);
  });

  it("#E1 a `write` with two ticks, and a CRLF file, are refused too", () => {
    const root = project({ [REL]: OPEN3 });
    expect(refused(root, "write", { path: REL, content: OPEN3.replace("[ ] 1.1", "[x] 1.1").replace("[ ] 1.2", "[X] 1.2") })).toContain("1.2");
    const crlf = project({ [REL]: OPEN3.replaceAll("\n", "\r\n") });
    expect(edit(crlf, [["- [ ] 1.1 Alpha\n- [ ] 1.2", "- [x] 1.1 Alpha\n- [x] 1.2"]])).toContain("1.1");
  });

  it("#E2 one tick plus a reworded open task runs", () => {
    const root = project({ [REL]: OPEN3 });
    expect(
      edit(root, [
        ["- [ ] 1.1", "- [x] 1.1"],
        ["1.2 Beta", "1.2 Something else"],
      ]),
    ).toBeNull();
  });

  it("#E3 ticks with an appended note still count", () => {
    const root = project({ [REL]: OPEN3 });
    const reason = edit(root, [
      ["- [ ] 1.1 Alpha", "- [x] 1.1 Alpha (verified)"],
      ["- [ ] 1.2 Beta", "- [x] 1.2 Beta (verified)"],
    ]);
    expect(reason).toContain("1.1");
    expect(reason).toContain("1.2");
  });

  it("#E4 removing open tasks and renumbering done ones is not a tick", () => {
    const root = project({ [REL]: list("- [ ] 1.1 A", "- [ ] 1.2 B", "- [x] 1.3 C", "- [x] 1.4 D") });
    expect(edit(root, [["- [ ] 1.1 A\n- [ ] 1.2 B\n- [x] 1.3 C\n- [x] 1.4 D", "- [x] 1.1 C\n- [x] 1.2 D"]])).toBeNull();
  });

  it("#E5 deleting repeated open tasks is not a tick", () => {
    const root = project({ [REL]: list("- [ ] Same", "- [ ] Same", "- [x] Same", "- [x] Same") });
    expect(edit(root, [["- [ ] Same\n- [ ] Same\n", ""]])).toBeNull();
  });

  it("#E6 a new file with done tasks, and unticking, run", () => {
    const done = list("- [x] 1.1 A", "- [x] 1.2 B", "- [x] 1.3 C");
    expect(refused(project({}), "write", { path: REL, content: done })).toBeNull();
    expect(edit(project({ [REL]: done }), [[done, done.replaceAll("[x]", "[ ]")]])).toBeNull();
  });

  it("an edit that does not apply (missing or ambiguous text) is left to the tool", () => {
    const root = project({ [REL]: OPEN3 });
    expect(edit(root, [["- [ ] 9.9", "- [x] 9.9"]])).toBeNull();
    expect(edit(root, [["- [ ]", "- [x]"]])).toBeNull();
  });
});

describe("#E8 which files are watched", () => {
  const two: [string, string][] = [
    ["- [ ] 1.1", "- [x] 1.1"],
    ["- [ ] 1.2", "- [x] 1.2"],
  ];
  it("(a) a worktree's list and (b) an @-prefixed path are refused", () => {
    const root = project({ [REL]: OPEN3 });
    const wt = `.worktrees/os-x/${REL}`;
    writeConfig(path.join(root, ".worktrees/os-x"), CONFIG);
    put(root, { [wt]: OPEN3 });
    expect(edit(root, two, wt)).toContain("1.1");
    expect(edit(root, two, `@${REL}`)).toContain("1.1");
    expect(edit(root, two, path.join(root, REL))).toContain("1.1");
  });
  it("(c) an archived change and (d) a project without a config are not", () => {
    const archived = "openspec/changes/archive/2026-01-01-x/tasks.md";
    const fixture = `fixtures/p/${REL}`;
    const root = project({ [archived]: OPEN3, [fixture]: OPEN3 });
    expect(edit(root, two, archived)).toBeNull();
    expect(edit(root, two, fixture)).toBeNull();
    expect(edit(project({ [REL]: OPEN3 }, null), two)).toBeNull();
  });
  it("follows openspec.changesDir and ignores other files", () => {
    const root = project({ "specs/ch/x/tasks.md": OPEN3, [REL]: OPEN3, "openspec/changes/x/notes.md": OPEN3 }, { version: 1, openspec: { changesDir: "specs/ch" } });
    expect(edit(root, two, "specs/ch/x/tasks.md")).toContain("1.1");
    expect(edit(root, two)).toBeNull();
    expect(edit(root, two, "openspec/changes/x/notes.md")).toBeNull();
  });
});

describe("countTicks", () => {
  const ids = (a: string, b: string) => countTicks(a, b);
  it("reordering is not a tick; fenced examples do not count", () => {
    expect(ids(list("- [ ] 1.1 A", "- [x] 1.2 B"), list("- [x] 1.1 B", "- [ ] 1.2 A"))).toEqual([]);
    expect(ids(list("```", "- [ ] 1.1 A", "```"), list("```", "- [x] 1.1 A", "```"))).toEqual([]);
  });
  it("names the ticked one of two tasks with the same text", () => {
    expect(ids(list("- [ ] 1.1 Test", "- [ ] 1.2 Test"), list("- [ ] 1.1 Test", "- [x] 1.2 Test"))).toEqual(["1.2"]);
  });
  it("names a task without an id by its text", () => {
    expect(ids(list("- [ ] Write docs"), list("- [x] Write docs"))).toEqual(['"Write docs"']);
  });
});

describe("shell reader", () => {
  const D = path.resolve("/repo");
  /** Commands as `[dir, ...argv]`; an argument that cannot be read is `null`, several values are joined by `|`. */
  const read = (src: string) => readCommands(src, D).map((c) => [c.dir, ...c.argv.map((a) => (a === null ? null : a.join("|")))]);
  const at = (...p: string[]) => path.join(D, ...p);

  it("quotes: words are joined, separators inside quotes are text", () => {
    expect(read(`echo 'a; b' "c && d" e\\ f g'h'"i"`)).toEqual([[D, "echo", "a; b", "c && d", "e f", "ghi"]]);
    expect(read(`sed "s/\\\\[ \\\\]\$/x/"`)).toEqual([[D, "sed", "s/\\[ \\]$/x/"]]);
  });
  it("comments are dropped, `#` inside a word is not one", () => {
    expect(read("a # b; c\nd e#f")).toEqual([[D, "a"], [D, "d", "e#f"]]);
  });
  it("heredoc bodies are dropped, also inside a command substitution", () => {
    expect(read("cat > f <<'EOF'\nsed -i x y; it's\nEOF\nnext")).toEqual([[D, "cat"], [D, "next"]]);
    expect(read("git commit -m \"$(cat <<'EOF'\nit's (done\nEOF\n)\" && next")).toEqual([[D, "cat"], [D, "git", "commit", "-m", null], [D, "next"]]);
  });
  it("redirections are not arguments", () => {
    expect(read("a b 2>/dev/null >> log 2>&1 c")).toEqual([[D, "a", "b", "c"]]);
  });
  it("`cd` applies from that point on, and only inside its subshell", () => {
    expect(read("a t; cd sub && b t; (cd in; c); d")).toEqual([[D, "a", "t"], [at("sub"), "b", "t"], [at("sub", "in"), "c"], [at("sub"), "d"]]);
  });
  it.each(["cd $(git rev-parse --show-toplevel)", "cd $UNKNOWN", "cd -", "false || cd x", "pushd x"])("after `%s` the directory is unknown", (cd) => {
    expect(read(`${cd}; last t`).at(-1)).toEqual([null, "last", "t"]);
  });
  it("an absolute `cd` makes the directory known again", () => {
    expect(read(`cd "$UNKNOWN"; cd ${at("z")}; a`)).toEqual([[at("z"), "a"]]);
  });
  it("`git -C` does not change the directory", () => {
    expect(read("git -C sub commit; a")).toEqual([[D, "git", "-C", "sub", "commit"], [D, "a"]]);
  });
  it("literal variables and `for` lists are resolved, everything else is null", () => {
    expect(read('T=a/b; x "$T/c" ${T} $U `y` $(z)')).toEqual([[D, "z"], [D, "x", "a/b/c", "a/b", null, null, null]]);
    expect(read('for i in 1 2; do x "n$i"; done; y $i')).toEqual([[D, "x", "n1|n2"], [D, "y", "2"]]);
    expect(read('L="1 2"; for i in $L; do x $i; done')).toEqual([[D, "x", "1|2"]]);
    expect(read("for i in $(seq 3) 2.{1,2}; do x $i; done")).toEqual([[D, "seq", "3"], [D, "x", null]]);
    expect(read("A=1 env B=2 x")).toEqual([[D, "x"]]);
  });
  it("a function body runs where the function is called, not where it is defined", () => {
    expect(read("f() { a; { b; }; }; c")).toEqual([[D, "c"]]);
    expect(read("f () {\n  cd sub\n  a\n}\nf x; c")).toEqual([[D, "f", "x"], [at("sub"), "a"], [at("sub"), "c"]]);
    expect(read("function f { a $(b); }; g() (cd in; d); f; g; e")).toEqual([[D, "f"], [D, "b"], [D, "a", null], [D, "g"], [at("in"), "d"], [D, "e"]]);
    expect(read("(cd in; { a; }); b"), "a brace group inside a subshell").toEqual([[at("in"), "a"], [D, "b"]]);
    expect(read("f() { f; }; f").length).toBeLessThan(100);
  });
  it("a variable set to several values in a loop is unknown after it", () => {
    expect(read('for i in 1 2; do ID=$i; x $ID; done; y $ID')).toEqual([[D, "x", "1|2"], [D, "y", null]]);
    expect(read('for i in 1 2; do T=a; done; y $T')).toEqual([[D, "y", "a"]]);
  });
  it.each(["f()", "f() {", "f() { a", "function", "f() (", "'", '"', "$(", "${", "`", "<<", "<<X\n", "((", "for", "a &&", "$'", "\\", ")", "case x in a) b;; esac"])("malformed or partial input %j ends without throwing", (src) => {
    expect(() => readCommands(src, D)).not.toThrow();
  });
});

describe("files a shell call names", () => {
  const files = (root: string, command: string) => (inspectCall("bash", { command }, root)?.files ?? []).map((f) => path.relative(root, f));
  it("finds the list by relative path, variable, `cd`, and inside script text", () => {
    const root = project({ [REL]: OPEN3 });
    for (const c of [
      `python3 tick.py ${REL}`,
      "C=openspec/changes/x; python3 tick.py $C/tasks.md",
      "cd openspec/changes/x && python3 tick.py tasks.md",
      `python3 - <<'E'\nopen("${REL}")\nE`,
      `echo "- [x] 9 Z" >> ${REL}`,
    ])
      expect(files(root, c), c).toEqual([REL]);
  });
  it("names nothing when no watched list is mentioned", () => {
    const root = project({ [REL]: OPEN3 });
    expect(inspectCall("bash", { command: "npm test" }, root)).toBeNull();
    expect(inspectCall("bash", { command: "cat docs/tasks.md" }, root)).toBeNull();
  });
});

const sh = (root: string, command: string) => refused(root, "bash", { command });
const FIVE = list(...["2.2", "2.3", "2.4", "2.5", "2.6"].map((id) => `- [ ] ${id} Task ${id}`));
const box = (id: string) => String.raw`s/^- \[ \] ${id} /- [x] ${id} /`;

describe("#E9 visible bulk ticks in shell commands are refused", () => {
  const twelve = ["1.1", "1.2", "1.3", "1.4", "2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "3.1", "3.2"];
  it.each([
    ["(a) loop over 12 ids", String.raw`T=${REL}; for i in ${twelve.join(" ")}; do sed -i '' "s/^- \[ \] $i /- [x] $i /" $T; done`, ["2.2", "2.3", "2.4", "2.5", "2.6"]],
    ["(b) four chained sed -i", ["2.2", "2.3", "2.4", "2.5"].map((id) => `sed -i '' '${box(id)}' ${REL}`).join(" && "), ["2.2", "2.3", "2.4", "2.5"]],
    ["(c) every box", String.raw`sed -i '' 's/- \[ \]/- [x]/' ${REL}`, []],
    ["several -e expressions", `sed -i -e '${box("2.2")}' -e '${box("2.3")}' ${REL}`, ["2.2", "2.3"]],
    ["one script with `;`", `sed -i.bak '${box("2.2")};${box("2.3")}' ${REL}`, ["2.2", "2.3"]],
    ["ids as addresses", String.raw`sed -i -E '/ 2\.2 /s/\[ \]/[x]/; / 2\.3 /s/\[ \]/[x]/' ${REL}`, ["2.2", "2.3"]],
    ["id alternation", String.raw`sed -i -E 's/^- \[ \] (2\.2|2\.3) /- [x] \1 /' ${REL}`, ["2.2", "2.3"]],
    ["perl", String.raw`perl -pi -e 's{- \[ \] 2\.2}{- [x] 2.2}; s/- \[ \] 2\.3/- [x] 2.3/' ${REL}`, ["2.2", "2.3"]],
    ["perl, every box, after cd", String.raw`cd openspec/changes/x && perl -i -pe 's/^(\s*)- \[ \]/$1- [x]/' tasks.md`, []],
  ] as [string, string, string[]][])("%s", (_n, command, ids) => {
    const root = project({ [REL]: FIVE });
    const reason = sh(root, command);
    expect(reason).not.toBeNull();
    for (const id of ids) expect(reason).toContain(id);
    expect(reason, "names only tasks that are open").not.toMatch(/\b[13]\.\d/);
    expect(fs.readFileSync(path.join(root, REL), "utf8")).toBe(FIVE);
  });

  it("warn mode refuses nothing", () => {
    const root = project({ [REL]: FIVE }, { version: 1, tasks: { tickGuard: "warn" } });
    expect(sh(root, String.raw`sed -i '' 's/- \[ \]/- [x]/' ${REL}`)).toBeNull();
  });
});

describe("#E10 shell commands that are no visible bulk tick run", () => {
  it.each([
    ["(a) loop over one id", String.raw`for i in 2.3; do sed -i '' "s/^- \[ \] $i /- [x] $i /" ${REL}; done`],
    ["(b) BSD form || GNU form", `sed -i '' '${box("2.3")}' ${REL} || sed -i '${box("2.3")}' ${REL}`],
    ["(c) a date change", `sed -i '' 's/2026-01-01/2026-01-02/' ${REL}`],
    ["(d) a heredoc holding a bulk loop", String.raw`cat > notes.md <<'EOF'
for i in 2.3 2.4; do sed -i "s/- \[ \] $i/- [x] $i/" ${REL}; done
EOF`],
    ["(e) two [x] writes to README.md", String.raw`sed -i 's/- \[ \] 2.3/- [x] 2.3/' README.md; sed -i 's/- \[ \] 2.4/- [x] 2.4/' README.md; cat ${REL}`],
    ["(f) the same relative path in another directory", String.raw`cd ../elsewhere && sed -i 's/- \[ \]/- [x]/' ${REL}`],
    ["not in place", String.raw`sed 's/- \[ \]/- [x]/' ${REL}`],
    ["unticking everything", String.raw`sed -i 's/- \[x\]/- [ ]/' ${REL}`],
    ["a pattern (left to the check after the call)", String.raw`sed -i 's/- \[ \] 2\.[0-9]/- [x] 2/' ${REL}`],
    ["an unresolved variable", String.raw`sed -i "s/- \[ \] $ID/- [x] $ID/" ${REL}`],
    ["a line address", String.raw`sed -i '3s/- \[ \]/- [x]/' ${REL}`],
    ["an unknown directory", String.raw`cd $(mktemp -d) && sed -i 's/- \[ \]/- [x]/' ${REL}`],
  ])("%s", (_n, command) => {
    expect(sh(project({ [REL]: FIVE, "README.md": FIVE }), command)).toBeNull();
  });
  it("a second id that is already done or does not exist is no tick", () => {
    const root = project({ [REL]: list("- [x] 2.2 A", "- [ ] 2.3 B") });
    expect(sh(root, `sed -i -e '${box("2.2")}' -e '${box("2.3")}' -e '${box("9.9")}' ${REL}`)).toBeNull();
    expect(sh(root, `sed -i '${box("2.2")}' ${REL} && git commit -m x`)).toBeNull();
  });
  it("a pattern that needs an indentation, or excludes one, does not stand for every task", () => {
    const root = project({ [REL]: list("- [ ] 1.1 A", "  - [ ] 1.2 B") });
    expect(sh(root, String.raw`sed -i 's/^  - \[ \]/  - [x]/' ${REL}`)).toBeNull();
    expect(sh(root, String.raw`sed -i 's/^- \[ \]/- [x]/' ${REL}`)).toBeNull();
    for (const prefix of ["", "- ", "^ *- ", String.raw`^\s*- `, String.raw`^\([[:space:]]*\)- `]) {
      expect(sh(root, String.raw`sed -i 's/${prefix}\[ \]/- [x]/' ${REL}`), prefix).toContain("1.2");
    }
  });
  it("every box, when only one is open", () => {
    const root = project({ [REL]: list("- [ ] 2.2 A", "- [x] 2.3 B") });
    expect(sh(root, String.raw`sed -i 's/- \[ \]/- [x]/' ${REL}`)).toBeNull();
  });
});

describe("#E11 a tick and a commit are separate calls", () => {
  const ONE = list("- [ ] 3.8 Run git commit");
  const TICK = `sed -i '' '${box("3.8")}' ${REL}`;
  it.each([
    ["(a) tick and git commit", `${TICK} && git add -A && git commit -m done`],
    ["(b) tick and git -C dir commit", `${TICK}; git -C .worktrees/os-x commit -m done`],
    ["git -c k=v commit, before the tick", `git -c user.name=x commit -m done; ${TICK}`],
    ["a tick of the only open box", String.raw`sed -i 's/- \[ \]/- [x]/' ${REL} && git commit -m "$(cat <<'EOF'
it's done
EOF
)"`],
    ["a commit in a function that is called", `f() { git commit -m x; }; ${TICK}; f`],
    ["a tick selected by line", String.raw`sed -i '1s/\[ \]/[x]/' ${REL} && git commit -am x`],
  ])("%s is refused", (_n, command) => {
    expect(sh(project({ [REL]: ONE }), command)).toContain("git commit");
  });
  it.each([
    ["(c) the task text mentions a commit", String.raw`sed -i 's/- \[ \] 3.8 Run git commit/- [x] 3.8 Run git commit/' ${REL}`],
    ["(d) the commit message mentions a tick", `git commit -m "explain sed -i and [x]" ${REL}`],
    ["(e) a commit after a separate tick", `git add ${REL} && git commit -m done`],
    ["a commit in a function that is not called", `f() { git commit -m x; }; ${TICK}`],
    ["a planning edit and a commit", `sed -i 's/Run/Do/' ${REL} && git commit -am plan`],
  ])("%s runs", (_n, command) => {
    expect(sh(project({ [REL]: ONE }), command)).toBeNull();
  });
});
