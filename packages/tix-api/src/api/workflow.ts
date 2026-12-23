/** `move`, `claim`, `release` and `next` (design D10). */
import { stateRank } from "../format/config.js";
import { comparable } from "../format/frontmatter.js";
import { compareKeys } from "../format/helpers.js";
import { TicketError, usage } from "./errors.js";
import type { TicketFolder } from "./folder.js";
import { checkBody, checkKey, checkName, checkOptions } from "./guards.js";
import { canonicalPerson, peopleOf } from "./identity.js";
import { addLink } from "./links.js";
import type { Operation } from "./operation.js";
import { readStates } from "./read.js";
import { Registry } from "./registry.js";
import { activeEntry, type Rules, workflowState } from "./repo.js";
import type { ClaimOptions, MoveOptions, NextOptions, NextResult, ReleaseOptions, TicketResult } from "./types.js";
import { type Transaction, write } from "./write.js";

const isBackward = ({ config }: Rules, from: string, to: string): boolean => (stateRank(config, to) ?? 0) < (stateRank(config, from) ?? 0);

/** Fixed names, not resolved through `formerly` (spec "Duplicate moves"). */
const DUPLICATE_STATE = "duplicate";
const DUPLICATE_RELATION = "duplicates";

const result = (tx: Transaction, key: string): TicketResult => ({ ticket: tx.summary(key), warnings: tx.op.warnings });

export async function move(op: Operation, key: string, status: string, options: MoveOptions = {}): Promise<TicketResult> {
  checkKey(key);
  checkOptions(options, ["reason", "resolution", "of"], "move");
  const target = checkName(status, "the status");
  const of = options.of === undefined ? undefined : checkKey(options.of);
  const reason = checkBody(options.reason ?? "", "the reason").trim();
  const wanted = options.resolution === undefined ? undefined : checkName(options.resolution, "the resolution");
  if (of !== undefined && target !== DUPLICATE_STATE) throw usage(`\`of\` needs the target \`${DUPLICATE_STATE}\``);
  return write(op, async (tx) => {
    const { rules } = tx;
    const { model } = rules;
    if (of !== undefined && !model.states.resolve(target)) throw usage(`\`of\` needs a state \`${DUPLICATE_STATE}\`, which this repo has not`);
    const to = activeEntry(model.states, target, "state").name;
    const resolution = wanted === undefined ? undefined : activeEntry(model.resolutions, wanted, "resolution").name;
    const folder = tx.folder(key);
    const from = folder.fold.status;
    const closes = model.categoryOf(to) === "done";
    const changesResolution = closes && resolution !== undefined && resolution !== folder.fold.resolution;
    if (from !== to || changesResolution) {
      if (resolution !== undefined && !closes) throw usage(`\`${to}\` closes no ticket, so it takes no resolution`);
      if (isBackward(rules, from, to)) op.warn({ code: "move-backward", key, from, to });
      tx.addEvent(folder, { op: "move", from, to, ...(resolution === undefined ? {} : { resolution }) });
      const firstDone = model.states.entries.find((e) => model.categoryOf(e.name) === "done")?.name;
      if (reason !== "") folder.addComment(tx.writer.person, reason);
      else if (closes && to !== firstDone) op.warn({ code: "reason-missing", key, to });
      if (to === DUPLICATE_STATE && of === undefined) op.warn({ code: "duplicate-target-missing", key });
    }
    if (of !== undefined) addLink(tx, folder, { rel: DUPLICATE_RELATION, key: of });
    await tx.commit();
    return result(tx, key);
  });
}

function refuseBackward({ rules, op: _ }: Transaction, folder: TicketFolder, to: string, allowed: boolean | undefined): void {
  const from = folder.fold.status;
  if (allowed === true || !isBackward(rules, from, to)) return;
  const message = `${folder.key} is in \`${from}\`; claiming it would move it back to \`${to}\``;
  throw new TicketError("move-backward", message, { key: folder.key, from, to });
}

/** The person a ticket is assigned to, by canonical name. */
const assigneeOf = (rules: Rules, assignee: string): string => comparable(canonicalPerson(peopleOf(rules), assignee) ?? assignee);

/** Refuse a ticket that belongs to another person or worktree. */
function refuseForeign(tx: Transaction, folder: TicketFolder, registry: Registry | undefined, force: boolean | undefined): void {
  if (force === true) return;
  const { key } = folder;
  const assignee = assigneeOf(tx.rules, folder.fold.assignee);
  if (assignee !== "" && assignee !== comparable(tx.writer.person)) {
    throw new TicketError("assigned-to-other", `${key} is assigned to ${assignee}`, { key, assignee });
  }
  const claim = registry?.otherClaim(key);
  if (claim) throw new TicketError("assigned-to-other", `${key} is claimed in ${claim.worktree} by ${claim.person}`, { key, assignee: claim.person, worktree: claim.worktree });
}

/** Assign to the writer and move to `workflow.start`. Returns whether anything changed. */
function start(tx: Transaction, folder: TicketFolder, to: string): boolean {
  const { person } = tx.writer;
  const { assignee, status } = folder.fold;
  if (assigneeOf(tx.rules, assignee) !== comparable(person)) tx.addEvent(folder, { op: "assign", assignee: person });
  if (status !== to) tx.addEvent(folder, { op: "move", from: status, to });
  return folder.newLines.length > 0;
}

export async function claim(op: Operation, key: string, options: ClaimOptions = {}): Promise<TicketResult> {
  checkKey(key);
  checkOptions(options, ["force", "backward"], "claim");
  return write(op, (tx) =>
    Registry.use(op, async (registry) => {
      const to = workflowState(tx.rules, "start");
      const folder = tx.folder(key);
      refuseForeign(tx, folder, registry, options.force);
      refuseBackward(tx, folder, to, options.backward);
      const foreign = registry?.otherClaim(key) !== undefined;
      if (start(tx, folder, to) || foreign) await tx.commit(() => registry?.setClaim(key, tx.writer.person) ?? (() => {}));
      return result(tx, key);
    }),
  );
}

export async function release(op: Operation, key: string, options: ReleaseOptions = {}): Promise<TicketResult> {
  checkKey(key);
  checkOptions(options, ["force"], "release");
  return write(op, (tx) =>
    Registry.use(op, async (registry) => {
      const { model } = tx.rules;
      const folder = tx.folder(key);
      refuseForeign(tx, folder, registry, options.force);
      const { status, assignee } = folder.fold;
      if (assignee !== "") {
        tx.addEvent(folder, { op: "assign", assignee: "" });
        const initial = workflowState(tx.rules, "initial");
        if (model.categoryOf(status) !== "done" && status !== initial) tx.addEvent(folder, { op: "move", from: status, to: initial });
      }
      await tx.commit(() => registry?.setClaim(key, undefined) ?? (() => {}));
      return result(tx, key);
    }),
  );
}

export async function next(op: Operation, options: NextOptions = {}): Promise<NextResult> {
  checkOptions(options, ["component", "module", "backward"], "next");
  const component = options.component === undefined ? undefined : checkName(options.component, "`component`");
  const module = options.module === undefined ? undefined : checkName(options.module, "`module`");
  return write(op, (tx) =>
    Registry.use(op, async (registry) => {
      const { rules } = tx;
      const { model } = rules;
      const to = workflowState(rules, "start");
      const ready = workflowState(rules, "ready");
      const person = comparable(tx.writer.person);
      const claimed = new Set(registry?.claims().filter((c) => c.worktree !== op.tree.root).map((c) => c.key));
      const isFree = (assignee: string) => ["", person].includes(assigneeOf(rules, assignee));

      const candidates = (await readStates(op, rules, false)).flatMap(({ key, summary }) =>
        summary &&
        model.states.currentName(summary.status) === ready &&
        isFree(summary.assignee) &&
        !claimed.has(key) &&
        (component === undefined || summary.components.includes(component)) &&
        (module === undefined || summary.modules.includes(module))
          ? [summary]
          : [],
      );
      const order = new Map(model.priorities.entries.map((p, i) => [p.name, i]));
      const priority = (name: string) => (name === "" ? Number.POSITIVE_INFINITY : (order.get(model.priorities.currentName(name)) ?? order.size));
      const rank = (n: number | null) => n ?? Number.POSITIVE_INFINITY;
      const compare = (a: number, b: number) => (a === b ? 0 : a - b);
      candidates.sort((a, b) => compare(priority(a.priority), priority(b.priority)) || compare(rank(a.rank), rank(b.rank)) || compareKeys(a.key, b.key));

      for (const { key } of candidates) {
        let folder: TicketFolder;
        try {
          folder = tx.folder(key);
        } catch (error) {
          if (!(error instanceof TicketError) || error.code !== "validation-failed") throw error;
          op.warn({ code: "ticket-unreadable", message: error.message, key, reason: error.message });
          continue;
        }
        // The list reads derived values; the events decide.
        if (folder.fold.status !== ready || !isFree(folder.fold.assignee)) continue;
        refuseBackward(tx, folder, to, options.backward);
        start(tx, folder, to);
        await tx.commit(() => registry?.setClaim(key, tx.writer.person) ?? (() => {}));
        return result(tx, key);
      }
      return { ticket: null, warnings: op.warnings };
    }),
  );
}
