/**
 * Fixture repo with a known number of STALE DOX rows (test-plan #E1, #P1-#P4, #X10): `agentsFiles` directories, each
 * with an AGENTS.md whose rows document source files that were acknowledged at an old hash and edited since. Rows with a
 * baseline were committed at the acknowledged state (the triage finds the commit and a diff); `noBaseline` rows were
 * acknowledged at a hash no commit holds. With `commit:false` the files stay untracked (every row is baseline-less and a
 * triage needs exactly one git call per row).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const HEADER = "# DOX\n\n| File | Purpose |\n|------|---------|\n";

export interface StaleRepoOptions {
  agentsFiles: number;
  rows: number;
  /** How many of the last rows have no recoverable baseline. Default 0. */
  noBaseline?: number;
  /** Commit the acknowledged state (default true); false leaves the source files untracked. */
  commit?: boolean;
}

export function makeStaleRepo(root: string, o: StaleRepoOptions): { cwd: string; targets: string[] } {
  const cwd = realpathSync(mkdtempSync(join(root, "stale-repo-")));
  const noBaseline = o.noBaseline ?? 0;
  const targets: string[] = [];
  const perFile = new Map<number, string[]>();
  for (let k = 0; k < o.rows; k++) {
    const dir = k % o.agentsFiles;
    const target = `pkg${dir}/f${k}.ts`;
    targets.push(target);
    perFile.set(dir, [...(perFile.get(dir) ?? []), target]);
  }
  const write = (rel: string, text: string) => {
    mkdirSync(join(cwd, rel, ".."), { recursive: true });
    writeFileSync(join(cwd, rel), text);
  };
  const v1 = (t: string) => `export const v = "${t}-1";\n`;
  const v2 = (t: string) => `export const v = "${t}-2";\n`;
  for (const [dir, files] of perFile) {
    write(`pkg${dir}/AGENTS.md`, HEADER + files.map((t) => `| \`${t.split("/")[1]}\` | Purpose of ${t}. |\n`).join(""));
    for (const t of files) write(t, v1(t));
  }
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=t@t.com", "-c", "user.name=T", ...args], { cwd, stdio: "ignore" });
  git("-c", "init.defaultBranch=main", "init");
  if (o.commit !== false) git("add", "-A");
  git("commit", "--allow-empty", "-m", "baseline");
  // The staleness keys are cwd-relative targets (the lint resolves a row's path against its AGENTS.md dir).
  const files: Record<string, { sha256: string }> = {};
  targets.forEach((t, k) => {
    files[t] = { sha256: k >= o.rows - noBaseline ? sha("never committed") : sha(v1(t)) };
    write(t, v2(t));
  });
  mkdirSync(join(cwd, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "dashboard", "kb", "dox-staleness.json"), JSON.stringify({ version: 2, files }));
  return { cwd, targets };
}
