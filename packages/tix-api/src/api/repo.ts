/** The repo's own rules as every operation reads them: `config.yaml` and `.schema/`. */
import { type ConfigModel, configModel, type Entry, type Names, type Resolved, type TicketConfig } from "../format/config.js";
import { CONFIG_FILE, checkConfig, roleProblems } from "../format/config-check.js";
import { type Diagnostic, diag } from "../format/rules.js";
import { type JsonObject, KINDS, type Kind } from "../format/schemas.js";
import { MAX_PARSED_BYTES } from "../format/source.js";
import { type SchemaView, schemaView } from "../format/validate.js";
import { parseYamlFile } from "../format/yaml-file.js";
import { invalid, TicketError } from "./errors.js";
import type { Operation } from "./operation.js";

export interface Rules {
  config: TicketConfig;
  configText: string;
  model: ConfigModel;
  /** Parsed repo schemas; a missing or unreadable one is absent. */
  schemas: Partial<Record<Kind, unknown>>;
  views: Record<Kind, SchemaView>;
  /** Everything wrong with the config and the schemas. */
  diagnostics: Diagnostic[];
}

/** Compiling a schema costs more than most operations. The key is the text, so this holds no state of any tree. */
const parsedSchemas = new Map<string, JsonObject>();
const MAX_PARSED_SCHEMAS = 64;

function parseSchema(text: string): unknown {
  let schema = parsedSchemas.get(text);
  if (!schema) {
    try {
      schema = JSON.parse(text) as JsonObject;
    } catch {
      return null;
    }
    if (parsedSchemas.size >= MAX_PARSED_SCHEMAS) parsedSchemas.clear();
    parsedSchemas.set(text, schema);
  }
  return schema;
}

/** Rules from their texts. `read` gives the text of a repo-relative path, `undefined` when there is no such file. */
export function rulesFrom(read: (path: string) => string | undefined): Rules {
  const diagnostics: Diagnostic[] = [];
  const schemas: Partial<Record<Kind, unknown>> = {};
  const views = {} as Record<Kind, SchemaView>;
  for (const kind of KINDS) {
    const path = `tickets/.schema/${kind}.json`;
    const text = read(path);
    if (text === undefined) diagnostics.push(diag("schema-file-missing", path, `the repo schema of the kind \`${kind}\` is missing`));
    else schemas[kind] = parseSchema(text);
    views[kind] = schemaView(kind, schemas[kind]);
    diagnostics.push(...views[kind].diagnostics);
  }
  const configText = read(CONFIG_FILE);
  if (configText === undefined) throw new TicketError("not-a-ticket-repo", `there is no ${CONFIG_FILE}`);
  const { data, diagnostics: yaml } = parseYamlFile(configText, CONFIG_FILE);
  if (!data) throw invalid(yaml, undefined, { cause: "config-unparseable" });
  diagnostics.push(...checkConfig(data, views), ...roleProblems(data, views.ticket));
  return { config: data, configText, model: configModel(data), schemas, views, diagnostics };
}

export const loadRules = (op: Operation): Rules => rulesFrom((path) => op.readText(path, MAX_PARSED_BYTES));

/** Problems that leave a write without the names it needs. Others, such as a pending rename, do not stop it. */
const BLOCKING = new Set(["schema-value", "schema-missing-key"]);

export function assertUsable(rules: Rules, also: readonly string[] = []): void {
  const bad = rules.diagnostics.filter((d) => d.file === CONFIG_FILE && (BLOCKING.has(d.rule) || also.includes(d.rule)));
  if (bad.length > 0) throw invalid(bad, undefined, { cause: "config-invalid" });
}

/** Refuse a config that cannot give states and weights their meaning (spec "Invalid tickets config stops a search"). */
export function usableRules(op: Operation): Rules {
  const rules = loadRules(op);
  const errors = rules.diagnostics.filter((d) => d.severity === "error");
  const schema = errors.filter((d) => d.file === "tickets/.schema/config.json");
  if (schema.length > 0) throw invalid(schema, undefined, { cause: "config-schema-unusable" });
  const config = errors.filter((d) => d.file === CONFIG_FILE);
  if (config.length > 0) throw invalid(config, undefined, { cause: "config-invalid" });
  return rules;
}

/** The entry of a name given by a caller: active and by its current name (spec "Writes use active names"). */
export function activeEntry<E extends Entry>(names: Names<E>, name: string, what: string, allowRetired = false): E {
  const found: Resolved<E> | undefined = names.resolve(name);
  const details = { value: name };
  if (!found) throw new TicketError("unknown-value", `the ${what} \`${name}\` is not configured in config.yaml`, details);
  if (found.former) {
    const current = found.entry.name;
    throw new TicketError("unknown-value", `the ${what} \`${name}\` is now called \`${current}\``, { ...details, current });
  }
  if (found.entry.retired && !allowRetired) throw new TicketError("unknown-value", `the ${what} \`${name}\` is retired`, details);
  return found.entry;
}

/** A state named by `config.yaml` itself, which must be usable for the operation that needs it. */
export function workflowState({ config, model }: Rules, key: "initial" | "start" | "ready"): string {
  const name = (config.workflow as JsonObject | undefined)?.[key];
  const found = typeof name === "string" ? model.states.resolve(name) : undefined;
  if (!found || found.entry.retired) {
    throw invalid([diag("workflow-ref", CONFIG_FILE, `\`workflow.${key}\` names no active state`)], undefined, { cause: "config-invalid" });
  }
  return found.entry.name;
}
