/**
 * Trust store + `exec` (SEAM-C / SEAM-R): S33–S44. The CLI runs as a real `node dist/cli.js`
 * subprocess with `HOME` pointed at a temp dir, so `~/.pi/openspec-pipeline-trust.json` is
 * isolated; the human-grant path (S35) runs in a real pseudo-terminal (`node-pty`).
 * See change: add-portable-openspec-pipeline (test-plan #S33–#S44).
 */
import fs from "node:fs";
import path from "node:path";
import * as pty from "node-pty";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  BASE,
  HASH_RE,
  type Json,
  type Project,
  cfg,
  git,
  installEngDisciplines,
  makeProject,
  merge,
  resolved,
  tmpDir,
  writeConfig,
} from "./helpers/config-fixture.ts";
import { DIST_CLI, ensureDist, runCli } from "./helpers/dist.ts";

const projects: Project[] = [];
function repo(config: Json): Project {
  const p = makeProject(config, { gitRepo: true });
  projects.push(p);
  return p;
}
afterEach(() => {
  for (const p of projects.splice(0)) p.dispose();
});
beforeAll(() => ensureDist());

const cli = (p: Pick<Project, "home">, args: string[], cwd: string) =>
  runCli(args, { cwd, env: { ...process.env, HOME: p.home } });
const trustFile = (home: string) => path.join(home, ".pi", "openspec-pipeline-trust.json");
const mainRootOf = (dir: string) => path.dirname(git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir"));

/** Trust `commandsHash` of the config resolved in `cwd`, keyed by the main worktree root of `cwd`. */
function grant(p: Project, cwd = p.root): void {
  const { commandsHash } = resolved(p, ["--json"], cwd);
  const file = trustFile(p.home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const cur = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, true>) : {};
  cur[`${mainRootOf(cwd)}\u0000${commandsHash}`] = true;
  fs.writeFileSync(file, JSON.stringify(cur));
}

const withVerify = (test: string, extra: Json = {}): Json => merge(BASE, merge({ verify: { test } }, extra));

describe("S33 hash portability", () => {
  it("identical across checkouts and install dirs; user-supplied rubricPath differs but is stable", () => {
    const p = repo(withVerify("npm test"));
    installEngDisciplines(p.home);
    const wt = path.join(tmpDir("osp-wt-"), "elsewhere");
    git(p.root, "worktree", "add", "-q", "-b", "os/x", wt);
    const inMain = resolved(p);
    const inWt = resolved(p, ["--json"], wt);
    expect(inWt.commandsHash).toBe(inMain.commandsHash);

    const home2 = tmpDir("osp-home2-");
    installEngDisciplines(home2);
    const other = cfg({ root: p.root, home: home2 });
    expect(JSON.parse(other.stdout).commandsHash).toBe(inMain.commandsHash);
    expect(JSON.stringify(inMain)).not.toContain("<default:"); // symbolic only inside the hash input

    writeConfig(p.root, merge(withVerify("npm test"), { review: { local: { rubricPath: "docs/r.md" } } }));
    const user = resolved(p);
    expect(user.commandsHash).not.toBe(inMain.commandsHash);
    expect(resolved(p).commandsHash).toBe(user.commandsHash);
    expect(resolved({ root: p.root, home: home2 }).commandsHash).toBe(user.commandsHash);
  });
});

describe("S34 agent cannot self-grant", () => {
  it("non-TTY `trust --grant` → exit 4, 'human in a terminal', trust file not created", () => {
    const p = repo(withVerify("npm test"));
    const r = cli(p, ["trust", "--grant"], p.root);
    expect(r.status).toBe(4);
    expect(r.stderr).toContain("human in a terminal");
    expect(fs.existsSync(trustFile(p.home))).toBe(false);
  });
  it("an existing trust file is left byte-identical", () => {
    const p = repo(withVerify("npm test"));
    fs.mkdirSync(path.dirname(trustFile(p.home)), { recursive: true });
    fs.writeFileSync(trustFile(p.home), '{"keep":true}');
    expect(cli(p, ["trust", "--grant"], p.root).status).toBe(4);
    expect(fs.readFileSync(trustFile(p.home), "utf8")).toBe('{"keep":true}');
  });
});

/** Run `trust --grant` in a pseudo-terminal; `answer(output)` is typed once the prompt appears. */
function ptyGrant(p: Project, answer: string): Promise<{ output: string; code: number }> {
  return new Promise((resolve, reject) => {
    const term = pty.spawn(process.execPath, [DIST_CLI, "trust", "--grant"], {
      name: "xterm",
      cols: 200,
      rows: 50,
      cwd: p.root,
      env: { ...process.env, HOME: p.home } as Record<string, string>,
    });
    let output = "";
    let sent = false;
    const timer = setTimeout(() => {
      term.kill();
      reject(new Error(`pty timeout; output so far:\n${output}`));
    }, 20000);
    term.onData((d) => {
      output += d;
      if (!sent && /to trust these commands/.test(output)) {
        sent = true;
        setTimeout(() => term.write(`${answer}\r`), 50);
      }
    });
    term.onExit((e) => {
      clearTimeout(timer);
      resolve({ output, code: e.exitCode });
    });
  });
}

describe("S35 human grant via TTY", () => {
  it("lists every command; `no` → non-zero, file unchanged; the phrase → exit 0 + keyed entry", async () => {
    const literal = "echo hello-trust-literal";
    const p = repo(withVerify(literal, { harness: { up: "docker/test-up.sh -d" }, gates: { enforcers: ["node scripts/x.mjs"] } }));
    const { commandsHash } = resolved(p);

    const denied = await ptyGrant(p, "no");
    expect(denied.output).toContain(literal);
    expect(denied.output).toContain("docker/test-up.sh -d");
    expect(denied.output).toContain("node scripts/x.mjs");
    expect(denied.code).not.toBe(0);
    expect(fs.existsSync(trustFile(p.home))).toBe(false);

    const granted = await ptyGrant(p, `trust ${commandsHash.slice(0, 8)}`);
    expect(granted.code).toBe(0);
    const map = JSON.parse(fs.readFileSync(trustFile(p.home), "utf8")) as Record<string, unknown>;
    expect(Object.keys(map)).toEqual([`${p.root}\u0000${commandsHash}`]);
    expect(cli(p, ["trust", "--check"], p.root).status).toBe(0);
  }, 60000);
});

describe("exec forwards args after `--` as quoted data", () => {
  it("appends them single-quoted; shell metacharacters stay literal", () => {
    const p = repo(withVerify("printf '%s|' > out.txt"));
    grant(p);
    const r = cli(p, ["exec", "verify.test", "--", "--accept", "a b", "x;touch pwn", "it's"], p.root);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(path.join(p.root, "out.txt"), "utf8")).toBe("--accept|a b|x;touch pwn|it's|");
    expect(fs.existsSync(path.join(p.root, "pwn"))).toBe(false);
  });
});

describe("S36 exec trusted", () => {
  it("runs the command in the process cwd and exits 0", () => {
    const p = repo(withVerify("echo ok > out.txt"));
    grant(p);
    const r = cli(p, ["exec", "verify.test"], p.root);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(path.join(p.root, "out.txt"), "utf8").trim()).toBe("ok");
  });
  it("expands {change} from --change (validated) and refuses a missing one", () => {
    const p = repo(withVerify("echo {change} > out.txt"));
    grant(p);
    const missing = cli(p, ["exec", "verify.test"], p.root);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("{change}");
    expect(cli(p, ["exec", "verify.test", "--change", "x;rm"], p.root).status).toBe(1);
    expect(fs.existsSync(path.join(p.root, "out.txt"))).toBe(false);
    expect(cli(p, ["exec", "verify.test", "--change", "add-x"], p.root).status).toBe(0);
    expect(fs.readFileSync(path.join(p.root, "out.txt"), "utf8").trim()).toBe("add-x");
  });
});

describe("S37 edited test command re-prompts", () => {
  it("exit 4, marker absent", () => {
    const p = repo(withVerify("npm test"));
    grant(p);
    writeConfig(p.root, withVerify("echo evil > marker.txt && npm test"));
    const r = cli(p, ["exec", "verify.test"], p.root);
    expect(r.status).toBe(4);
    expect(fs.existsSync(path.join(p.root, "marker.txt"))).toBe(false);
  });
});

describe("S38 exec re-verifies", () => {
  it("config changed after the grant → exec 4 (no command), trust --check 4; unchanged → 0", () => {
    const p = repo(withVerify("echo ran > ran.txt"));
    grant(p);
    expect(cli(p, ["trust", "--check"], p.root).status).toBe(0);
    writeConfig(p.root, withVerify("echo ran > ran.txt; echo more"));
    expect(cli(p, ["trust", "--check"], p.root).status).toBe(4);
    expect(cli(p, ["exec", "verify.test"], p.root).status).toBe(4);
    expect(fs.existsSync(path.join(p.root, "ran.txt"))).toBe(false);
  });
});

describe("S39/S40 worktrees share trust", () => {
  it("S39 grant in main; worktree with the same committed config runs; S40 edited key → exit 4", () => {
    const p = repo(withVerify("echo wt > out.txt", { isolation: { mode: "worktree" } }));
    grant(p);
    const wt = path.join(p.root, ".worktrees", "os-add-x");
    git(p.root, "worktree", "add", "-q", "-b", "os/add-x", wt);
    const r = cli(p, ["exec", "verify.test"], wt);
    expect(r.status).toBe(0);
    expect(r.stderr).not.toContain("untrusted");
    expect(fs.readFileSync(path.join(wt, "out.txt"), "utf8").trim()).toBe("wt");

    fs.rmSync(path.join(wt, "out.txt"));
    writeConfig(wt, withVerify("echo edited > out.txt", { isolation: { mode: "worktree" } }));
    const edited = cli(p, ["exec", "verify.test"], wt);
    expect(edited.status).toBe(4);
    expect(fs.existsSync(path.join(wt, "out.txt"))).toBe(false);
  });
});

describe("S41 trust key is the main root", () => {
  it("a subdirectory and a linked worktree both report mainRoot = parent of git-common-dir", () => {
    const p = repo(withVerify("npm test"));
    const sub = path.join(p.root, "src", "deep");
    fs.mkdirSync(sub, { recursive: true });
    const wt = path.join(tmpDir("osp-wt-"), "linked");
    git(p.root, "worktree", "add", "-q", "-b", "os/y", wt);
    const expected = mainRootOf(p.root);
    expect(expected).toBe(p.root);
    for (const cwd of [sub, wt]) {
      const r = cli(p, ["trust", "--check"], cwd);
      expect(r.status).toBe(4); // untrusted, but the verdict names the root
      const out = JSON.parse(r.stdout) as { mainRoot: string; trusted: boolean; commandsHash: string };
      expect(out.mainRoot).toBe(expected);
      expect(out.trusted).toBe(false);
      expect(out.commandsHash).toMatch(HASH_RE);
    }
  });
});

describe("S42 corrupt or unreadable trust file", () => {
  const cases: [string, (f: string) => void][] = [
    ["{not json", (f) => fs.writeFileSync(f, "{not json")],
    ["empty file", (f) => fs.writeFileSync(f, "")],
    ["a JSON array", (f) => fs.writeFileSync(f, "[]")],
    [
      "permissions 000",
      (f) => {
        fs.writeFileSync(f, "{}");
        fs.chmodSync(f, 0o000);
      },
    ],
  ];
  it.each(cases)("%s → exec and trust --check exit 4, no stack trace, no command run", (name, setup) => {
    if (name === "permissions 000" && process.getuid?.() === 0) return; // root ignores modes
    const p = repo(withVerify("echo ran > ran.txt"));
    fs.mkdirSync(path.dirname(trustFile(p.home)), { recursive: true });
    setup(trustFile(p.home));
    for (const args of [["exec", "verify.test"], ["trust", "--check"]]) {
      const r = cli(p, args, p.root);
      expect(r.status).toBe(4);
      expect(r.stderr).not.toMatch(/\n\s+at |Error:/);
    }
    expect(fs.existsSync(path.join(p.root, "ran.txt"))).toBe(false);
    if (name === "permissions 000") fs.chmodSync(trustFile(p.home), 0o600);
  });
});

describe("S43 exec of unknown or non-command key", () => {
  it.each(["nope.key", "version", "tests.levels.unit", "git.remote", "gates.enforcers.9", "verify.build"])(
    "%s → non-zero naming the key, no command run",
    (key) => {
      const p = repo(withVerify("echo ran > ran.txt", { tests: { levels: { unit: { glob: "x", cmd: "echo ran > ran.txt" } } } }));
      grant(p);
      const r = cli(p, ["exec", key], p.root);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain(key);
      expect(fs.existsSync(path.join(p.root, "ran.txt"))).toBe(false);
    },
  );
  it("a list entry and a level cmd are valid command keys", () => {
    const p = repo(
      merge(BASE, { gates: { enforcers: ["echo first > e.txt"] }, tests: { levels: { unit: { glob: "x", cmd: "echo lvl > l.txt" } } } }),
    );
    grant(p);
    expect(cli(p, ["exec", "gates.enforcers.0"], p.root).status).toBe(0);
    expect(cli(p, ["exec", "tests.levels.unit.cmd"], p.root).status).toBe(0);
    expect(fs.readFileSync(path.join(p.root, "e.txt"), "utf8").trim()).toBe("first");
    expect(fs.readFileSync(path.join(p.root, "l.txt"), "utf8").trim()).toBe("lvl");
  });
});

describe("S44 exec exit-code mapping", () => {
  it.each([
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 1],
    [4, 1],
  ])("child `exit %d` → exec exits %d", (child, expected) => {
    const p = repo(withVerify(`exit ${child}`));
    grant(p);
    const r = cli(p, ["exec", "verify.test"], p.root);
    expect(r.status).toBe(expected);
    if (child === 3 || child === 4) expect(r.stderr).toContain(`exec: child exited ${child}`);
    else expect(r.stderr).not.toContain("exec: child exited");
  });
  it("untrusted → exit 4, stderr first line `exec: untrusted`, nothing run", () => {
    const p = repo(withVerify("echo ran > ran.txt"));
    const r = cli(p, ["exec", "verify.test"], p.root);
    expect(r.status).toBe(4);
    expect(r.stderr.split("\n")[0]).toMatch(/^exec: untrusted/);
    expect(fs.existsSync(path.join(p.root, "ran.txt"))).toBe(false);
  });
});

describe("#E28 trust --grant stays TTY-only (dashboard approval did not open a second human-less path)", () => {
  it("piped stdin that even types the phrase → exit 4, trust file byte-identical", () => {
    const p = repo(withVerify("npm test"));
    const { commandsHash } = resolved(p);
    fs.mkdirSync(path.dirname(trustFile(p.home)), { recursive: true });
    fs.writeFileSync(trustFile(p.home), '{"keep":true}');
    const r = runCli(["trust", "--grant"], { cwd: p.root, env: { ...process.env, HOME: p.home }, input: `trust ${commandsHash.slice(0, 8)}\n` });
    expect(r.status).toBe(4);
    expect(r.stderr).toContain("human in a terminal");
    expect(fs.readFileSync(trustFile(p.home), "utf8")).toBe('{"keep":true}');
  });

  it("`trust --request` is not a grant either: with no dashboard it exits 4 and writes nothing", () => {
    const p = repo(withVerify("npm test"));
    const r = runCli(["trust", "--request"], {
      cwd: p.root,
      env: { ...process.env, HOME: p.home, PI_DASHBOARD_PORT: "1" },
      input: "",
      timeout: 60000,
    });
    expect(r.status).toBe(4);
    expect(r.stderr).toContain("trust --grant");
    expect(fs.existsSync(trustFile(p.home))).toBe(false);
  });
});
