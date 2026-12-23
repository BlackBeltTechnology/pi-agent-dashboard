/** `edit`: static fields, repo-defined fields and the parent (design D11, A4). */
import type { Role } from "../format/config.js";
import { sortedUnique } from "../format/config.js";
import { SET_ROLES } from "../format/derive.js";
import { foldWith, parseEvents } from "../format/events.js";
import { type FmValue, type Frontmatter, normalizeItem, normalizeString, parseFrontmatter } from "../format/frontmatter.js";
import { compareCodeUnits, nfc } from "../format/helpers.js";
import { bundledSchema, coreKeys } from "../format/schemas.js";
import { issuesOf } from "../format/validate.js";
import { warnUnknownModules } from "./create.js";
import { TicketError, usage } from "./errors.js";
import type { TicketFolder } from "./folder.js";
import { derivedKeys } from "./folder.js";
import { checkBody, checkKey, checkName, checkNames, checkOptions, checkText } from "./guards.js";
import type { Operation } from "./operation.js";
import { revisionOf } from "./read.js";
import { descriptionOf, trimBlankLines } from "./render.js";
import { activeEntry, type Rules } from "./repo.js";
import type { EditChanges, EditOptions, FieldValue, TicketResult } from "./types.js";
import { type Transaction, write } from "./write.js";

const LISTS = {
  components: ["components", "Components"],
  modules: ["referenced_modules", "Modules"],
  labels: ["labels", "Labels"],
  fixVersions: ["fix_versions", "FixVersions"],
} as const satisfies Record<string, readonly [Role, string]>;

const CHANGES = [
  ...["title", "type", "priority", "rank", "parent", "description", "set", "unset"],
  ...Object.entries(LISTS).flatMap(([name, [, suffix]]) => [name, `add${suffix}`, `remove${suffix}`]),
];


export async function edit(op: Operation, key: string, changes: EditChanges, options: EditOptions = {}): Promise<TicketResult> {
  checkKey(key);
  checkOptions(changes, CHANGES, "edit");
  checkOptions(options, ["expect"], "edit");
  if (Object.values(changes).every((v) => v === undefined)) throw usage("edit needs at least one change");
  // Any key name may be given here; which ones the repo has is checked against its schema.
  if (changes.set !== undefined) checkOptions(changes.set, Object.keys(changes.set ?? {}), "`set`");
  const { expect } = options;
  if (expect !== undefined && !/^[0-9a-f]{64}$/.test(String(expect))) throw usage("`expect` must be the `revision` of a `show` result");
  const parent = changes.parent === undefined ? undefined : changes.parent === null || changes.parent === "" ? "" : checkKey(changes.parent);
  const description = changes.description === undefined ? undefined : checkBody(changes.description, "the description");

  return write(op, async (tx) => {
    const { rules } = tx;
    const folder = tx.folder(key);
    if (expect !== undefined && expect !== revisionOf(folder.before, rules)) {
      throw new TicketError("stale", `${key} changed since it was read`, { key });
    }
    const values = fieldChanges(op, rules, folder.data, changes);
    const removed = removals(op, tx, folder, changes.unset ?? []);
    for (const name of removed) if (values.has(name)) throw usage(`\`${name}\` is both set and unset`);
    refuseBesideFormer(rules, folder, values, removed);
    checkTypes(rules, folder, values);

    const changed: string[] = [];
    for (const [name, value] of values) {
      if (sameValue(folder.data[name], value)) continue;
      folder.set(name, value);
      changed.push(name);
    }
    for (const name of removed) {
      folder.unset(name);
      changed.push(name);
    }
    if (description !== undefined) {
      const before = descriptionOf(parseFrontmatter(folder.before["ticket.md"] ?? "").body);
      if (trimBlankLines(description) !== before) {
        folder.setDescription(description);
        changed.push("description");
      }
    }
    if (changed.length > 0) tx.addEvent(folder, { op: "edit", fields: changed.sort(compareCodeUnits) });
    if (parent !== undefined) reparent(tx, folder, parent);
    await tx.commit();
    return { ticket: tx.summary(key), warnings: op.warnings };
  });
}

// ── fields ───────────────────────────────────────────────────────────────────

const normalize = (value: FmValue): FmValue =>
  Array.isArray(value)
    ? value.map((v) => (typeof v === "string" ? normalizeItem(nfc(v)) : v)).filter((v) => v !== "")
    : typeof value === "string"
      ? normalizeString(nfc(value)) || null
      : value;

const sameValue = (a: FmValue | undefined, b: FmValue): boolean => a !== undefined && JSON.stringify(a === "" ? null : a) === JSON.stringify(b);

/** The new value of every key the caller names, by key of the repo's `ticket.json`. */
function fieldChanges(op: Operation, rules: Rules, data: Frontmatter, changes: EditChanges): Map<string, FmValue> {
  const { model, views } = rules;
  const { ticket } = views;
  const values = new Map<string, FmValue>();
  const keyOf = (role: Role): string => {
    const name = model.roles[role];
    if (!ticket.trusted || Object.hasOwn(ticket.properties, name)) return name;
    const renamed = ticket.former.get(name);
    throw usage(`this repo's ticket.json has no key \`${name}\`; use ${renamed ? `\`--set ${renamed}=…\`` : "`--set <key>=…` for the key it has"}`, { field: name });
  };
  const put = (name: string, value: FmValue): void => {
    if (values.has(name)) throw usage(`\`${name}\` is given twice`);
    const isSet = SET_ROLES.some((role) => model.roles[role] === name);
    const normal = normalize(value);
    values.set(name, isSet && Array.isArray(normal) && normal.every((v) => typeof v === "string") ? sortedUnique(normal as string[]) : normal);
  };

  if (changes.title !== undefined) put("title", checkName(changes.title, "the title"));
  if (changes.type !== undefined) put(keyOf("type"), activeEntry(model.types, checkName(changes.type, "the type"), "type").name);
  if (changes.priority !== undefined) {
    const name = checkText(changes.priority, "the priority").trim();
    put(keyOf("priority"), name === "" ? null : activeEntry(model.priorities, name, "priority").name);
  }
  if (changes.rank !== undefined) {
    const { rank } = changes;
    if (rank !== null && (!Number.isSafeInteger(rank) || (rank as number) < 0)) throw usage(`the rank must be an integer from 0 to ${Number.MAX_SAFE_INTEGER}, not ${String(rank)}`);
    put(keyOf("rank"), rank);
  }
  for (const [name, [role, suffix]] of Object.entries(LISTS)) {
    const given = changes as Record<string, readonly string[] | undefined>;
    const [replace, add, remove] = [given[name], given[`add${suffix}`], given[`remove${suffix}`]];
    if (replace === undefined && add === undefined && remove === undefined) continue;
    if (replace !== undefined && (add !== undefined || remove !== undefined)) throw usage(`\`${name}\` replaces the list; it does not go with \`add${suffix}\` or \`remove${suffix}\``);
    const key = keyOf(role);
    if (replace !== undefined) put(key, checkNames(replace, `\`${name}\``));
    else {
      const gone = new Set(checkNames(remove ?? [], `\`remove${suffix}\``));
      const current = data[key];
      put(key, [...(Array.isArray(current) ? current : []), ...checkNames(add ?? [], `\`add${suffix}\``)].filter((v) => !gone.has(String(v))));
    }
    if (role === "referenced_modules") warnUnknownModules(op, rules, checkNames([...(replace ?? []), ...(add ?? [])], `\`${name}\``));
  }
  for (const [name, value] of Object.entries(changes.set ?? {})) put(name, repoField(rules, name, value));
  return values;
}

/** Static keys a repo owns: every property of `ticket.json` that the core neither fixes nor derives. */
function checkRepoKey(rules: Rules, name: string): void {
  const { ticket } = rules.views;
  if (derivedKeys(rules).has(name)) throw usage(`\`${name}\` is derived from the ticket's events`, { field: name });
  if (name === "title") throw usage("change the title with `title`", { field: name });
  if (coreKeys("ticket").includes(name)) throw usage(`\`${name}\` is fixed by the format`, { field: name });
  if (!Object.hasOwn(ticket.properties, name)) throw usage(`\`${name}\` is no key of this repo's ticket.json`, { field: name });
}

function repoField(rules: Rules, name: string, value: FieldValue): FmValue {
  checkRepoKey(rules, name);
  const { model } = rules;
  const scalar = (v: unknown): string | number | boolean => {
    if (typeof v === "string") return checkText(v, `\`${name}\``);
    if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return v;
    throw usage(`\`${name}\` takes a scalar or a list of scalars`, { field: name });
  };
  const checked: FmValue = Array.isArray(value) ? value.map(scalar) : scalar(value);
  if (typeof checked === "string" && checked !== "") {
    if (name === model.roles.type) return activeEntry(model.types, checked, "type").name;
    if (name === model.roles.priority) return activeEntry(model.priorities, checked, "priority").name;
    if (name === model.roles.reporter && checked.includes("@")) throw usage(`\`${name}\` holds an email address; use the display name`, { field: name });
  }
  return checked;
}

/** Keys to remove that the ticket holds. An absent one is a warning. A former name of a key may be named here only. */
function removals(op: Operation, tx: Transaction, folder: TicketFolder, unset: unknown): string[] {
  const { rules } = tx;
  return [...new Set(checkNames(unset, "`unset`"))].filter((name) => {
    if (!rules.views.ticket.former.has(name)) checkRepoKey(rules, name);
    if (Object.hasOwn(folder.data, name)) return true;
    op.warn({ code: "field-missing", message: "key doesn't exist", key: folder.key, field: name });
    return false;
  });
}

/** Setting a key whose former name the ticket still holds would leave both (format `name-former-duplicate`). */
function refuseBesideFormer(rules: Rules, folder: TicketFolder, values: ReadonlyMap<string, FmValue>, removed: readonly string[]): void {
  for (const [old, name] of rules.views.ticket.former) {
    if (!values.has(name) || !Object.hasOwn(folder.data, old) || removed.includes(old)) continue;
    throw usage(`${folder.key} still holds \`${old}\`, the former name of \`${name}\`; use \`--set ${name}=… --unset ${old}\``, { field: old });
  }
}

/** Every new value fits the type its key has in the repo schema. */
function checkTypes(rules: Rules, folder: TicketFolder, values: ReadonlyMap<string, FmValue>): void {
  const view = rules.views.ticket.trusted ? rules.views.ticket : { ...rules.views.ticket, schema: bundledSchema("ticket") };
  const issue = issuesOf(view, { ...folder.data, ...Object.fromEntries(values) }).find((i) => values.has(i.path[0]));
  if (issue) throw usage(`\`${issue.path.join(".")}\` ${issue.message}`, { field: issue.path[0] });
}

// ── parent ───────────────────────────────────────────────────────────────────

/** Write the `parent` / `child` events on the child, the old parent and the new one. */
function reparent(tx: Transaction, folder: TicketFolder, parent: string): void {
  const { op } = tx;
  const { key } = folder;
  const old = folder.fold.parent;
  if (parent === "" && old === "") return;
  if (parent === key) throw usage(`${key} cannot be its own parent`);
  if (parent === old) throw usage(`${parent} is the parent of ${key} already`);
  if (parent !== "" && !op.hasTicket(parent)) throw new TicketError("unknown-key", `there is no ticket ${parent}`, { key: parent });
  if (parent !== "") refuseCycle(tx, key, parent);
  if (old !== "") {
    tx.addEvent(folder, { op: "unlink", rel: "parent", key: old });
    if (tx.rules.model.isLocal(old) && op.hasTicket(old) && tx.folder(old).hasRelation("child", key)) {
      tx.addEvent(tx.folder(old), { op: "unlink", rel: "child", key });
    }
  }
  if (parent === "") return;
  tx.addEvent(folder, { op: "link", rel: "parent", key: parent });
  if (!tx.folder(parent).hasRelation("child", key)) tx.addEvent(tx.folder(parent), { op: "link", rel: "child", key });
}

/** Follow the parents upwards. A loop that does not hold `key` was left by a merge and is not this edit's concern. */
function refuseCycle({ op, rules }: Transaction, key: string, parent: string): void {
  const seen = new Set<string>();
  for (let at = parent; at !== "" && !seen.has(at) && rules.model.isLocal(at) && op.hasTicket(at); ) {
    if (at === key) throw usage(`${parent} is below ${key}, so it cannot become its parent`);
    seen.add(at);
    const events = op.readText(`tickets/${at}/events.jsonl`) ?? "";
    at = foldWith(parseEvents(events).events, rules.model).parent;
  }
}
