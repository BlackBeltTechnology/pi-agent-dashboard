/**
 * Registers every tutorial specimen with the SDK `<Specimen>` slot and exposes the shot-fallback list.
 * Client-owned specimens come from `@blackbelt-technology/pi-dashboard-web/specimens`; plugin-owned ones are
 * contributed by the plugins themselves (`./plugin-specimens`, discovered by glob). Ids here are the `<Specimen of=…>` ids content authors use.
 * See change: add-welcome-tutorial (tasks 5.2, 5.3).
 */
import { CLIENT_SPECIMENS, FALLBACK_TO_SHOT, type ShotFallback } from "@blackbelt-technology/pi-dashboard-web/specimens";
import { registerSpecimens, type SpecimenRegistry } from "../sdk";
import { PLUGIN_SPECIMENS } from "./plugin-specimens";

/** Every registered specimen, by id. */
export const SPECIMENS: SpecimenRegistry = { ...CLIENT_SPECIMENS, ...PLUGIN_SPECIMENS };

/** Figures that cannot render standalone: use `<Shot id={shot}>` instead (id + reason). */
export const fallbackToShot: readonly ShotFallback[] = FALLBACK_TO_SHOT;

export function registerBuiltInSpecimens(): void {
  registerSpecimens(SPECIMENS);
}
