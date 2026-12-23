/** `new` (spec "Ticket creation", "Creating a ticket into a done state", "Key allocation"). */
import type { Role } from "../format/config.js";
import { strings } from "../format/config.js";
import type { Frontmatter, FmValue } from "../format/frontmatter.js";
import { formatDate } from "../format/shapes.js";
import { TicketError, usage } from "./errors.js";
import { TicketFolder } from "./folder.js";
import { checkBody, checkKey, checkName, checkNames, checkOptions } from "./guards.js";
import { baseCommit, nextKey, ticketNamesOf } from "./keys.js";
import type { Operation } from "./operation.js";
import { Registry } from "./registry.js";
import { activeEntry, type Rules, workflowState } from "./repo.js";
import type { NewOptions, NewResult } from "./types.js";
import { write } from "./write.js";

const OPTIONS = ["parent", "priority", "components", "modules", "labels", "description", "base", "status", "resolution", "confirmDone"];

/** A module that `config.yaml` does not list is allowed, with a warning. */
export function warnUnknownModules(op: Operation, rules: Rules, modules: readonly string[]): void {
  const known = new Set(strings(rules.config.modules));
  for (const module of modules) {
    if (!known.has(module)) op.warn({ code: "module-unknown", message: `\`${module}\` is not in \`modules\` of config.yaml`, module });
  }
}

/** Is the role's key a property of the repo's `ticket.json`? */
export function hasRole({ views: { ticket }, model }: Rules, role: Role): boolean {
  return !ticket.trusted || Object.hasOwn(ticket.properties, model.roles[role]);
}

export async function newTicket(op: Operation, type: string, title: string, options: NewOptions = {}): Promise<NewResult> {
  checkOptions(options, OPTIONS, "new");
  const typeName = checkName(type, "the type");
  const titleText = checkName(title, "the title");
  const parent = options.parent === undefined || options.parent === "" ? undefined : checkKey(options.parent);
  const priority = options.priority === undefined ? undefined : checkName(options.priority, "the priority");
  const lists = {
    components: checkNames(options.components ?? [], "`components`"),
    referenced_modules: checkNames(options.modules ?? [], "`modules`"),
    labels: checkNames(options.labels ?? [], "`labels`"),
  };
  const description = checkBody(options.description ?? "", "the description");
  if (!op.isGit && options.base !== undefined) throw usage("a base ref needs git; the tree was opened in tree mode");
  if (options.resolution !== undefined && options.status === undefined) throw usage("`resolution` needs `status`");

  const baseNames = await namesOnBase(op, options.base);
  return write(op, (tx) =>
    Registry.use(op, async (registry) => {
      const { rules, writer } = tx;
      const { model } = rules;
      const { roles } = model;
      const values: [Role, FmValue][] = [
        ["type", activeEntry(model.types, typeName, "type").name],
        ["priority", priority === undefined ? null : activeEntry(model.priorities, priority, "priority").name],
        ["components", lists.components],
        ["referenced_modules", lists.referenced_modules],
        ["labels", lists.labels],
        ["tags", []],
        ["fix_versions", []],
        ["rank", null],
        ["reporter", writer.person],
      ];
      const initial = workflowState(rules, "initial");
      const done = doneState(rules, options);
      if (parent && !op.hasTicket(parent)) throw new TicketError("unknown-key", `there is no ticket ${parent}`, { key: parent });
      warnUnknownModules(op, rules, lists.referenced_modules);

      const key = nextKey(op, String(rules.config.prefix), baseNames, registry);
      const data: Frontmatter = { schema: "ticket", key, title: titleText };
      for (const [role, value] of values) {
        const given = Array.isArray(value) ? value.length > 0 : role === "priority" && value !== null;
        if (hasRole(rules, role)) data[roles[role]] = value;
        else if (given) throw usage(`this repo's ticket.json has no key for \`${role}\``);
      }
      data.created = formatDate(op.seams.clock.now());
      const folder = tx.add(TicketFolder.create(op, rules, key, data));
      folder.setDescription(description);
      tx.addEvent(folder, { op: "create", status: initial });
      if (done) tx.addEvent(folder, { op: "move", from: initial, to: done.state, ...(done.resolution ? { resolution: done.resolution } : {}) });
      if (parent) {
        tx.addEvent(folder, { op: "link", rel: "parent", key: parent });
        tx.addEvent(tx.folder(parent), { op: "link", rel: "child", key });
      }
      await tx.commit(() => {
        // Burned when the write fails: a number is never handed out twice.
        registry?.reserve([{ key }]);
        return () => {};
      });
      return { key, ticket: tx.summary(key), warnings: op.warnings };
    }),
  );
}

async function namesOnBase(op: Operation, base: string | undefined): Promise<string[]> {
  if (!op.isGit) return [];
  const commit = await baseCommit(op, base);
  if (commit) return ticketNamesOf(op, commit);
  op.warn({ code: "base-missing", message: "no base ref; allocating from the working tree and reservations only" });
  return [];
}

function doneState(rules: Rules, { status, resolution, confirmDone }: NewOptions): { state: string; resolution?: string } | undefined {
  if (status === undefined) return undefined;
  const { model } = rules;
  const state = activeEntry(model.states, checkName(status, "the status"), "state").name;
  if (model.categoryOf(state) !== "done") throw usage(`a ticket is created in \`workflow.initial\`; \`status\` takes only a \`done\`-category state, not \`${state}\``);
  const name = resolution === undefined ? undefined : checkName(resolution, "the resolution");
  if (confirmDone !== true) {
    throw new TicketError("create-done", `creating a ticket in \`${state}\` needs a confirmation`, { status: state, ...(name === undefined ? {} : { resolution: name }) });
  }
  return { state, ...(name === undefined ? {} : { resolution: activeEntry(model.resolutions, name, "resolution").name }) };
}
