/** `config.yaml` and `.frontmatter.yaml`: YAML 1.2 core into plain data, anchors and aliases refused. */
import { isAlias, isMap, isNode, isScalar, parseDocument, visit } from "yaml";
import { type Diagnostic, diag } from "./rules.js";
import { isObject, type JsonObject } from "./schemas.js";
import { toLf } from "./text.js";

/** The YAML library reads about 1 MiB/s; this keeps any file within the 1 s a single file may take. */
export const MAX_YAML_BYTES = 128 * 1024;

export function parseYamlFile(source: string, file: string): { data?: JsonObject; diagnostics: Diagnostic[] } {
  const bytes = Buffer.byteLength(source);
  if (bytes > MAX_YAML_BYTES) {
    return { diagnostics: [diag("size-limit", file, `the file holds ${bytes} bytes, more than ${MAX_YAML_BYTES}`)] };
  }
  try {
    // The library's own `uniqueKeys` check is quadratic in the size of a map; repeated keys are found below.
    const doc = parseDocument(toLf(source), { version: "1.2", schema: "core", uniqueKeys: false, logLevel: "silent" });
    const error = doc.errors[0];
    if (error) {
      const line = error.linePos?.[0].line;
      const message = `the YAML does not parse: ${error.message.split("\n")[0]}`;
      return { diagnostics: [diag("frontmatter-parse", file, message, line ? { line } : {})] };
    }
    let refused = false;
    let repeated: string | undefined;
    visit(doc, (_key, node) => {
      refused = isAlias(node) || (isNode(node) && ("anchor" in node && !!node.anchor || !!node.tag?.startsWith("!")));
      if (isMap(node)) repeated ??= repeatedKey(node.items.map((pair) => pair.key));
      return refused ? visit.BREAK : undefined;
    });
    if (refused) return { diagnostics: [diag("yaml-profile", file, "anchors, aliases and custom tags are not allowed")] };
    if (repeated !== undefined) return { diagnostics: [diag("frontmatter-parse", file, `the key \`${repeated}\` is repeated`)] };
    const data: unknown = doc.toJS({ maxAliasCount: 0 });
    if (!isObject(data)) return { diagnostics: [diag("schema-value", file, "the file must be a map")] };
    return { data, diagnostics: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { diagnostics: [diag("frontmatter-parse", file, `the YAML does not parse: ${message}`)] };
  }
}

function repeatedKey(keys: readonly unknown[]): string | undefined {
  const seen = new Set<string>();
  for (const key of keys) {
    const name = String(isScalar(key) ? key.value : key);
    if (seen.has(name)) return name;
    seen.add(name);
  }
  return undefined;
}
