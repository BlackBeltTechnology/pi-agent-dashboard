/** `initTickets`: bring a repository under tickets (design D14, spec `ticket-repo-setup`). */
import { readFileSync } from "node:fs";
import { KINDS } from "../format/schemas.js";
import { KEY_PREFIX } from "../format/shapes.js";
import { asIo, TicketError, usage } from "./errors.js";
import { checkOptions } from "./guards.js";
import { openRoot } from "./open.js";
import { Operation } from "./operation.js";
import type { Seams } from "./seams.js";
import type { CallOptions, InitOptions, InitResult } from "./types.js";

const packaged = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

/** Of the package, so that a repo never depends on where it is installed. */
const IGNORED = ["tickets/.lock", "tickets/**/.*.tix-tmp", "tickets/**/.DS_Store", "tickets/**/Thumbs.db"];
const EOL_LINE = "tickets/** text eol=lf";
const EXCLUDE = "tickets/**";

const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"]);

/** The value goes into a committed file that every clone obeys, so nothing may escape its line. */
function checkLfsUrl(url: unknown): string {
  const bad = (why: string) => usage(`the LFS URL ${JSON.stringify(url)} ${why}`);
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) throw bad("must start with https://");
  if (/[\s\p{Cc}#;"\\]/u.test(url)) throw bad('holds whitespace, a control character or one of # ; " \\');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw bad("does not parse");
  }
  // The host as written: `URL` turns `127.1` or `0x7f.1` into `127.0.0.1`.
  const host = /^https?:\/\/(?:[^/@]*@)?(\[[^\]]*\]|[^/:?]*)/i.exec(url)?.[1].toLowerCase() ?? "";
  if (parsed.username || parsed.password) throw bad("holds credentials; they belong in the git credential helper");
  if (parsed.protocol === "http:" && !LOOPBACK.has(host)) throw bad("must use https; plain http is for 127.0.0.1, [::1] and localhost only");
  return url;
}

/** `prefix: NULL` would be read as no value. */
const yamlName = (name: string): string => (/^(?:NULL|TRUE|FALSE)$/.test(name) ? JSON.stringify(name) : name);

export async function initTicketsWith(options: InitOptions, call: CallOptions, seams: Seams): Promise<InitResult> {
  checkOptions(options, ["root", "prefix", "lfsUrl"], "initTickets");
  const { prefix } = options;
  if (typeof prefix !== "string" || !KEY_PREFIX.test(prefix)) throw usage(`the key prefix ${JSON.stringify(prefix)} must match A-Z, then A-Z or 0-9`);
  const lfsUrl = options.lfsUrl === undefined ? undefined : checkLfsUrl(options.lfsUrl);
  const { tree, superproject } = await openRoot({ root: options.root }, seams, call.signal);
  if (superproject) throw usage(`${options.root} is inside a submodule; run init in the superproject ${tree.root}`);
  const op = new Operation(tree, call.signal);
  const setup = new Setup(op);

  // A file git cannot read must fail here, not halfway through.
  if (op.entry(".lfsconfig")) await op.gitOutput(["config", "-f", op.path(".lfsconfig"), "--list"]);
  const existingUrl = await op.gitValue(["config", "-f", op.path(".lfsconfig"), "--get", "lfs.url"]);
  if (lfsUrl !== undefined && existingUrl !== undefined && existingUrl !== lfsUrl) {
    throw new TicketError("conflict", `.lfsconfig already names the LFS server ${existingUrl}, not ${lfsUrl}; changing it is a deliberate edit by hand`, {
      cause: "lfs-url",
      existing: existingUrl,
      given: lfsUrl,
    });
  }
  for (const name of [".gitignore", ".gitattributes", ".lfsconfig"]) op.assertNoSymlink(name);
  op.assertNoSymlink("tickets/.schema");
  op.checkpoint();
  op.writing = true;

  setup.scaffold("config.yaml", packaged("templates/config.yaml").replace(/^prefix: .*$/m, `prefix: ${yamlName(prefix)}`));
  setup.scaffold("AGENTS.md", packaged("templates/tickets-guide.md"));
  setup.scaffold(".frontmatter.yaml", packaged("templates/frontmatter-binding.yaml"));
  for (const kind of KINDS) setup.scaffold(`.schema/${kind}.json`, packaged(`schemas/${kind}.json`));

  const outside = setup.edit(".gitattributes", addAttributes);
  setup.edit(".gitignore", (lines) => [...lines, ...IGNORED.filter((line) => !lines.some((l) => l.trim() === line))]);
  await setup.lfsConfig(lfsUrl);

  const patterns = lfsUrl === undefined ? [] : lfsPatterns(outside);
  if (patterns.length > 0) {
    op.warn({
      code: "lfs-paths-outside",
      message: `${patterns.join(", ")} also use Git LFS and now go to ${lfsUrl}: objects already pushed become unfetchable unless they are copied to that server`,
      patterns,
      url: lfsUrl,
    });
  }
  return { root: tree.root, created: setup.created, updated: setup.updated, skipped: setup.skipped, warnings: op.warnings };
}

/** Patterns outside `tickets/` that Git LFS tracks. */
const lfsPatterns = (lines: readonly string[]): string[] =>
  lines.filter((l) => !l.trimStart().startsWith("#") && /\sfilter=lfs(?:\s|$)/.test(l) && !/^\/?tickets\//.test(l.trim())).map((l) => l.trim().split(/\s+/)[0]);

/** Add the missing lines. A later line wins in git, so the attachment line must stay below the `eol` line. */
function addAttributes(given: readonly string[]): string[] {
  const [union, lfs] = packaged("templates/gitattributes").trim().split("\n");
  const isLine = (wanted: string) => (line: string) => line.trim() === wanted;
  // An `eol` line below the attachment line would win over its `-text`.
  const first = given.findIndex(isLine(lfs));
  const lines = given.filter((line, i) => first < 0 || i < first || !isLine(EOL_LINE)(line));
  const has = (line: string) => lines.some((l) => l.trim() === line);
  const missing = [EOL_LINE, union].filter((line) => !has(line));
  const at = lines.findIndex((l) => l.trim() === lfs);
  if (at < 0) return [...lines, ...missing, lfs];
  return [...lines.slice(0, at), ...missing.toReversed(), ...lines.slice(at)];
}

class Setup {
  readonly created: string[] = [];
  readonly updated: string[] = [];
  readonly skipped: string[] = [];
  private readonly op: Operation;

  constructor(op: Operation) {
    this.op = op;
  }

  private run(path: string, action: () => void): void {
    try {
      action();
    } catch (error) {
      throw asIo(error, `writing ${path}`);
    }
  }

  /** Create a file under `tickets/`; an existing one is the repo's own. */
  scaffold(name: string, text: string): void {
    const path = `tickets/${name}`;
    const { fs } = this.op.seams;
    if (this.op.entry(path)) {
      this.skipped.push(path);
      return;
    }
    this.run(path, () => {
      fs.makeDirectory(this.op.path(path.slice(0, path.lastIndexOf("/"))));
      fs.create(this.op.path(path), text);
    });
    this.created.push(path);
  }

  /** Change the lines of a file in the repository root. Returns its lines from before. */
  edit(path: string, change: (lines: readonly string[]) => string[]): string[] {
    const before = this.op.readText(path);
    const eol = before?.includes("\r\n") ? "\r\n" : "\n";
    const lines = before === undefined || before === "" ? [] : before.replace(/\r?\n$/, "").split(/\r?\n/);
    const after = change(lines);
    if (after.join("\n") !== lines.join("\n")) {
      this.run(path, () => this.op.seams.fs.write(this.op.path(path), after.map((l) => `${l}${eol}`).join("")));
      (before === undefined ? this.created : this.updated).push(path);
    }
    return lines;
  }

  /** `fetchexclude` keeps clones on pointer files; `url` names a separate server. `git config` does the escaping. */
  async lfsConfig(url: string | undefined): Promise<void> {
    const path = ".lfsconfig";
    const { op } = this;
    const file = op.path(path);
    const existed = op.entry(path) !== undefined;
    const excluded = await op.gitValue(["config", "-f", file, "--get", "lfs.fetchexclude"]);
    const values: [string, string][] = [];
    if (excluded === undefined || excluded.trim() === "") values.push(["lfs.fetchexclude", EXCLUDE]);
    else if (!excluded.split(",").some((p) => p.trim() === EXCLUDE)) values.push(["lfs.fetchexclude", `${excluded},${EXCLUDE}`]);
    if (url !== undefined && (await op.gitValue(["config", "-f", file, "--get", "lfs.url"])) !== url) values.push(["lfs.url", url]);
    for (const [name, value] of values) await op.gitOutput(["config", "-f", file, "--replace-all", name, value]);
    if (values.length > 0) (existed ? this.updated : this.created).push(path);
  }
}
