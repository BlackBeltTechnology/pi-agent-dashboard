/**
 * E17 (test-plan expand-mcp-tiered-surface) — generated freshness.
 *
 * The checked-in `generated/tools.ts` and README catalogue must equal what the
 * codegen produces right now. A changed manifest row or shared request type
 * fails this test until the artefacts are regenerated — the mechanism that
 * makes the schema "generated, never hand-edited".
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readWorkspaceDeclarations, workspaceRouteTier } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { GENERATED_VERB_TIERS } from "@blackbelt-technology/pi-dashboard-shared/mcp/verb-tiers.generated.js";
import { describe, expect, it } from "vitest";
import { build, readmeBlockFor } from "../../../codegen/generate-tools.js";
import { GENERATED_TOOLS } from "../generated/tools.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "..", "..", "..");
const GENERATED = path.join(PKG_ROOT, "src/server/generated/tools.ts");
const README = path.join(PKG_ROOT, "README.md");
// Static tiers + workspace manifests' declared rows (change: externalize-flows-and-subagents, C1).
const workspaceTier = workspaceRouteTier(path.resolve(PKG_ROOT, "..", ".."));
// Plugin-declared MCP tools (manifest `mcpTools`, task 7.11b).
const WS_MCP_TOOLS = readWorkspaceDeclarations(path.resolve(PKG_ROOT, "..", "..")).mcpTools;
const VERB_TIERS_FILE = path.join(PKG_ROOT, "..", "shared", "src", "mcp", "verb-tiers.generated.ts");

function readmeBlock(): string {
  const text = fs.readFileSync(README, "utf8");
  const start = text.indexOf("<!-- tools:start -->");
  const end = text.indexOf("<!-- tools:end -->") + "<!-- tools:end -->".length;
  return text.slice(start, end);
}

/**
 * @structural-pin freshness gate: the checked-in generated tools.ts and README catalogue must equal regenerated output byte for byte
 */
describe("E17 — generated tool artefacts are fresh", () => {
  it("the checked-in generated file matches a fresh build", () => {
    const { content, tools } = build(workspaceTier, WS_MCP_TOOLS);
    expect(fs.readFileSync(GENERATED, "utf8")).toBe(content);
    expect(tools.length).toBe(GENERATED_TOOLS.length);
  });

  it("the README catalogue block matches a fresh build", () => {
    const { tools } = build(workspaceTier, WS_MCP_TOOLS);
    expect(readmeBlock()).toBe(readmeBlockFor(tools));
  });

  it("is NOT vacuous — a hand-edited description no longer matches", () => {
    const { content } = build(workspaceTier, WS_MCP_TOOLS);
    const tampered = content.replace(
      /"name":"list_sessions","description":"[^"]*"/,
      '"name":"list_sessions","description":"HAND-EDITED"',
    );
    expect(tampered).not.toBe(content);
    expect(fs.readFileSync(GENERATED, "utf8")).toBe(content);
  });
});

/**
 * Task 2.6 / #E12 — the verb→tier table lives in shared so chat-gateway reads it
 * without importing the mcp-server plugin.
 */
describe("E12 — shared verb-tier table is generated and fresh", () => {
  it("the checked-in shared file matches a fresh build", () => {
    const { verbTiersContent } = build(workspaceTier, WS_MCP_TOOLS);
    expect(fs.readFileSync(VERB_TIERS_FILE, "utf8")).toBe(verbTiersContent);
  });

  it("equals GENERATED_TOOLS name+tier, in order", () => {
    expect(GENERATED_VERB_TIERS).toEqual(GENERATED_TOOLS.map((t) => ({ name: t.name, tier: t.tier })));
  });

  it("is NOT vacuous — a changed tier no longer matches", () => {
    const { verbTiersContent } = build(workspaceTier, WS_MCP_TOOLS);
    const tampered = verbTiersContent.replace(/"tier":"(observe|control|operate)"/, '"tier":"nonsense"');
    expect(tampered).not.toBe(verbTiersContent);
  });
});

// See change: close-security-map-high-findings (test-plan #E47): the answer tools
// never reach a generated artifact (tools.ts, README catalogue, shared verb-tier file).
describe("E47 — answer tools are absent from every generated artifact", () => {
  const NAMES = ["prompt_response", "extension_ui_response"] as const;
  const artifacts: Array<[string, () => string]> = [
    ["generated/tools.ts", () => fs.readFileSync(GENERATED, "utf8")],
    ["README tools block", () => readmeBlock()],
    ["verb-tiers.generated.ts", () => fs.readFileSync(VERB_TIERS_FILE, "utf8")],
  ];

  it.each(artifacts)("%s has zero occurrences of either name", (_label, read) => {
    const text = read();
    for (const n of NAMES) expect(text.split(n).length - 1, n).toBe(0);
  });

  it("a fresh build agrees (freshness + tier file equals GENERATED_TOOLS name+tier)", () => {
    const { content, verbTiersContent } = build(workspaceTier, WS_MCP_TOOLS);
    expect(fs.readFileSync(GENERATED, "utf8")).toBe(content);
    expect(fs.readFileSync(VERB_TIERS_FILE, "utf8")).toBe(verbTiersContent);
    expect(GENERATED_VERB_TIERS).toEqual(GENERATED_TOOLS.map((t) => ({ name: t.name, tier: t.tier })));
  });
});

// test-plan #E21 — see change: add-spawn-model-choice.
describe("E21 — spawn_session schema follows the widened SpawnSessionRequest", () => {
  it("advertises cwd, agent, model, thinkingLevel, initialPrompt — never attachProposal", () => {
    const { tools } = build(workspaceTier, WS_MCP_TOOLS);
    const spawn = tools.find((t) => t.name === "spawn_session");
    const props = Object.keys(spawn?.inputSchema.properties ?? {}).sort();
    expect(props).toEqual(["agent", "cwd", "initialPrompt", "model", "thinkingLevel"]);
    expect(GENERATED_TOOLS.find((t) => t.name === "spawn_session")?.inputSchema).toEqual(spawn?.inputSchema);
  });
});

/** E43: the retired core flow verbs are gone from both generated surfaces. See change: update-flows-plugin. */
describe("retired flow verbs (E43)", () => {
  it("no flow_control / flow_management tool or verb tier; the plugin route is the replacement", () => {
    for (const name of ["flow_control", "flow_management"]) {
      expect(GENERATED_TOOLS.some((t) => t.name === name), name).toBe(false);
      expect(GENERATED_VERB_TIERS.some((t) => t.name === name), name).toBe(false);
    }
    const flows = GENERATED_TOOLS.find((t) => t.name === "flows_control");
    expect(flows?.bind).toMatchObject({ kind: "rest", method: "POST", path: "/api/plugins/flows/control" });
    expect(workspaceTier("POST", "/api/plugins/flows/control")).toBe("operate");
  });
});
