/**
 * Jolteon backend argv (design D3, scene-rendering "Jolteon backend"): exactly
 * `["render", glb, "--mode", fast|pt, "--res", "WxH", "--spp", N, "--env", P, "--ev", E, "--out", png]`.
 * Two-token `--ev E`: Jolteon `211fdc4` silently ignores `--ev=E`, and its parser takes the next token as
 * the value, so a negative E is safe. Jolteon runs in its default `--strict` mode: an oracle failure (e.g. an
 * unconverged frame at low spp) exits 1 → `render-failed` (kept on purpose). `preview` → `fast`, `final` → `pt`.
 *
 * `JOLTEON_ENV_PRESETS` is the accepted `env` list, copied from `jolteon --help` at upstream `211fdc4`
 * (design "Open Questions"); re-check it when the pin moves (task 4.3 follow-up).
 *
 * See change: add-sculta-modelling (task 3.2).
 */
import type { RenderParams } from "./params.js";

export const DEFAULT_ENV = "studio_soft";
export const JOLTEON_ENV_PRESETS: readonly string[] = [
  DEFAULT_ENV,
  "studio_3point",
  "product_dark_rim",
  "arch_overcast",
  "clear_day_sky",
  "golden_hour_sky",
  "sky",
];

export function jolteonArgv(glb: string, out: string, p: RenderParams): string[] {
  return [
    "render",
    glb,
    "--mode",
    p.mode === "final" ? "pt" : "fast",
    "--res",
    `${p.width}x${p.height}`,
    "--spp",
    String(p.samples),
    "--env",
    p.env,
    "--ev",
    String(p.ev),
    "--out",
    out,
  ];
}
