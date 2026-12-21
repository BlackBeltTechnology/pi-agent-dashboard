/**
 * Shared render parameters and defaults (scene-rendering "Render tool" / "Render argument domains"), used by
 * the MCP `render` tool and the `pi-blender render` CLI.
 *
 * See change: add-sculta-modelling (task 3.2).
 */
export type RenderBackend = "jolteon" | "blender";
export type RenderMode = "preview" | "final";

export interface RenderParams {
  backend: RenderBackend;
  mode: RenderMode;
  width: number;
  height: number;
  samples: number;
  env: string;
  ev: number;
}

export const RENDER_DEFAULTS: RenderParams = {
  backend: "jolteon",
  mode: "preview",
  width: 960,
  height: 640,
  samples: 64,
  env: "studio_soft",
  ev: 0,
};

export const RENDER_TIMEOUT_DEFAULT_SEC = 120;
/** Native Blender `preview` sample count (design D3). */
export const NATIVE_PREVIEW_SAMPLES = 16;
