/** `config.yaml` and `.frontmatter.yaml`: YAML 1.2 core into plain data, anchors and aliases refused. */
import { isAlias, isMap, isNode, isScalar, parseDocument, visit } from "yaml";
import { type Diagnostic, diag } from "./rules.js";
import { isObject, type JsonObject } from "./schemas.js";
import { toLf } from "./text.js";

/** The caller bounds the size of `source` (`MAX_PARSED_BYTES`). */
export function parseYamlFile(source: string, file: string): { data?: JsonObject; diagnostics: Diagnostic[] } {
  try {
    // The library's `uniqueKeys` and `prettyErrors` are quadratic; repeated keys and line numbers are found here.
    const text = toLf(source);
    const doc = parseDocument(text, {
      version: "1.2",
      schema: "core",
      uniqueKeys: false,
      prettyErrors: false,
      logLevel: "silent",
    });
    const error = doc.errors[0];
    if (error) {
      const line = text.slice(0, error.pos[0]).split("\n").length;
      const message = `the YAML does not parse: ${error.message.split("\n")[0]}`;
      return { diagnostics: [diag("frontmatter-parse", file, message, { line })] };
    }
    let refused = false;
    let repeated: string | undefined;
    visit(doc, (_key, node) => {
      refused = isAlias(node) || (isNode(node) && ("anchor" in node && !!node.anchor || !!node.tag?.startsWith("!")));
      if (isMap(node)) {
        // A nested structure as a key would be stringified level by level, exponentially.
        refused ||= node.items.some((pair) => pair.key !== null && !isScalar(pair.key));
        if (!refused) repeated ??= repeatedKey(node.items.map((pair) => (isScalar(pair.key) ? pair.key.value : null)));
      }
      return refused ? visit.BREAK : undefined;
    });
    if (refused) return { diagnostics: [diag("yaml-profile", file, "anchors, aliases, custom tags and nested keys are not allowed")] };
    if (repeated !== undefined) return { diagnostics: [diag("frontmatter-parse", file, `the key \`${repeated}\` is repeated`)] };
    const data: unknown = doc.toJS({ maxAliasCount: 0 });
    if (!isObject(data)) return { diagnostics: [diag("schema-value", file, "the file must be a map")] };
    return { data, diagnostics: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { diagnostics: [diag("frontmatter-parse", file, `the YAML does not parse: ${message}`)] };
  }
}

/** The keys as they end up in the parsed object, where an empty key is `""`. */
function repeatedKey(keys: readonly unknown[]): string | undefined {
  const seen = new Set<string>();
  for (const key of keys) {
    const name = String(key ?? "");
    if (seen.has(name)) return name;
    seen.add(name);
  }
  return undefined;
}
