import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
export async function registerPlugin(ctx: ServerPluginContext): Promise<void> {
  ctx.logger.info("sim-plugin server entry activated");
}
