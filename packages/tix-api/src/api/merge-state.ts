/** Which merge or rebase is in progress, and whether `resolve` supports it (design D8, "Supported flows"). */
import { join } from "node:path";
import { TicketError } from "./errors.js";
import { baseCommit, DEFAULT_BASE } from "./keys.js";
import type { Operation } from "./operation.js";

export interface MergeState {
  kind: "merge" | "rebase";
  /** Commit of the default branch's side. */
  defaultSide: string;
  /** Commit of the branch's side. */
  branchSide: string;
  mergeBase: string;
  branchName: string;
}

const FLOWS =
  "resolve works while the default branch is being merged into another branch (`git merge origin/<default branch>`), or while such a branch is being rebased onto it";

/** Every `conflict` of `resolve` carries the same details. */
export const mergeConflict = (message: string, details: Record<string, unknown> = {}): TicketError =>
  new TicketError("conflict", message, { cause: "merge", paths: [], conflicts: [], warnings: [], followUps: [], renumbered: [], dropped: [], reIded: [], ...details });

const unsupported = (why: string): TicketError => mergeConflict(`${why}; ${FLOWS}`);

export async function mergeState(op: Operation, base: string | undefined): Promise<MergeState> {
  const commit = (ref: string) => op.gitValue(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  const tip = await baseCommit(op, base);
  if (!tip) throw unsupported("there is no `origin/HEAD` that names the default branch, and no `base` was given");
  const baseName = await branchNameOf(op, base ?? op.tree.options.baseRef);
  const contains = async (ancestor: string, commitish: string) => (await op.git(["merge-base", "--is-ancestor", ancestor, commitish])).code === 0;
  const { fs } = op.seams;
  const gitDir = op.tree.gitDir as string;
  const readGitFile = (name: string) => (fs.stat(join(gitDir, name))?.type === "file" ? fs.read(join(gitDir, name)).toString("utf8").trim() : undefined);

  const mergeBaseOf = async (a: string, b: string): Promise<string> => {
    const found = await op.gitValue(["merge-base", a, b]);
    if (!found) throw unsupported("the two sides have no common history");
    return found;
  };

  const rebase = ["rebase-merge", "rebase-apply"].find((name) => fs.stat(join(gitDir, name)));
  if (rebase) {
    const branchName = (readGitFile(join(rebase, "head-name")) ?? "").replace(/^refs\/heads\//, "");
    const [onto, branchSide] = [await commit(readGitFile(join(rebase, "onto")) ?? "-"), await commit("REBASE_HEAD")];
    if (!onto || !branchSide) throw unsupported("the rebase has stopped at no commit");
    if (branchName === baseName) throw unsupported(`the default branch \`${baseName}\` itself is being rebased`);
    if (!(await contains(tip, onto))) throw unsupported("the branch is not being rebased onto the default branch");
    return { kind: "rebase", defaultSide: onto, branchSide, mergeBase: await mergeBaseOf(onto, branchSide), branchName };
  }

  const heads = (readGitFile("MERGE_HEAD") ?? "").split("\n").filter(Boolean);
  if (heads.length === 0) throw unsupported("no merge or rebase is in progress");
  if (heads.length > 1) throw unsupported("several branches are being merged at once");
  const [defaultSide, branchSide] = [heads[0], (await commit("HEAD")) as string];
  const branchName = (await op.gitValue(["symbolic-ref", "--quiet", "--short", "HEAD"])) ?? "";
  if (branchName === baseName) throw unsupported(`the default branch \`${baseName}\` is checked out`);
  if (await contains(branchSide, tip)) throw unsupported("the checked-out commit is part of the default branch already");
  if (!(await contains(tip, defaultSide))) throw unsupported("the branch being merged does not contain the default branch");
  return { kind: "merge", defaultSide, branchSide, mergeBase: await mergeBaseOf(defaultSide, branchSide), branchName };
}

/** `develop` for `origin/develop`, `refs/heads/develop` and an `origin/HEAD` that points there. */
async function branchNameOf(op: Operation, ref: string | undefined): Promise<string> {
  const full = (await op.gitValue(["rev-parse", "--symbolic-full-name", "--verify", "--quiet", ref ?? DEFAULT_BASE])) || ref || "";
  const target = /^refs\/remotes\/[^/]+\/HEAD$/.test(full) ? ((await op.gitValue(["symbolic-ref", "--quiet", full])) ?? full) : full;
  return target.replace(/^refs\/heads\//, "").replace(/^refs\/remotes\/[^/]+\//, "");
}
