/**
 * Single source of truth for the `.pi/openspec-pipeline.json` key set (version 1).
 *
 * `CONFIG_SCHEMA` drives both the hand-written validator in `config.ts` (`validateShape`)
 * and the shipped JSON Schema `schema/openspec-pipeline.v1.json` (`toJsonSchema`, regenerated
 * with `node -e 'import("./dist/schema.js").then(m=>console.log(JSON.stringify(m.toJsonSchema(),null,2)))' > schema/openspec-pipeline.v1.json`;
 * a drift test keeps them equal).
 * The authoritative key list is `specs/openspec-pipeline-config/spec.md`.
 * See change: add-portable-openspec-pipeline.
 */

export type SchemaNode =
  | { kind: "object"; props: Record<string, SchemaNode>; required?: string[] }
  | { kind: "map"; nameRe: string; value: SchemaNode }
  | { kind: "string"; nullable?: boolean }
  | { kind: "boolean" }
  | { kind: "integer"; min?: number }
  | { kind: "enum"; values: readonly (string | number)[] }
  | { kind: "const"; value: number }
  | { kind: "array"; item: SchemaNode };

const str: SchemaNode = { kind: "string" };
/** A command / value that may be absent: `null` means "not configured". */
const nstr: SchemaNode = { kind: "string", nullable: true };
const bool: SchemaNode = { kind: "boolean" };
const obj = (props: Record<string, SchemaNode>, required?: string[]): SchemaNode => ({
  kind: "object",
  props,
  ...(required ? { required } : {}),
});
const strs: SchemaNode = { kind: "array", item: str };

export const CATEGORIES = ["L1", "L2", "L3", "electron", "ci"] as const;

export const CONFIG_SCHEMA: SchemaNode = obj(
  {
    version: { kind: "const", value: 1 },
    git: obj({
      remote: str,
      baseBranch: str,
      baseRef: str,
      branchTemplate: str,
      commitTemplate: str,
      integrate: { kind: "enum", values: ["merge", "none"] },
      conflictRecipes: {
        kind: "array",
        item: obj({ glob: str, strategy: str, then: nstr }, ["glob", "strategy"]),
      },
      pushInPlace: bool,
    }),
    isolation: obj({
      mode: { kind: "enum", values: ["worktree", "branch", "in-place"] },
      worktreeDir: str,
      worktreePrefix: str,
    }),
    openspec: obj({ changesDir: str, archiveDir: str, specsDir: str }),
    tests: obj({
      framework: nstr,
      levels: {
        kind: "map",
        nameRe: "^[A-Za-z0-9_-]+$",
        value: obj({
          glob: nstr,
          cmd: nstr,
          needsHarness: bool,
          category: { kind: "enum", values: CATEGORIES },
        }),
      },
    }),
    harness: obj({ enabled: bool, up: nstr, down: nstr, stateFile: nstr, portKey: nstr }),
    verify: obj({ test: nstr, build: nstr, failPattern: str }),
    gates: obj({
      enforcers: strs,
      codeql: obj({ enabled: bool, cmd: nstr, script: nstr, baselineFile: nstr }),
      deps: obj({ enabled: bool }),
      specCollateral: nstr,
      staleChangeDirs: bool,
    }),
    review: obj({
      local: obj({
        enabled: bool,
        model: str,
        agent: str,
        rubricPath: str,
        timeoutMs: { kind: "integer", min: 1 },
        maxRounds: { kind: "enum", values: [1, 2] },
      }),
      planModels: strs,
      remote: obj({ engine: { kind: "enum", values: ["coderabbit", "none"] }, enabled: bool, botLogins: strs }),
    }),
    forge: obj({
      kind: { kind: "enum", values: ["github", "gitlab", "none"] },
      cli: nstr,
      pr: bool,
      mergeStrategy: { kind: "enum", values: ["squash", "merge", "rebase"] },
      deleteBranch: bool,
      ciTools: obj({ listRuns: nstr, showFailedRun: nstr }),
    }),
    mockups: obj({ enabled: bool, indexFile: nstr, cli: nstr }),
    docs: obj({ enabled: bool, path: nstr }),
    dashboard: obj({ url: nstr }),
    interactive: obj({ minBriefChars: { kind: "integer", min: 0 } }),
    defer: obj({ legacyKeywords: strs }),
    postShip: obj({ faqMine: obj({ envFlag: nstr }) }),
    tasks: obj({ tickGuard: { kind: "enum", values: ["block", "warn", "off"] } }),
  },
  ["version"],
);

/** JSON Schema (draft-07) for the shipped `schema/openspec-pipeline.v1.json`. */
export function toJsonSchema(node: SchemaNode = CONFIG_SCHEMA, top = true): Record<string, unknown> {
  let out: Record<string, unknown>;
  switch (node.kind) {
    case "object":
      out = {
        type: "object",
        additionalProperties: false,
        properties: Object.fromEntries(Object.entries(node.props).map(([k, v]) => [k, toJsonSchema(v, false)])),
        ...(node.required ? { required: node.required } : {}),
      };
      break;
    case "map":
      out = { type: "object", propertyNames: { pattern: node.nameRe }, additionalProperties: toJsonSchema(node.value, false) };
      break;
    case "string":
      out = { type: node.nullable ? ["string", "null"] : "string" };
      break;
    case "boolean":
      out = { type: "boolean" };
      break;
    case "integer":
      out = { type: "integer", ...(node.min !== undefined ? { minimum: node.min } : {}) };
      break;
    case "enum":
      out = { enum: [...node.values] };
      break;
    case "const":
      out = { const: node.value };
      break;
    case "array":
      out = { type: "array", items: toJsonSchema(node.item, false) };
      break;
  }
  if (!top) return out;
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: "openspec-pipeline.v1.json",
    title: "openspec-pipeline project config (version 1)",
    ...out,
  };
}
