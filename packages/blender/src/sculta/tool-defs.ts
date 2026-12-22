/**
 * Hand-written MCP tool definitions of the four proxied Sculta tools (design D1). Argument names and types
 * are facts taken from the pinned `sculta-mcp` 0.4.7 `tools/list` (spike.md "Upstream facts"); every
 * description is our own wording — no upstream (GPL) text is copied. `timeoutSec` is ours and is never
 * forwarded. The env-gated contract test (`real-sculta.test.ts`, test-plan #E4) compares the argument
 * names with the pinned child's own list.
 *
 * See change: add-sculta-modelling (design D1, task 2.2).
 */
import type { ToolDef } from "../mcp/tools.js";

export const SCULTA_TIMEOUT_DEFAULT = 120;

/** Our tool name → the child's tool name. */
export const SCULTA_TOOL_MAP = {
  sculta_eval: "eval",
  sculta_inspect: "inspect",
  sculta_tx: "tx",
  sculta_export: "export",
} as const;
export type ScultaToolName = keyof typeof SCULTA_TOOL_MAP;

export const isScultaTool = (name: string): name is ScultaToolName => Object.hasOwn(SCULTA_TOOL_MAP, name);

const TIMEOUT = {
  type: "integer",
  minimum: 1,
  maximum: 600,
  description: `Call timeout in seconds (default ${SCULTA_TIMEOUT_DEFAULT}); not counted: first download and child start. On expiry the Sculta session ends and its parts are lost.`,
} as const;

/** Reference topics of the pinned child's `inspect` (facts from its `tools/list`). */
export const SCULTA_TOPICS = ["deform", "curves", "uv", "normals", "remesh", "scene"] as const;
const SPEC_HINT = `Syntax: one statement per line, \`name = primitive | op | op\` (Z up, metres by default), e.g. \`flange = box(4, 2, 0.4) | cut(cyl(0.5, 1))\`; parts persist by name; \`mat("name", color=(r,g,b))\` names a material. More reference: sculta_inspect({topic}) with topic ${SCULTA_TOPICS.join(" / ")}.`;
const SHARED =
  "Paths are relative to the project root; outputs are staged and written all-or-nothing. Exporting .blend is refused: write .glb and load it with blender_import.";

const SIZE = { type: "integer", description: "Preview image size in pixels." } as const;
const VIEW = { type: "string", enum: ["quad", "front", "back", "right", "left", "top", "iso"], description: "Preview view; the result then carries preview image(s)." } as const;
const SCENE = { type: "boolean", description: "Write every part (with materials) into one multi-part file." } as const;
const PART = { type: "string", description: "Part name." } as const;

export const SCULTA_TOOL_DEFS: ToolDef[] = [
  {
    name: "sculta_eval",
    description: `Evaluate a Sculta script (declarative pipe modelling, manifold CSG) in the persistent Sculta session; parts it defines stay available to later sculta_* calls. ${SPEC_HINT} ${SHARED}`,
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Sculta source (at most 1 MiB)." },
        out: { type: "array", items: { type: "string" }, description: "Root-relative files to write after the script (format by extension, e.g. .glb .stl .step .3mf)." },
        part: PART,
        scene: SCENE,
        size: SIZE,
        strict: { type: "boolean", description: "Strict mode (Sculta's default): a statement that breaks a geometry invariant fails and the session rolls back." },
        view: VIEW,
        timeoutSec: TIMEOUT,
      },
      required: ["code"],
      additionalProperties: false,
    },
  },
  {
    name: "sculta_inspect",
    description: `Describe the Sculta session: all parts, one part's features, full lint and contacts, or a reference topic. ${SPEC_HINT}`,
    inputSchema: {
      type: "object",
      properties: {
        lint: { type: "boolean", description: "Include lint findings." },
        part: PART,
        topic: { type: "string", enum: [...SCULTA_TOPICS], description: "Reference topic." },
        timeoutSec: TIMEOUT,
      },
      additionalProperties: false,
    },
  },
  {
    name: "sculta_tx",
    description: "Sculta session history: checkpoint a state (optionally tagged), roll back to it, undo the last change, or reset the session.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["checkpoint", "rollback", "undo", "reset"], description: "History action." },
        tag: { type: "string", description: "Checkpoint name for checkpoint / rollback." },
        timeoutSec: TIMEOUT,
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "sculta_export",
    description: `Export parts of the Sculta session to root-relative files, format by extension (.glb .step .3mf .stl .obj .svg .png); prefer .glb for blender_import and render. ${SHARED}`,
    inputSchema: {
      type: "object",
      properties: {
        part: PART,
        path: { type: "string", description: "Root-relative target file." },
        paths: { type: "array", items: { type: "string" }, description: "Several root-relative target files." },
        scene: SCENE,
        size: SIZE,
        view: VIEW,
        timeoutSec: TIMEOUT,
      },
      additionalProperties: false,
    },
  },
];
