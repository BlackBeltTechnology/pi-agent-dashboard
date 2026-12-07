// Private (never committed) golden sets — change add-omni-embedding-retrieval, spec kb-retrieval-eval
// "Private golden sets are generated locally". Text→audio sets are built from the user's own SRT files
// by `pi-omni-embed eval build-srt` into a user-owned directory OUTSIDE the repository. The harness
// scores them when present and reports them as `skipped` (never as zero metrics) when absent.
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";

/** `$OMNI_EMBED_HOME/eval`, else `~/.pi/omni-embed/eval` (same resolution as the sidecar's `eval build-srt`). */
export function privateEvalDir(env: Record<string, string | undefined> = process.env, home: string = homedir()): string {
  return env.OMNI_EMBED_HOME ? join(env.OMNI_EMBED_HOME, "eval") : join(env.HOME ?? home, ".pi", "omni-embed", "eval");
}

export interface PrivateSets {
  dir: string;
  status: "found" | "skipped";
  /** Absolute `*.golden.json` files, sorted (empty when skipped). */
  files: string[];
  reason?: string;
}

const real = (p: string): string => {
  try {
    return realpathSync.native(p);
  } catch {
    return resolve(p);
  }
};

export function discoverPrivateSets(o: { dir?: string; repoRoot: string }): PrivateSets {
  const dir = o.dir ?? privateEvalDir();
  const root = real(o.repoRoot);
  const at = real(dir);
  if (at === root || at.startsWith(root + sep)) {
    return { dir, status: "skipped", files: [], reason: `${dir} resolves inside the repository (${root}); private sets must live outside it` };
  }
  if (!existsSync(dir)) return { dir, status: "skipped", files: [], reason: `no private sets at ${dir} (build them with \`pi-omni-embed eval build-srt\`)` };
  const files = readdirSync(dir).filter((f) => f.endsWith(".golden.json")).sort().map((f) => join(dir, f));
  if (!files.length) return { dir, status: "skipped", files: [], reason: `no *.golden.json in ${dir} (build them with \`pi-omni-embed eval build-srt\`)` };
  return { dir, status: "found", files };
}

/** The report rows a discovery result adds by itself: one `skipped` row, no metric columns. */
export function privateSetRows(res: PrivateSets): Array<Record<string, unknown>> {
  return res.status === "skipped" ? [{ set: "text→audio (private)", status: "skipped", reason: res.reason }] : [];
}
