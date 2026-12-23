/** Former names of keys and values in current files (spec "Applying former names", "Resolve across renames"). */
import { ROLES } from "../format/config.js";
import type { FmValue, Frontmatter } from "../format/frontmatter.js";
import type { SchemaView } from "../format/validate.js";
import type { Rules } from "./repo.js";

/** Keys whose rename waits for a confirmation: a role is still bound to the old name (format "Key roles"). */
export function unconfirmedKeys({ model: { roles }, views: { ticket } }: Rules): Map<string, string> {
  const pending = new Map<string, string>();
  for (const role of ROLES) {
    const key = roles[role];
    const renamed = Object.hasOwn(ticket.properties, key) ? undefined : ticket.former.get(key);
    if (renamed !== undefined) pending.set(role, renamed);
  }
  return pending;
}

/** Rename former keys, unless the file holds the current one too. Returns whether anything changed. */
export function renameKeys(data: Frontmatter, view: SchemaView, except: ReadonlySet<string>): boolean {
  let changed = false;
  for (const [old, name] of view.former) {
    if (!Object.hasOwn(data, old) || Object.hasOwn(data, name) || except.has(old)) continue;
    data[name] = data[old];
    delete data[old];
    changed = true;
  }
  return changed;
}

/** Keys that wait for a confirmation, by the name the files still carry. */
export function blockedKeys(rules: Rules): Set<string> {
  return new Set([...unconfirmedKeys(rules).keys()].map((role) => rules.model.roles[role as keyof typeof rules.model.roles]));
}

/** Replace a former value of `type` or `priority` by its entry's name. A retired entry's is left to a human. */
export function renameValues(data: Frontmatter, { model }: Rules): boolean {
  let changed = false;
  for (const [role, names] of [
    ["type", model.types],
    ["priority", model.priorities],
  ] as const) {
    const key = model.roles[role];
    const value: FmValue | undefined = data[key];
    if (typeof value !== "string") continue;
    const found = names.resolve(value);
    if (!found?.former || found.entry.retired) continue;
    data[key] = found.entry.name;
    changed = true;
  }
  return changed;
}
