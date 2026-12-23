/** Finding the tree (spec "Opening finds the tickets tree") and the handle. */
import { isAbsolute, normalize, parse } from "node:path";
import { attach, fetch } from "./attach.js";
import { board } from "./board.js";
import { newTicket } from "./create.js";
import { edit } from "./edit.js";
import { asIo, cancelled, TicketError, usage } from "./errors.js";
import { checkOptions, checkRef } from "./guards.js";
import { link, unlink } from "./links.js";
import { note } from "./note.js";
import { Operation, type Tree } from "./operation.js";
import { preview } from "./preview.js";
import { list, show } from "./read.js";
import { resolve } from "./resolve.js";
import type { Seams } from "./seams.js";
import { search } from "./search.js";
import type { CallOptions, OpenOptions, Tickets } from "./types.js";
import { validate } from "./validate.js";
import { claim, move, next, release } from "./workflow.js";

function checkRoot(root: unknown): string {
  if (typeof root !== "string" || !isAbsolute(root) || root.includes("\0")) throw usage(`\`root\` must be an absolute path, not ${JSON.stringify(root)}`);
  const plain = normalize(root);
  // The separator of a file system root (`/`, `C:\\`) belongs to it.
  return plain === parse(plain).root ? plain : plain.replace(/[\\/]$/, "");
}

function exists(seams: Seams, path: string): boolean {
  try {
    return seams.fs.stat(path) !== undefined;
  } catch (error) {
    throw asIo(error, `looking at ${path}`);
  }
}

/** The superproject's working tree from inside a submodule, else the repository's top level. */
export async function openRoot(options: OpenOptions, seams: Seams, signal?: AbortSignal): Promise<{ tree: Tree; superproject: boolean }> {
  let directory = checkRoot(options.root);
  /** One value per call: a path may hold a line break. */
  const git = async (...args: string[]): Promise<string> => {
    const { code, stdout, stderr, missing, aborted } = await seams.exec(["-C", directory, "rev-parse", ...args], signal ? { signal } : {});
    if (aborted) throw cancelled();
    if (missing) throw new TicketError("external-tool", `git could not be started: ${stderr}`);
    if (code !== 0) throw new TicketError("not-a-ticket-repo", `${directory} is in no git working tree: ${stderr.trim()}`, { root: directory });
    return stdout.toString("utf8").replace(/\r?\n$/, "");
  };
  // Without this check git's message about a missing directory would be the only hint.
  if (!exists(seams, directory)) throw new TicketError("not-a-ticket-repo", `there is no directory ${directory}`, { root: directory });
  let superproject = false;
  for (;;) {
    const outer = await git("--show-superproject-working-tree");
    if (!outer) break;
    directory = outer;
    superproject = true;
  }
  const [root, gitDir, commonDir] = await Promise.all(["--show-toplevel", "--git-dir", "--git-common-dir"].map((what) => git("--path-format=absolute", what)));
  if (!commonDir) throw new TicketError("not-a-ticket-repo", `${directory} is in no git working tree`, { root: directory });
  return { tree: { root: normalize(root), mode: "git", gitDir: normalize(gitDir), commonDir: normalize(commonDir), options, seams }, superproject };
}

export async function openTicketsWith(options: OpenOptions, call: CallOptions, seams: Seams): Promise<Tickets> {
  checkOptions(options, ["root", "mode", "identity", "baseRef", "lockTimeoutMs", "lockedGitTimeoutMs"], "openTickets");
  const { mode = "git", baseRef } = options;
  if (mode !== "git" && mode !== "tree") throw usage("`mode` must be git or tree");
  if (mode === "tree" && baseRef !== undefined) throw usage("a base ref needs git; it does not go with tree mode");
  if (baseRef !== undefined) checkRef(baseRef);
  const tree: Tree = mode === "tree" ? { root: checkRoot(options.root), mode, options, seams } : (await openRoot(options, seams, call.signal)).tree;
  const op = new Operation(tree, call.signal);
  // An unreadable or symlinked one is reported by the operation that reads it.
  if (!exists(seams, op.path("tickets/config.yaml"))) throw new TicketError("not-a-ticket-repo", `${tree.root} has no tickets/config.yaml`, { root: tree.root });
  return handle(tree);
}

function handle(tree: Tree): Tickets {
  const run = async <T>(call: CallOptions | undefined, body: (op: Operation) => Promise<T>): Promise<T> => {
    checkOptions(call ?? {}, ["signal"], "the call");
    const op = new Operation(tree, call?.signal);
    // Files are read synchronously, so a caller that awaits one operation after another would starve everyone else.
    await op.breathe();
    return body(op);
  };
  return {
    root: tree.root,
    mode: tree.mode,
    list: (options, call) => run(call, (op) => list(op, options)),
    search: (query, options, call) => run(call, (op) => search(op, query, options)),
    show: (key, call) => run(call, (op) => show(op, key)),
    board: (options, call) => run(call, (op) => board(op, options)),
    preview: (key, call) => run(call, (op) => preview(op, key)),
    new: (type, title, options, call) => run(call, (op) => newTicket(op, type, title, options)),
    claim: (key, options, call) => run(call, (op) => claim(op, key, options)),
    next: (options, call) => run(call, (op) => next(op, options)),
    release: (key, options, call) => run(call, (op) => release(op, key, options)),
    move: (key, status, options, call) => run(call, (op) => move(op, key, status, options)),
    link: (key, target, call) => run(call, (op) => link(op, key, target)),
    unlink: (key, target, call) => run(call, (op) => unlink(op, key, target)),
    note: (key, text, options, call) => run(call, (op) => note(op, key, text, options)),
    attach: (key, source, options, call) => run(call, (op) => attach(op, key, source, options)),
    fetch: (key, id, call) => run(call, (op) => fetch(op, key, id)),
    edit: (key, changes, options, call) => run(call, (op) => edit(op, key, changes, options)),
    validate: (options, call) => run(call, (op) => validate(op, options)),
    resolve: (options, call) => run(call, (op) => resolve(op, options)),
  };
}
