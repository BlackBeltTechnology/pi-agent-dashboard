/** `link` and `unlink` (design D11, spec "Links and relations" … "Change links"). */
import { COMMIT, changePathProblem, EXTERNAL_KEY } from "../format/shapes.js";
import { TicketError, usage } from "./errors.js";
import type { TicketFolder } from "./folder.js";
import { checkKey, checkOptions, checkText, checkUrl } from "./guards.js";
import type { Operation } from "./operation.js";
import { activeEntry } from "./repo.js";
import { submodulePaths } from "./submodules.js";
import type { LinkTarget, TicketResult, UnlinkTarget } from "./types.js";
import { type Transaction, write } from "./write.js";

const CHANGE_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The one kind of target given. */
function kindOf(target: object, what: string, fields: Record<string, readonly string[]>): string {
  checkOptions(target, [...new Set(Object.values(fields).flat())], what);
  const kinds = Object.keys(fields).filter((kind) => (target as Record<string, unknown>)[kind] !== undefined);
  if (kinds.length !== 1) throw usage(`${what} takes exactly one of ${Object.keys(fields).join(", ")}`);
  checkOptions(target, fields[kinds[0]], `${what} with \`${kinds[0]}\``);
  return kinds[0];
}

const checkCommit = (commit: unknown): string => {
  if (typeof commit !== "string" || !COMMIT.test(commit)) throw usage("`commit` must be <repo>@<sha>");
  return commit;
};

function checkRelation(rel: unknown): string {
  const name = checkText(rel, "the relation");
  if (name === "parent" || name === "child") throw usage(`\`${name}\` is changed with \`edit\` and its \`parent\``);
  return name;
}

function checkTargetKey(key: unknown, own: string): string {
  if (typeof key !== "string" || !EXTERNAL_KEY.test(key)) throw usage(`${JSON.stringify(key)} is no ticket key`);
  if (key === own) throw usage(`${own} cannot be linked to itself`);
  return key;
}

function checkChange(change: unknown, path: unknown): string {
  if (typeof change !== "string" || !CHANGE_NAME.test(change)) throw usage(`${JSON.stringify(change)} is no change name`);
  if (path === undefined) return change;
  const text = checkText(path, "`path`");
  const problem = changePathProblem(text);
  if (problem) throw usage(`the change path ${text} ${problem}`);
  if (!new RegExp(`(?:^|/|/\\d{4}-\\d{2}-\\d{2}-)${change}$`).test(text)) throw usage(`${text} is no path of the change ${change}`);
  return change;
}

const missingTarget = (op: Operation, key: string, target: string): void =>
  op.warn({ code: "relation-target-missing", message: `${target} has no folder; the link stands in ${key} only`, key, target });

/** Write both sides of a relation, as far as they are missing. */
export function addLink(tx: Transaction, folder: TicketFolder, { rel, key: target, url }: { rel: string; key: string; url?: string }): void {
  const { op, rules } = tx;
  const { name, inverse } = activeEntry(rules.model.directions, rel, "relation");
  const { key } = folder;
  if (target === key) throw usage(`${key} cannot be linked to itself`);
  const recorded = folder.fold.relations.find((r) => r.rel === name && r.key === target);
  const local = rules.model.isLocal(target);
  if (local && op.hasTicket(target)) {
    const other = tx.folder(target);
    if (!recorded) tx.addEvent(folder, { op: "link", rel: name, key: target });
    if (!other.hasRelation(inverse, key)) tx.addEvent(other, { op: "link", rel: inverse, key });
    return;
  }
  if (local && recorded) return missingTarget(op, key, target);
  if (url === undefined) {
    if (local) throw new TicketError("unknown-key", `there is no ticket ${target}; give a \`url\` to link it anyway`, { key: target });
    throw usage(`${target} is not in this repo, so the link needs a \`url\``);
  }
  if (local) missingTarget(op, key, target);
  if (recorded?.url !== url) tx.addEvent(folder, { op: "link", rel: name, key: target, url });
}

const result = (tx: Transaction, key: string): TicketResult => ({ ticket: tx.summary(key), warnings: tx.op.warnings });

export async function link(op: Operation, key: string, target: LinkTarget): Promise<TicketResult> {
  checkKey(key);
  const kind = kindOf(target, "link", {
    pr: ["pr"],
    commit: ["commit", "url"],
    change: ["change", "path", "archived"],
    rel: ["rel", "key", "url"],
  });
  const t = target as Partial<Record<string, string>> & { archived?: boolean };
  let changes: string[] = [];
  let submodules: string[] = [];
  if (kind === "pr") checkUrl(t.pr, "`pr`");
  if (kind === "commit") {
    checkCommit(t.commit);
    checkUrl(t.url, "`url`");
  }
  if (kind === "rel") {
    checkRelation(t.rel);
    checkTargetKey(t.key, key);
    if (t.url !== undefined) checkUrl(t.url, "`url`");
  }
  if (kind === "change") {
    checkChange(t.change, t.path);
    if (t.archived && t.path !== undefined) throw usage("`archived` finds its paths itself; leave `path` out");
    submodules = await submodulePaths(op);
    if (!t.archived) changes = activeChanges(op, submodules, t.change as string, t.path);
  }
  return write(op, async (tx) => {
    const folder = tx.folder(key);
    const { fold } = folder;
    if (kind === "pr" && !fold.prs.includes(t.pr as string)) tx.addEvent(folder, { op: "link", pr: t.pr });
    if (kind === "commit" && !fold.commits.some((c) => c.commit === t.commit && c.url === t.url)) {
      tx.addEvent(folder, { op: "link", commit: t.commit, url: t.url });
    }
    if (kind === "rel") addLink(tx, folder, t as { rel: string; key: string; url?: string });
    if (kind === "change" && !t.archived) {
      for (const path of changes) {
        if (!fold.changes.some((c) => c.path === path)) tx.addEvent(folder, { op: "link", change: t.change, path });
      }
    }
    if (kind === "change" && t.archived) relinkArchived(tx, folder, t.change as string);
    await tx.commit();
    return result(tx, key);
  });
}

const isDirectory = (op: Operation, path: string): boolean => op.seams.fs.stat(op.path(path))?.type === "directory";

function activeChanges(op: Operation, submodules: readonly string[], change: string, path: string | undefined): string[] {
  const candidates = path === undefined ? ["", ...submodules.map((s) => `${s}/`)].map((prefix) => `${prefix}openspec/changes/${change}`) : [path];
  const found = candidates.filter((candidate) => isDirectory(op, candidate));
  if (found.length === 0) throw new TicketError("not-found", `there is no directory ${path ?? `openspec/changes/${change}, here or in a submodule`}`, { change });
  const bad = found.find((candidate) => changePathProblem(candidate));
  if (bad) throw usage(`the change path ${bad} ${changePathProblem(bad)}`);
  return found;
}

/** Point links to a change that was archived at its new directory. */
function relinkArchived(tx: Transaction, folder: TicketFolder, change: string): void {
  const { op } = tx;
  const linked = folder.fold.changes.filter((c) => c.change === change);
  if (linked.length === 0) throw new TicketError("not-found", `${folder.key} is not linked to the change ${change}`, { change });
  const active = linked.filter((c) => !/(?:^|\/)openspec\/changes\/archive\//.test(c.path) && !isDirectory(op, c.path));
  for (const { path } of active) {
    const archive = `${path.slice(0, -change.length)}archive`;
    const names = isDirectory(op, archive) ? op.seams.fs.list(op.path(archive)) : [];
    const newest = names.filter((name) => /^\d{4}-\d{2}-\d{2}-/.test(name) && name.slice(11) === change).sort().at(-1);
    if (newest === undefined) throw new TicketError("not-found", `${archive} holds no archived ${change}`, { change });
    tx.addEvent(folder, { op: "unlink", change, path });
    tx.addEvent(folder, { op: "link", change, path: `${archive}/${newest}` });
  }
}

export async function unlink(op: Operation, key: string, target: UnlinkTarget): Promise<TicketResult> {
  checkKey(key);
  const kind = kindOf(target, "unlink", { pr: ["pr"], commit: ["commit"], change: ["change", "path"], rel: ["rel", "key"] });
  const t = target as Partial<Record<string, string>>;
  if (kind === "pr") checkText(t.pr, "`pr`");
  if (kind === "commit") checkCommit(t.commit);
  if (kind === "change") checkChange(t.change, t.path);
  if (kind === "rel") {
    checkRelation(t.rel);
    checkTargetKey(t.key, key);
  }
  return write(op, async (tx) => {
    const folder = tx.folder(key);
    const { fold } = folder;
    const missing = () => new TicketError("not-found", `${key} has no such link`, { key, target: { ...target } });
    if (kind === "pr") {
      if (!fold.prs.includes(t.pr as string)) throw missing();
      tx.addEvent(folder, { op: "unlink", pr: t.pr });
    }
    if (kind === "commit") {
      const found = fold.commits.find((c) => c.commit === t.commit);
      if (!found) throw missing();
      tx.addEvent(folder, { op: "unlink", ...found });
    }
    if (kind === "change") {
      const found = fold.changes.filter((c) => c.change === t.change && (t.path === undefined || c.path === t.path));
      if (found.length === 0) throw missing();
      for (const { change, path } of found) tx.addEvent(folder, { op: "unlink", change, path });
    }
    if (kind === "rel") removeLink(tx, folder, t.rel as string, t.key as string, missing);
    await tx.commit();
    return result(tx, key);
  });
}

/** Remove the sides of a relation that exist. A retired direction is accepted here only. */
function removeLink(tx: Transaction, folder: TicketFolder, rel: string, target: string, missing: () => TicketError): void {
  const { op, rules } = tx;
  const { name, inverse } = activeEntry(rules.model.directions, rel, "relation", true);
  if (folder.hasRelation(name, target)) tx.addEvent(folder, { op: "unlink", rel: name, key: target });
  if (rules.model.isLocal(target) && op.hasTicket(target)) {
    const other = tx.folder(target);
    if (other.hasRelation(inverse, folder.key)) tx.addEvent(other, { op: "unlink", rel: inverse, key: folder.key });
    if (other.newLines.length > 0) return;
  }
  if (folder.newLines.length === 0) throw missing();
}
