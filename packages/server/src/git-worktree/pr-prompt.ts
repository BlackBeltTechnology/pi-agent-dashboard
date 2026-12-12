/**
 * Bounded prompt for AI-suggested PR title/body: commit subjects + short bodies
 * and a `git diff --stat` — never file contents (design D2). Base resolution
 * reuses `createPullRequest`'s resolver (remote base first, local fallback).
 * See change: add-ai-pr-description.
 */
import { execFileAsync } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { type LifecycleFailure, type LifecycleSuccess, resolveDefaultBaseAsync, resolveRemoteBaseAsync } from "./git-operations.js";

export const PR_PROMPT_MAX_COMMITS = 30;
export const PR_PROMPT_MAX_STAT_LINES = 60;
const MAX_BODY_CHARS = 400;
const MAX_SUBJECT_CHARS = 200;
const GIT_TIMEOUT = 15_000;

export type PrPromptCode = "git_failed" | "base_not_found" | "nothing_to_summarize";

export interface PrPromptData {
  prompt: string;
  base: string;
  branch: string;
  /** Total commits ahead of base (may exceed what the prompt carries). */
  commitCount: number;
}

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd, encoding: "utf-8", timeout: GIT_TIMEOUT });
  return String(stdout).trim();
}

/** Async (event-loop-safe) PR prompt builder — every git probe runs off the loop. See change: async-git-operations-on-http-routes. */
export async function buildPrPromptAsync(opts: { cwd: string; baseHint?: string }): Promise<LifecycleSuccess<PrPromptData> | LifecycleFailure<PrPromptCode>> {
  const { cwd, baseHint } = opts;
  try {
    // One snapshot: the async probes yield, so a concurrent checkout can move HEAD between them. Read
    // branch / sha / branch and retry until the branch is stable; every range below then uses the
    // immutable sha, never the moving `HEAD`.
    let branch = "";
    let headSha = "";
    for (let attempt = 0; ; attempt++) {
      branch = await git(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
      headSha = await git(["rev-parse", "HEAD"], cwd);
      if ((await git(["rev-parse", "--abbrev-ref", "HEAD"], cwd)) === branch) break;
      if (attempt >= 2) return { ok: false, code: "git_failed", stderr: "HEAD changed while building the prompt" };
    }
    if (!branch || branch === "HEAD") return { ok: false, code: "git_failed", stderr: "detached HEAD" };
    const remoteBase = await resolveRemoteBaseAsync(cwd, baseHint);
    const base = remoteBase ? `origin/${remoteBase}` : await resolveDefaultBaseAsync(cwd, baseHint);
    if (!base) return { ok: false, code: "base_not_found" };

    const commitCount = Number.parseInt(await git(["rev-list", "--count", `${base}..${headSha}`], cwd), 10);
    if (!Number.isFinite(commitCount) || commitCount <= 0) return { ok: false, code: "nothing_to_summarize" };

    const log = await git(["log", `--max-count=${PR_PROMPT_MAX_COMMITS}`, "--format=%s%x1f%b%x1e", `${base}..${headSha}`], cwd);
    const commits = log
      .split("\x1e")
      .map((rec) => rec.trim())
      .filter((rec) => rec.length > 0)
      .slice(0, PR_PROMPT_MAX_COMMITS) // a body holding a record separator must not add commits
      .map((rec) => {
        const [rawSubject = "", body = ""] = rec.split("\x1f");
        const subject = rawSubject.slice(0, MAX_SUBJECT_CHARS);
        const b = body.trim().slice(0, MAX_BODY_CHARS);
        return b ? `- ${subject.trim()}\n  ${b.replace(/\n/g, "\n  ")}` : `- ${subject.trim()}`;
      });

    const statLines = (await git(["diff", "--stat=120", `${base}...${headSha}`], cwd)).split("\n").filter((l) => l.length > 0);
    const summaryLine = statLines.length > 0 ? statLines[statLines.length - 1] : "";
    const files = statLines.slice(0, -1);
    const shownFiles = files.slice(0, PR_PROMPT_MAX_STAT_LINES);
    const omitted = files.length - shownFiles.length;

    const prompt = [
      `Branch: ${branch} (base: ${base})`,
      `Commits (${commits.length} of ${commitCount}):`,
      ...commits,
      "",
      "Diffstat:",
      ...shownFiles,
      ...(omitted > 0 ? [`… ${omitted} more files`] : []),
      summaryLine,
    ].join("\n");
    return { ok: true, data: { prompt, base, branch, commitCount } };
  } catch (err) {
    return { ok: false, code: "git_failed", stderr: String((err as { stderr?: unknown; message?: unknown })?.stderr ?? (err as Error)?.message ?? "") };
  }
}
