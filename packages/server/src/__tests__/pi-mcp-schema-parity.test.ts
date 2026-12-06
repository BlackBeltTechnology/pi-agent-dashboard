import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Dashboard MCP entry schema ↔ the installed pi's published
 * `schemas/mcp.schema.json` (pi ≥ 1.8.0). Fails when pi adds, drops or renames
 * a server-entry, override or OAuth key, or changes the `protocol` /
 * `clientRegistration` values, so the next drift fails CI instead of the
 * editor silently falling back to raw JSON.
 *
 * Lives in `packages/server` (which declares the pi dependency) and reads the
 * dashboard schema by repository path: `packages/mcp-core` declares no pi
 * dependency. See change: update-pi-core-1-8-adopt-apis (D3, test-plan #E11,
 * #E12, #X1).
 */

type Json = Record<string, unknown>;

const HERE = dirname(fileURLToPath(import.meta.url));
const DASHBOARD_SCHEMA = resolve(HERE, "../../../mcp-core/schema/mcp-config.schema.json");

/** Walk up from `startDir` to the first node_modules copy of pi's MCP schema. */
function locatePiMcpSchema(startDir: string): string {
  let dir = startDir;
  for (;;) {
    const candidate = join(dir, "node_modules", "@earendil-works", "pi-coding-agent", "schemas", "mcp.schema.json");
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(
        "pi-coding-agent schemas/mcp.schema.json not found in any node_modules: pi ≥ 1.8.0 required",
      );
    }
    dir = parent;
  }
}

const readJson = (file: string): Json => JSON.parse(readFileSync(file, "utf-8")) as Json;

/** Resolve a local `#/$defs/<Name>` reference inside `root`. */
function deref(root: Json, node: Json): Json {
  const ref = node.$ref;
  if (typeof ref !== "string") return node;
  const m = /^#\/\$defs\/(.+)$/.exec(ref);
  if (!m) throw new Error(`unsupported $ref ${ref}`);
  const target = (root.$defs as Record<string, Json> | undefined)?.[m[1]];
  if (!target) throw new Error(`dangling $ref ${ref}`);
  return target;
}

const propKeys = (node: Json): string[] => Object.keys((node.properties as Json | undefined) ?? {}).sort();

/** The values a property admits: an `enum`, or the `const`s of an `anyOf`. */
function valuesOf(node: Json | undefined): string[] {
  if (!node) return [];
  if (Array.isArray(node.enum)) return (node.enum as unknown[]).map(String).sort();
  if (Array.isArray(node.anyOf)) {
    return (node.anyOf as Json[]).filter((b) => "const" in b).map((b) => String(b.const)).sort();
  }
  return [];
}

function diffKeys(label: string, pi: string[], dash: string[]): string[] {
  const onlyPi = pi.filter((k) => !dash.includes(k));
  const onlyDash = dash.filter((k) => !pi.includes(k));
  if (onlyPi.length === 0 && onlyDash.length === 0) return [];
  return [`${label}: only in pi [${onlyPi.join(", ")}], only in dashboard [${onlyDash.join(", ")}]`];
}

/** Every parity failure between pi's published schema and the dashboard's; empty when in parity. */
function compareMcpSchemas(pi: Json, dash: Json): string[] {
  const servers = (pi.properties as Json).mcpServers as Json;
  const pattern = Object.values(servers.patternProperties as Record<string, Json>)[0];
  const branches = (pattern.anyOf as Json[]).map((b) => deref(pi, b));
  const props = (b: Json) => (b.properties as Json | undefined) ?? {};
  const stdio = branches.find((b) => "command" in props(b));
  const http = branches.find((b) => "url" in props(b));
  const override = branches.find((b) => !("command" in props(b)) && !("url" in props(b)));
  if (!stdio || !http || !override) return ["pi mcp.schema.json: stdio / HTTP / override branches not found"];

  const defs = dash.$defs as Record<string, Json>;
  const failures: string[] = [];
  const entryKeys = [...new Set([...propKeys(stdio), ...propKeys(http)])].sort();
  failures.push(...diffKeys("server entry (stdio ∪ HTTP vs ServerEntry)", entryKeys, propKeys(defs.ServerEntry)));
  failures.push(...diffKeys("override branch vs ProjectOverride", propKeys(override), propKeys(defs.ProjectOverride)));

  const piOAuth = deref(pi, (props(http).oauth as Json | undefined) ?? { $ref: "#/$defs/McpOAuth" });
  failures.push(...diffKeys("McpOAuth vs OAuthConfig", propKeys(piOAuth), propKeys(defs.OAuthConfig)));

  const piProtocol = new Set([
    ...valuesOf(props(stdio).protocol as Json | undefined),
    ...valuesOf(props(http).protocol as Json | undefined),
  ]);
  const dashProps = defs.ServerEntry.properties as Record<string, Json>;
  failures.push(...diffKeys("protocol values", [...piProtocol].sort(), valuesOf(dashProps.protocol)));
  const oauthProps = defs.OAuthConfig.properties as Record<string, Json>;
  failures.push(
    ...diffKeys(
      "clientRegistration values",
      valuesOf((piOAuth.properties as Record<string, Json>).clientRegistration),
      valuesOf(oauthProps.clientRegistration),
    ),
  );
  return failures;
}

describe("dashboard MCP schema ↔ pi mcp.schema.json parity", () => {
  const pi = readJson(locatePiMcpSchema(HERE));
  const dash = readJson(DASHBOARD_SCHEMA);

  it("#E11: server-entry, override and OAuth keys match the installed pi", () => {
    expect(compareMcpSchemas(pi, dash)).toEqual([]);
  });

  it("#E11: an extra stdio key in pi's schema fails, naming the key", () => {
    const mutated = structuredClone(pi);
    const pattern = Object.values(
      ((mutated.properties as Json).mcpServers as Json).patternProperties as Record<string, Json>,
    )[0];
    const stdio = (pattern.anyOf as Json[]).find((b) => "command" in ((b.properties as Json) ?? {})) as Json;
    (stdio.properties as Json).foo = { type: "string" };
    const failures = compareMcpSchemas(mutated, dash);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("only in pi [foo]");
  });

  it("#E12: protocol and clientRegistration values are equal sets", () => {
    const se = (dash.$defs as Record<string, Json>).ServerEntry.properties as Record<string, Json>;
    const oa = (dash.$defs as Record<string, Json>).OAuthConfig.properties as Record<string, Json>;
    expect(valuesOf(se.protocol)).toEqual(["2026-07-28", "auto"]);
    expect(valuesOf(oa.clientRegistration)).toEqual(["auto", "cimd", "dcr"]);
  });

  it("#E12: a pi copy dropping 2026-07-28 fails, naming the value", () => {
    const mutated = structuredClone(pi);
    const pattern = Object.values(
      ((mutated.properties as Json).mcpServers as Json).patternProperties as Record<string, Json>,
    )[0];
    for (const b of pattern.anyOf as Json[]) {
      const protocol = ((b.properties as Json | undefined) ?? {}).protocol as Json | undefined;
      if (protocol) protocol.anyOf = (protocol.anyOf as Json[]).filter((c) => c.const !== "2026-07-28");
    }
    const failures = compareMcpSchemas(mutated, dash);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("protocol values");
    expect(failures[0]).toContain("only in dashboard [2026-07-28]");
  });

  it("#X1: a tree without schemas/mcp.schema.json fails with the pi ≥ 1.8.0 hint", () => {
    const tmp = mkdtempSync(join(os.tmpdir(), "pi-mcp-schema-missing-"));
    try {
      expect(() => locatePiMcpSchema(tmp)).toThrow("pi ≥ 1.8.0 required");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
