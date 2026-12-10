/**
 * Specimen definition API (welcome tutorial, design D7). A specimen = a real component + typed fixtures + the
 * environment (mock REST routes, plugin configs, sessions, URL) it needs; the contract types live in
 * `dashboard-plugin-runtime/specimens` so plugin packages can contribute specimens without importing the client.
 * `defineSpecimen` wraps the component in `SpecimenProvider` lazily, so the registry stays light and each
 * specimen is its own chunk. The output shape is structurally the welcome SDK's `RegisteredSpecimen`
 * (the SDK cannot be imported here: client → welcome would be circular).
 * See change: add-welcome-tutorial (tasks 5.2, 5.3).
 */
import type { SpecimenSpec } from "@blackbelt-technology/dashboard-plugin-runtime/specimens";
import { type ComponentType, useMemo } from "react";

export type { SpecimenEnvSpec, SpecimenSpec } from "@blackbelt-technology/dashboard-plugin-runtime/specimens";

/** Props the host (welcome SDK `<Specimen>`) hands every specimen: fixture + the live theme/language. */
export interface SpecimenRenderProps<F> {
  fixture: F;
  mode: "light" | "dark";
  themeName: string;
  lang: string;
}

/** Type-erased registry entry (fixture type erased in `defineSpecimen`, the one cast). */
export interface ErasedSpecimen {
  fixtures: Readonly<Record<string, unknown>>;
  /** See `SpecimenSpec.exclusive`. */
  exclusive?: boolean;
  load: () => Promise<{ default: ComponentType<SpecimenRenderProps<unknown>> }>;
}

export function defineSpecimen<F>(spec: SpecimenSpec<F>): ErasedSpecimen {
  const load = async (): Promise<{ default: ComponentType<SpecimenRenderProps<F>> }> => {
    const [{ default: Inner }, { SpecimenProvider }] = await Promise.all([spec.load(), import("./SpecimenProvider.js")]);
    function Wrapped({ fixture, mode, themeName, lang }: SpecimenRenderProps<F>) {
      const env = useMemo(() => spec.env?.(fixture) ?? {}, [fixture]);
      return (
        <SpecimenProvider mode={mode} themeName={themeName} lang={lang} env={env}>
          <Inner fixture={fixture} />
        </SpecimenProvider>
      );
    }
    return { default: Wrapped };
  };
  return { fixtures: spec.fixtures, exclusive: spec.exclusive, load } as unknown as ErasedSpecimen;
}
