/** The core's checks over a merged tree, told apart into conflicts, warnings and follow-ups (design D8, "Core checks and classification"). */
import { CONFIG_FILE } from "../format/config-check.js";
import { foldWith, parseEvents } from "../format/events.js";
import { compareKeys } from "../format/helpers.js";
import type { Diagnostic } from "../format/rules.js";
import type { TreeRef } from "../format/source.js";
import { checkTree } from "../format/tree.js";
import type { Rules } from "./repo.js";
import type { FollowUp, ResolveConflict, TicketWarningOrDiagnostic } from "./types.js";

/** What the classification needs to know about a merged folder. */
export interface MergedFolder {
  key: string;
  files: Record<string, string | null>;
  /** Ids of the events only the branch has. */
  branchEventIds: ReadonlySet<string>;
  /** Static fields both sides changed differently. */
  fieldConflicts: ResolveConflict[];
}

interface Input {
  folders: ReadonlyMap<string, MergedFolder>;
  merged: TreeRef;
  defaultTree: TreeRef;
  rules: Rules;
  unionConflicts: readonly ResolveConflict[];
}

export interface Classified {
  conflicts: ResolveConflict[];
  warnings: TicketWarningOrDiagnostic[];
  followUps: FollowUp[];
}

/** Whether an import may land is judged by `validate --base`, not by a merge. */
const NOT_JUDGED = new Set(["import-not-allowed"]);

const keyOf = (file: string): string => {
  const [, first, second] = file.split("/");
  return second === undefined || first === ".schema" ? file : first;
};

const identity = (d: Diagnostic): string => `${d.rule}\0${keyOf(d.file)}\0${d.eventId ?? d.message}`;

export function classify({ folders, merged, defaultTree, rules, unionConflicts }: Input): Classified {
  const inScope = (d: Diagnostic): boolean => !NOT_JUDGED.has(d.rule) && (folders.has(d.file.split("/")[1]) || keyOf(d.file) === d.file);
  const own = new Set(checkTree(defaultTree.adapter, defaultTree.trackedFiles).filter(inScope).map(identity));
  const found = checkTree(merged.adapter, merged.trackedFiles, { base: defaultTree }).filter(inScope);

  const conflicts: ResolveConflict[] = [...unionConflicts];
  const warnings: TicketWarningOrDiagnostic[] = [];
  const followUps = new Map<string, FollowUp>();
  for (const d of found) {
    const key = keyOf(d.file);
    const causedByBranch = !own.has(identity(d)) || (d.eventId !== undefined && d.rule !== "relation-asymmetric" && folders.get(key)?.branchEventIds.has(d.eventId) === true);
    const { eventId, ...rest } = d;
    // An asymmetric pair concerns both folders, whichever event the core found it by.
    const diagnostic: Diagnostic = d.rule === "relation-asymmetric" || eventId === undefined ? rest : d;
    if (d.severity === "warning" || !causedByBranch) {
      warnings.push({ ...diagnostic, key });
      continue;
    }
    const remedies = remediesOf(d, folders.get(key), rules);
    if (remedies.length === 0) {
      const { rule, message, file } = diagnostic;
      conflicts.push({ rule, key, file, ...(diagnostic.eventId === undefined ? {} : { eventId: diagnostic.eventId }), message: `${message}${hintOf(d, key)}` });
      continue;
    }
    warnings.push({ ...diagnostic, key });
    for (const remedy of remedies) followUps.set(remedy.value, remedy);
  }
  return { conflicts, warnings, followUps: [...followUps.values()] };
}

function hintOf({ rule, eventId }: Diagnostic, key: string): string {
  if (rule === "event-id-collision") return `; or run resolve with \`--reid ${key} ${eventId}\``;
  if (rule === "move-from-stale") return `; drop the event with \`--drop-event ${key} ${eventId}\` and redo the move after the merge`;
  if (rule === "relation-asymmetric") return "; drop the branch's events of both halves with `--drop-event` and redo the link after the merge";
  return "";
}

/**
 * What a person or agent must decide after the merge: values that were right on the branch and are retired, retyped or
 * missing under the merged rules (spec "Resolve judgement follow-ups"). None for anything else.
 */
function remediesOf({ rule, file, message }: Diagnostic, folder: MergedFolder | undefined, rules: Rules): FollowUp[] {
  if (!folder || file === CONFIG_FILE) return [];
  const { key } = folder;
  const command = (value: string, why: string): FollowUp => ({ kind: "command", value, key, message: why });
  const field = /^`([a-z_][a-z0-9_]*)(?::[^`]*)?`/.exec(message)?.[1];
  if (file.endsWith("/ticket.md")) {
    if (rule === "schema-missing-key" && field) return [command(`tix edit ${key} --set ${field}=`, `${key} lacks the required key \`${field}\``)];
    if (rule === "schema-value" && field) return [command(`tix edit ${key} --set ${field}=`, `${key}: ${message}`)];
    if (rule !== "name-retired") return [];
    const { roles } = rules.model;
    if (field === roles.type) return [command(`tix edit ${key} --type `, `${key}: ${message}`)];
    if (field === roles.priority) return [command(`tix edit ${key} --priority `, `${key}: ${message}`)];
  }
  if (rule !== "name-retired") return [];
  const { model } = rules;
  const fold = foldWith(parseEvents(folder.files["events.jsonl"] ?? "").events, model);
  if (file.endsWith("/relations.md")) {
    return fold.relations
      .filter(({ rel }) => model.directions.resolve(rel)?.entry.retired)
      .map(({ rel, key: target }) => {
        // Both folders report the pair; its lower key names it once.
        const inverse = model.directions.resolve(rel)?.entry.inverse as string;
        const [a, direction, b] = model.isLocal(target) && compareKeys(target, key) < 0 ? [target, inverse, key] : [key, rel, target];
        return command(`tix unlink ${a} --rel ${direction} ${b}`, `the relation \`${direction}\` is retired`);
      });
  }
  if (model.states.resolve(fold.status)?.entry.retired) return [command(`tix move ${key} ${model.initial}`, `${key} is in the retired state \`${fold.status}\``)];
  return [command(`tix move ${key} ${fold.status} --resolution `, `the resolution \`${fold.resolution}\` of ${key} is retired`)];
}
