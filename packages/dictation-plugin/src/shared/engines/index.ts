/** Every engine's descriptor, in the order settings lists them; the first is the default. See change: add-dictation-plugin. */
import type { EngineDescriptor } from "../contract.js";
import { soniox } from "./soniox.js";
import { tinyasr } from "./tinyasr.js";

export { soniox, tinyasr };

/** All files any registered engine may ask for. */
export function allAssets(descriptors: readonly EngineDescriptor[]) {
  return descriptors.flatMap((d) => Object.values(d.assets ?? {}).flat());
}
