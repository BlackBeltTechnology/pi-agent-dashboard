/**
 * MCP definition of the `render` tool (scene-rendering spec "Render tool" / "Render argument domains").
 * Listed last in `tools/list`. Its dispatch lives in `mcp/tools.ts` `startTool` (a placeholder until the
 * render module lands, task 3.3).
 *
 * See change: add-sculta-modelling (task 2.2 listing; task 3.3 dispatch).
 */
import type { ToolDef } from "../mcp/tools.js";
import { JOLTEON_ENV_PRESETS } from "./jolteon.js";

export const RENDER_TOOL_DEF: ToolDef = {
  name: "render",
  description:
    "Render an image of a scene to a root-relative .png. Without `input` the live Blender session's scene is handed over as GLB (cameras; lights only in final mode); with `input` a self-contained root-relative .glb is rendered (no Blender session needed). Backends: jolteon (default, CPU) or blender (a native Blender install, Cycles CPU).",
  inputSchema: {
    type: "object",
    properties: {
      out: { type: "string", description: "Root-relative .png target." },
      input: { type: "string", description: "Root-relative self-contained .glb to render instead of the live scene." },
      mode: { type: "string", enum: ["preview", "final"], description: "preview (default, fast) or final (path traced, scene lights)." },
      backend: { type: "string", enum: ["jolteon", "blender"], description: "Renderer (default jolteon)." },
      width: { type: "integer", minimum: 16, maximum: 4096, description: "Image width in pixels (default 960)." },
      height: { type: "integer", minimum: 16, maximum: 4096, description: "Image height in pixels (default 640)." },
      samples: { type: "integer", minimum: 1, maximum: 4096, description: "Samples per pixel (default 64)." },
      env: { type: "string", description: `Jolteon environment preset (default studio_soft): ${JOLTEON_ENV_PRESETS.join(", ")}. Ignored by backend "blender".` },
      ev: { type: "number", minimum: -16, maximum: 16, description: "Exposure in EV (default 0)." },
      timeoutSec: {
        type: "integer",
        minimum: 1,
        maximum: 600,
        description: "Timeout in seconds (default 120), covering scene hand-off and render; not the first renderer download.",
      },
    },
    required: ["out"],
    additionalProperties: false,
  },
};
