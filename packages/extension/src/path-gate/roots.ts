/**
 * Root set for the agent path gate (D2): workspace (cwd + bound checkout roots),
 * built-in read-only roots (pi agent dir, skills, pi docs, loaded context files)
 * and built-in read+write roots (tmpdir, `/tmp`, session dir). Real-pathed once, and
 * again once the lazily created session dir exists.
 *
 * The checkout probe starts at `session_start` and is bounded; a decision that
 * needs it waits up to `PROBE_BOUND_MS`, else falls back to cwd only (fail closed).
 * See change: ask-agent-file-access-in-chat.
 */
import * as fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { checkoutRootsAsync, isBoundCheckoutAsync } from "@blackbelt-technology/pi-dashboard-shared/platform/git.js";
import { PI_AGENT_ASK_READ_DIRS } from "@blackbelt-technology/pi-dashboard-shared/agent-credential-files.js";
import { samePath } from "@blackbelt-technology/pi-dashboard-shared/platform/paths.js";
import { defaultResolveEnv, isWithinRoot } from "@blackbelt-technology/pi-dashboard-shared/tool-path-resolve.js";
import type { GateRoots } from "./decide.js";

/** Same per-probe budget `file-read-containment` uses. */
const PROBE_TIMEOUT_MS = 2_000;
/** How long a decision waits for the checkout probe before using cwd only. */
const PROBE_BOUND_MS = 3_000;

export interface PiResources {
  agentDir: string;
  docsDir?: string;
  skillDirs: string[];
  contextFiles: string[];
}

/**
 * True when `dir` is, or contains, `root`: the gate's own component-wise, NFC-normalised
 * containment, exact and case-folded (dropping an own dir only adds prompts).
 */
function containsPath(dir: string, root: string): boolean {
  const env = defaultResolveEnv();
  return isWithinRoot(root, dir, env, false) || isWithinRoot(root, dir, env, true);
}

function realpathOr(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

/** Bound checkout roots of `cwd`; `[]` on any failure (never throws). */
async function probeCheckoutRoots(cwd: string): Promise<string[]> {
  try {
    const roots = await checkoutRootsAsync({ cwd, timeout: PROBE_TIMEOUT_MS });
    if (!roots) return [];
    const cands: string[] = [];
    for (const c of [roots.thisCheckout, roots.mainCheckout]) {
      if (c && !cands.some((s) => samePath(s, c))) cands.push(c);
    }
    const bound: string[] = [];
    for (const c of cands) {
      if (await isBoundCheckoutAsync(c, roots.commonDir, { timeout: PROBE_TIMEOUT_MS })) bound.push(realpathOr(c));
    }
    return bound;
  } catch {
    return [];
  }
}

/** Race a promise against a bound; resolves `fallback` on timeout. */
export function withBound<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    t.unref?.();
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      () => { clearTimeout(t); resolve(fallback); },
    );
  });
}

export interface RootsProviderOptions {
  getCwd: () => string;
  getSessionDir: () => string | undefined;
  /** The session's transcript file; its folder is the session's own too (pi ≥ 1.8.0 resume). */
  getSessionFile?: () => string | undefined;
  getPiResources: () => PiResources;
  probe?: (cwd: string) => Promise<string[]>;
  probeBoundMs?: number;
}

export class RootsProvider {
  private probePromise: Promise<string[]> | null = null;
  private probeCwd: string | null = null;
  private settled: string[] | null = null;
  private probeGen = 0;
  private cachedKey = "";
  private cachedStatic: Omit<GateRoots, "grants" | "workspace"> | null = null;
  private readonly opts: RootsProviderOptions;

  constructor(opts: RootsProviderOptions) {
    this.opts = opts;
  }

  /** Start (or restart for a new cwd) the bounded checkout probe. */
  startProbe(cwdArg?: string): void {
    const cwd = cwdArg ?? this.opts.getCwd();
    if (this.probeCwd === cwd && this.probePromise !== null) return;
    // Generation: a superseded probe (cwd changed while it ran) may still resolve
    // later — it must never publish its checkout root for the NEW cwd.
    const gen = ++this.probeGen;
    this.probeCwd = cwd;
    this.settled = null;
    const probe = this.opts.probe ?? probeCheckoutRoots;
    this.probePromise = withBound(probe(cwd), this.opts.probeBoundMs ?? PROBE_BOUND_MS, [] as string[]).then((r) => {
      if (gen === this.probeGen) this.settled = r;
      return r;
    });
  }

  /** Workspace + built-ins. Awaits the probe only when it has not settled yet. */
  async roots(grants: readonly string[], needsCheckout: boolean, cwdArg?: string): Promise<GateRoots> {
    const cwd = cwdArg ?? this.opts.getCwd();
    this.startProbe(cwd);
    // The probe in flight belongs to `cwd` (startProbe above). Use only a result that
    // was published for THIS cwd's generation; anything else means "not known yet".
    const mine = this.probePromise as Promise<string[]>;
    const gen = this.probeGen;
    let checkout: string[] = this.settled ?? [];
    if (this.settled === null && needsCheckout) {
      const r = await mine;
      checkout = gen === this.probeGen && this.probeCwd === cwd ? r : [];
    }
    const workspace = [realpathOr(cwd), ...checkout];
    return { workspace, grants, ...this.staticRoots() };
  }

  /** True when probe has settled (in-root latency budget applies from then). */
  get probeSettled(): boolean {
    return this.settled !== null;
  }

  private staticRoots(): Omit<GateRoots, "grants" | "workspace"> {
    let res: PiResources;
    try {
      res = this.opts.getPiResources();
    } catch {
      // Resolver failure: the carve-out still holds (it needs no resolver); roots shrink (fail closed).
      res = { agentDir: "", skillDirs: [], contextFiles: [] };
    }
    const sessionDir = this.opts.getSessionDir();
    const sessionFile = this.opts.getSessionFile?.();
    const envAgentDir = process.env.PI_CODING_AGENT_DIR;
    // pi ≥ 1.8.0 creates the session dir lazily: key on its existence so the roots are
    // rebuilt with the real path once it exists (realpathOr stays lexical before).
    const sessionDirExists = sessionDir ? fs.existsSync(sessionDir) : false;
    const key = JSON.stringify([res, sessionDir, sessionFile, sessionDirExists, envAgentDir]);
    if (this.cachedStatic && key === this.cachedKey) return this.cachedStatic;
    const ro = [res.agentDir, res.docsDir, ...res.skillDirs, ...res.contextFiles]
      .filter((x): x is string => !!x)
      .map(realpathOr);
    const rw = [os.tmpdir(), ...(nodePath.sep === "/" ? ["/tmp"] : []), ...(sessionDir ? [sessionDir] : [])].map(realpathOr);
    // Read carve-out dirs (models.json / mcp.json / sessions): union of every agent dir pi may use,
    // built independently of the read-only root list; lexical and real-pathed forms.
    const dirs = [nodePath.join(os.homedir(), ".pi", "agent"), envAgentDir, res.agentDir].filter((x): x is string => !!x);
    const agentDirs = [...new Set(dirs.flatMap((d) => [d, realpathOr(d)]))];
    // Own session folders: pi's reported dir and the transcript's folder (they differ for a
    // file resumed from outside its default folder under pi ≥ 1.8.0). See change:
    // update-pi-core-1-8-adopt-apis (D5).
    // A folder that is (or contains) a shared `<agentDir>/sessions` root is never "own": a
    // transcript resumed from the root itself would otherwise exempt every project's transcripts.
    const sharedRoots = agentDirs.flatMap((d) => PI_AGENT_ASK_READ_DIRS.map((sub) => nodePath.join(d, sub)));
    const own = [sessionDir, sessionFile ? nodePath.dirname(sessionFile) : undefined]
      .filter((x): x is string => !!x)
      .map(realpathOr)
      .filter((o) => !sharedRoots.some((r) => containsPath(o, r) || containsPath(o, realpathOr(r))));
    const ownSessionDirs = [...new Set(own)];
    this.cachedKey = key;
    this.cachedStatic = { readOnly: ro, readWrite: rw, askRead: { agentDirs, ownSessionDirs } };
    return this.cachedStatic;
  }
}
