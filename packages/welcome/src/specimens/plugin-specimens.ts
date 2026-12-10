/**
 * Plugin-contributed specimens, discovered by convention: any `packages/<name>/src/specimens.tsx` exporting
 * `specimens` (contract: `dashboard-plugin-runtime/specimens`). The glob is resolved at build time, so the
 * tutorial names no plugin and imports none (plugin boundary); `scripts/specimen-build.mjs` derives the Tailwind
 * `@source` dirs from the same convention. See change: add-welcome-tutorial (task 5.3).
 */
import { defineSpecimen, type ErasedSpecimen, type ErasedSpecimenSpec } from "@blackbelt-technology/pi-dashboard-web/specimens";

const modules = import.meta.glob<{ specimens: Readonly<Record<string, ErasedSpecimenSpec>> }>("../../../*/src/specimens.tsx", { eager: true });

/** Registry entries for every spec the discovered modules export (duplicate ids across packages throw). */
function collectPluginSpecimens(mods: Readonly<Record<string, { specimens: Readonly<Record<string, ErasedSpecimenSpec>> }>>): Record<string, ErasedSpecimen> {
  const out: Record<string, ErasedSpecimen> = {};
  for (const [file, mod] of Object.entries(mods)) {
    for (const [id, spec] of Object.entries(mod.specimens)) {
      if (Object.hasOwn(out, id)) throw new Error(`[specimens] id "${id}" is contributed twice (second: ${file})`);
      out[id] = defineSpecimen(spec);
    }
  }
  return out;
}

export const PLUGIN_SPECIMENS: Readonly<Record<string, ErasedSpecimen>> = collectPluginSpecimens(modules);
