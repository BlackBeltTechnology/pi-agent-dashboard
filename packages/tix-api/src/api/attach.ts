/** `attach` and `fetch` through Git LFS (design D12). */
import { createHash } from "node:crypto";
import { basename, extname, isAbsolute } from "node:path";
import { type AttachmentRow, MAX_POINTER_BYTES, parseAttachments, parseLfsPointer } from "../format/attachments.js";
import { parseFrontmatter } from "../format/frontmatter.js";
import { sanitizeFileName } from "../format/helpers.js";
import { diag } from "../format/rules.js";
import { asIo, cancelled, invalid, TicketError, usage } from "./errors.js";
import { rowsOf } from "./folder.js";
import { checkItemId, checkKey, checkName, checkOptions, checkText, checkUrl } from "./guards.js";
import { retryBusy } from "./lock.js";
import { gitFailure, type Operation } from "./operation.js";
import { attachmentOf } from "./read.js";
import { newId } from "./render.js";
import type { AttachOptions, AttachResult, FetchResult } from "./types.js";
import { type Transaction, write } from "./write.js";

const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".log": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".html": "text/html",
  ".xml": "application/xml",
  ".json": "application/json",
  ".yaml": "application/yaml",
  ".yml": "application/yaml",
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".mp4": "video/mp4",
};

const typeOf = (name: string): string => TYPES[extname(name).toLowerCase()] ?? "application/octet-stream";

const REPO_REFERENCE = /^repo:([^\s@|]+)@[0-9a-f]{7,40}$/;
/** An own row, or one the Jira import wrote (`<number>`). */
const STORED_NAME = /^[A-Za-z0-9._-]+$/;

const INSTALL = "run `git lfs install`";

type NewRow = Omit<AttachmentRow, "raw" | "line" | "stored" | "instant">;

export async function attach(op: Operation, key: string, source: string, options: AttachOptions = {}): Promise<AttachResult> {
  checkKey(key);
  checkOptions(options, ["type"], "attach");
  const from = checkText(source, "the source");
  const type = options.type === undefined ? undefined : checkName(options.type, "`type`");
  if (/^[a-z][a-z0-9+.-]+:/i.test(from) && !isAbsolute(from)) return attachReference(op, key, from, type);
  return attachFile(op, key, from, type);
}

const randomId = (op: Operation): string => `a-${newId(op.seams, () => false)}`;

/** The result of a row that was written. */
async function finish(tx: Transaction, key: string, id: string): Promise<AttachResult> {
  await tx.commit();
  const row = rowsOf(tx.folder(key).render()).find((r) => r.id === id) as AttachmentRow;
  return { attachment: attachmentOf(row), ticket: tx.summary(key), warnings: tx.op.warnings };
}

async function attachReference(op: Operation, key: string, location: string, type: string | undefined): Promise<AttachResult> {
  let file: string;
  if (location.startsWith("repo:")) {
    const path = REPO_REFERENCE.exec(location)?.[1];
    if (path === undefined || path.split("/").includes("..")) throw usage(`${JSON.stringify(location)} is no \`repo:<path>@<sha>\` reference`);
    file = basename(path);
  } else {
    const { pathname, host } = new URL(checkUrl(location, "the source"));
    file = basename(pathname) || host;
  }
  return write(op, async (tx) => {
    const folder = tx.folder(key);
    const id = `a-${newId(op.seams, (candidate) => folder.hasAttachment(`a-${candidate}`))}`;
    folder.addAttachment({ id, file, location, type: type ?? typeOf(file), sha256: "", author: tx.writer.person });
    return finish(tx, key, id);
  });
}

async function attachFile(op: Operation, key: string, from: string, type: string | undefined): Promise<AttachResult> {
  if (!isAbsolute(from)) throw usage(`the file must be an absolute path, \`repo:<path>@<sha>\` or an \`https:\` URL, not ${JSON.stringify(from)}`);
  const file = basename(from);
  const { fs } = op.seams;
  const found = fs.stat(from);
  if (!found) throw new TicketError("not-found", `there is no file ${from}`, { path: from });
  if (found.type !== "file") throw usage(`${from} is no regular file`);
  if (!op.hasTicket(key)) throw new TicketError("unknown-key", `there is no ticket ${key}`, { key });
  const id = randomId(op);
  const directory = `tickets/${key}/attachments`;
  const path = `${directory}/${id}-${sanitizeFileName(file)}`;
  const temporary = `${directory}/.${basename(path)}.tix-tmp`;
  if (op.isGit) await checkLfs(op, path);

  let madeDirectory = false;
  let copied = false;
  /** Leave no trace of an attachment that was not recorded. */
  const discard = (): void => {
    if (copied && fs.stat(op.path(temporary))) fs.unlink(op.path(temporary));
    if (madeDirectory && fs.stat(op.path(directory)) && fs.list(op.path(directory)).length === 0) fs.removeDirectory(op.path(directory));
  };
  let result: AttachResult;
  let row: NewRow;
  try {
    if (!op.entry(directory)) {
      fs.makeDirectory(op.path(directory));
      madeDirectory = true;
    }
    copied = true;
    const { sha256, size } = await fs.copy(from, op.path(temporary), op.abortSignal).catch((error: unknown) => {
      if (op.abortSignal?.aborted) throw cancelled();
      throw asIo(error, `copying ${from}`);
    });
    result = await write(op, async (tx) => {
      const folder = tx.folder(key);
      if (op.entry(path)) throw new TicketError("exists", `${path} exists; an attachment is never overwritten`, { path });
      row = { id, file, location: `attachments/${basename(path)}`, size: BigInt(size), type: type ?? typeOf(file), sha256, author: tx.writer.person };
      if (folder.hasAttachment(id)) throw new TicketError("exists", `${key} has an attachment ${id} already`, { id });
      folder.addAttachment(row);
      folder.render();
      op.checkpoint();
      op.writing = true;
      try {
        await retryBusy(op.seams, () => fs.rename(op.path(temporary), op.path(path)));
        return await finish(tx, key, id);
      } catch (error) {
        if (fs.stat(op.path(path))) fs.unlink(op.path(path));
        throw asIo(error, `storing ${path}`);
      }
    });
  } catch (error) {
    discard();
    throw error;
  }
  if (op.isGit) await stage(op, path, result.attachment.sha256);
  return result;
}

/** Everything git-lfs needs, before anything is written. */
async function checkLfs(op: Operation, path: string): Promise<void> {
  await requireLfs(op);
  const [, , filter] = await op.gitList(["check-attr", "-z", "filter", "--", path]);
  if (filter !== "lfs") {
    throw new TicketError("external-tool", `.gitattributes does not track ${path} with \`filter=lfs\`; run \`tix init\` for the entry and ${INSTALL}`, { path });
  }
  const configured = (await op.gitValue(["config", "--get", "filter.lfs.clean"])) || (await op.gitValue(["config", "--get", "filter.lfs.process"]));
  if (!configured) throw new TicketError("external-tool", `the Git LFS filter is not configured; ${INSTALL}`);

  // A hint only: a hook manager may call git-lfs in a way this does not see.
  const hook = await op.gitValue(["rev-parse", "--git-path", "hooks/pre-push"]);
  const hookPath = hook === undefined ? undefined : isAbsolute(hook) ? hook : op.path(hook);
  const text = hookPath && op.seams.fs.stat(hookPath)?.type === "file" ? op.seams.fs.read(hookPath).toString("utf8") : "";
  if (/git[ -]lfs pre-push/.test(text)) return;
  const custom = await op.gitValue(["config", "--get", "core.hooksPath"]);
  const remedy = custom ? `add \`git lfs pre-push "$@"\` to the \`pre-push\` hook in \`core.hooksPath\` (${custom}), as \`git lfs install\` would` : INSTALL;
  op.warn({ code: "lfs-hook-missing", message: `no \`git lfs pre-push\` hook was found, so a push would send pointers without their files; ${remedy}` });
}

async function requireLfs(op: Operation): Promise<void> {
  const { code } = await op.git(["lfs", "version"]);
  if (code !== 0) throw new TicketError("external-tool", "git-lfs is not installed; it stores and fetches attachments", { tool: "git-lfs" });
}

/** Stage the file, and make sure git holds its pointer and not its bytes. Runs without the lock and without a time limit. */
async function stage(op: Operation, path: string, sha256: string): Promise<void> {
  // The name comes from the caller's file, so a rule such as `*.log` may cover it. The place is ours, so it is no reason
  // to leave the file out.
  const ignored = (await op.git(["check-ignore", "--quiet", "--", path])).code === 0;
  const args = ["add", ...(ignored ? ["-f"] : []), "--", path];
  const retry = `git ${args.join(" ")}`;
  const details: Record<string, unknown> = { location: path, retry };
  const added = await op.git(args);
  if (added.code !== 0) {
    throw new TicketError("external-tool", `${path} is stored and recorded, but \`${retry}\` failed: ${added.stderr.trim()}`, details);
  }
  const size = Number(await op.gitValue(["cat-file", "-s", `:${path}`]));
  const blob = size <= MAX_POINTER_BYTES ? await op.git(["cat-file", "blob", `:${path}`]) : undefined;
  const pointer = blob?.code === 0 ? parseLfsPointer(blob.stdout.toString("utf8")) : undefined;
  if (pointer?.oid === sha256) return;
  // The file is new, so dropping its entry is the whole undo. Raw bytes must never be committed.
  const unstaged = await op.git(["rm", "--cached", "--quiet", "--force", "--", path]);
  const undo = `git restore --staged ${path}`;
  const message = `git staged the content of ${path} instead of a Git LFS pointer; ${INSTALL}, then \`${retry}\``;
  if (unstaged.code === 0) throw new TicketError("external-tool", message, details);
  throw new TicketError("external-tool", `${message}. It is still staged: first \`${undo}\``, { ...details, unstage: undo });
}

// ── fetch ────────────────────────────────────────────────────────────────────

/** The row of an attachment. A malformed one is refused by name. */
function rowOf(op: Operation, key: string, id: string): AttachmentRow {
  const file = `tickets/${key}/attachments.md`;
  const text = op.readText(file);
  const { body, bodyLine } = parseFrontmatter(text ?? "", file);
  const { rows, diagnostics } = parseAttachments(body, bodyLine, file);
  const row = rows.find((r) => r.id === id);
  if (row) return row;
  const bad = diagnostics.filter((d) => d.message.startsWith(`attachment ${id}:`));
  if (text !== undefined && bad.length > 0) throw invalid(bad);
  throw new TicketError("not-found", `${key} has no attachment ${id}`, { key, id });
}

export async function fetch(op: Operation, key: string, id: string): Promise<FetchResult> {
  checkKey(key);
  checkItemId(id);
  if (!op.isGit) throw usage("fetch needs git; the tree was opened in tree mode");
  if (!op.hasTicket(key)) throw new TicketError("unknown-key", `there is no ticket ${key}`, { key });
  const row = rowOf(op, key, id);
  if (!row.stored) throw usage(`attachment ${id} is a reference to ${row.location}; there is no file to fetch`);
  const name = row.location.slice("attachments/".length);
  // The core checked it against the file name; this is what reaches `--include`.
  if (!STORED_NAME.test(name)) throw invalid([diag("attachment-location", `tickets/${key}/attachments.md`, `attachment ${id}: the location ${row.location} is no plain file name`, { line: row.line })]);
  const path = `tickets/${key}/attachments/${name}`;
  await requireLfs(op);
  // What this call puts there it also takes back; a downloaded file that was there before is not ours.
  const pulls = pointerAt(op, path) !== undefined || !op.entry(path);
  if (pulls) {
    const args = ["lfs", "pull", "--include", path, "--exclude", ""];
    const pulled = await op.git(args);
    if (pulled.code !== 0) throw gitFailure(args, pulled);
    op.forgetCheckedPaths();
    if (pointerAt(op, path)) throw new TicketError("external-tool", `git-lfs did not download ${path}${pulled.stderr ? `: ${pulled.stderr.trim()}` : ""}`, { path });
  }
  const { sha256, size } = hashOf(op, path);
  if (sha256 !== row.sha256) {
    if (pulls) await restorePointer(op, path);
    const message = `${path} has the sha256 ${sha256}, but its row in attachments.md says ${row.sha256}; git-lfs checks the content, so the row is probably wrong`;
    throw invalid([diag("attachment-pointer-mismatch", `tickets/${key}/attachments.md`, message, { line: row.line })], message);
  }
  return { key, id, path, sha256, size, warnings: op.warnings };
}

function pointerAt(op: Operation, path: string) {
  const stat = op.entry(path);
  if (stat?.type !== "file" || stat.size > MAX_POINTER_BYTES) return undefined;
  return parseLfsPointer(op.seams.fs.read(op.path(path)).toString("utf8"));
}

function hashOf(op: Operation, path: string): { sha256: string; size: number } {
  if (op.entry(path)?.type !== "file") throw new TicketError("not-found", `${path} does not exist, not even as a pointer`, { path });
  const hash = createHash("sha256");
  let size = 0;
  for (const chunk of op.seams.fs.chunks(op.path(path))) {
    hash.update(chunk);
    size += chunk.length;
  }
  return { sha256: hash.digest("hex"), size };
}

/** Put the pointer back that `fetch` replaced, from the index, else from `HEAD`. */
async function restorePointer(op: Operation, path: string): Promise<void> {
  for (const revision of [`:0:${path}`, `HEAD:${path}`]) {
    const blob = await op.git(["cat-file", "blob", revision]);
    if (blob.code !== 0) continue;
    op.seams.fs.write(op.path(path), blob.stdout);
    return;
  }
}
