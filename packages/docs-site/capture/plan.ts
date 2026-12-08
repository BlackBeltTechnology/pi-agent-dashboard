/**
 * Capture planning — pure. Decides how many harnesses boot and what each one
 * captures: one per seed profile (for that profile's still targets, including
 * the mobile stills of walk targets) plus one per walk (design D3).
 * Seam: `planCapture`. See change: add-public-docs-animated-tutorials.
 */

import type { FeatureNode, SeedProfile, ShotTarget, ViewportId } from "../src/docs-registry.js";
import type { PluginsFixture } from "../src/registry-validate.js";

export interface ProfileDef {
  id: SeedProfile;
  /** Boot-time env for the harness (plugin fakes). Empty for the built-ins. */
  env: Record<string, string>;
  /** Plugin packages enabled before boot (the same set in every profile). */
  enable: string[];
  /** `first-run*` profiles start with an empty session store. */
  emptyStore: boolean;
}

export interface BootTarget {
  name: string;
  viewports: ViewportId[];
  mode: "still" | "walk";
}

export interface Boot {
  kind: "profile" | "walk";
  profile: SeedProfile;
  targets: BootTarget[];
}

export interface CapturePlan {
  boots: Boot[];
}

const BUILT_IN: SeedProfile[] = ["default", "first-run", "first-run-project"];

export function profileDefs(fixture: PluginsFixture): ProfileDef[] {
  const enable = fixture.enable.map((e) => e.package);
  const built = BUILT_IN.map<ProfileDef>((id) => ({ id, env: {}, enable, emptyStore: id !== "default" }));
  const plugin = fixture.enable
    .filter((e) => e.env && Object.keys(e.env).length > 0)
    .map<ProfileDef>((e) => ({ id: `plugin:${e.package}`, env: { ...e.env }, enable, emptyStore: false }));
  return [...built, ...plugin];
}

/** Session ids the store must hold before capture starts, per profile (design D3). */
export function expectedSessionIds(profile: SeedProfile, manifestIds: string[]): string[] {
  return profile === "first-run" || profile === "first-run-project" ? [] : manifestIds;
}

function allTargets(registry: FeatureNode[]): ShotTarget[] {
  const out: ShotTarget[] = [];
  const visit = (n: FeatureNode): void => {
    out.push(...n.shots);
    for (const c of n.children ?? []) visit(c);
  };
  for (const n of registry) visit(n);
  return out;
}

const DEFAULT_VIEWPORTS: ViewportId[] = ["desktop", "mobile"];

/**
 * Group targets into boots. Profile boots come first in `profiles` order, then
 * one boot per walk in registry order. `only` narrows to the named targets.
 */
export function planCapture(registry: FeatureNode[], profiles: ProfileDef[], only?: string[]): CapturePlan {
  const known = new Set<string>(profiles.map((p) => p.id));
  const stills = new Map<SeedProfile, BootTarget[]>();
  const walks: Boot[] = [];
  for (const t of allTargets(registry)) {
    if (only && !only.includes(t.name)) continue;
    const profile = t.walk?.seed ?? t.seed ?? "default";
    if (!known.has(profile)) throw new Error(`target ${t.name}: unknown seed profile ${profile}`);
    const viewports = t.viewports ?? DEFAULT_VIEWPORTS;
    const stillViewports = t.walk ? viewports.filter((v) => v !== "desktop") : viewports;
    if (stillViewports.length > 0) {
      const list = stills.get(profile) ?? [];
      list.push({ name: t.name, viewports: stillViewports, mode: "still" });
      stills.set(profile, list);
    }
    if (t.walk) walks.push({ kind: "walk", profile, targets: [{ name: t.name, viewports: ["desktop"], mode: "walk" }] });
  }
  const profileBoots = profiles.flatMap<Boot>((p) => {
    const targets = stills.get(p.id);
    return targets ? [{ kind: "profile", profile: p.id, targets }] : [];
  });
  return { boots: [...profileBoots, ...walks] };
}
