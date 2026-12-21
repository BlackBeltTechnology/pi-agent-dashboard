/**
 * Re-mirror an `@role` dashboard default into pi's settings.json when the
 * role default's RESOLUTION moves (preset load, role edit), never otherwise.
 *
 * Keeps the last alias-default resolution in memory: every mirror write
 * (Settings save, drift repair, re-mirror) updates it via `noteMirrorWrite`;
 * `seed()` records it WITHOUT writing. The alias resolves through the host
 * `model.aliases` facade (read per call), so the server seeds on the FIRST
 * registration of the `@` alias provider (not at start, when the provider is
 * not loaded yet); a `remirror()` before any seed only seeds. So an unrelated
 * role edit, a no-op preset load or a restart never rewrites pi's file — a
 * model the user picked interactively in pi survives until the default's
 * resolution itself moves.
 *
 * Exposed to plugins as `host.remirrorPiDefaults` / `host.defaultModelRef`.
 * See change: default-model-follows-role (design D4, D5),
 * extract-roles-from-core (D4).
 */
import type { AliasExpander } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import type { FsDeps } from "@blackbelt-technology/pi-dashboard-shared/pi-agent-settings-lock.js";
import { modelAliases } from "./model-aliases.js";
import { type DashboardDefaults, mirrorDefaultsToPi, resolveAliasDefault } from "./pi-agent-settings.js";

export interface PiDefaultRemirrorDeps {
  readDashboardConfig: () => DashboardDefaults;
  /** Alias expander, read per call. Default: the host `model.aliases` facade. */
  aliases?: () => AliasExpander;
  fsDeps?: FsDeps;
  log?: (msg: string) => void;
}

export interface PiDefaultRemirror {
  /** Record the current resolution without writing (first `@` provider registration). */
  seed(): void;
  /** Record the current resolution after any mirror write (save, drift repair). */
  noteMirrorWrite(): void;
  /** Re-resolve; mirror only when the resolution differs from the recorded one (before any seed: seed only). */
  remirror(): Promise<void>;
  /** The persisted `defaultModel` when it is an alias ref, else `undefined`. */
  defaultModelRef(): string | undefined;
}

export function createPiDefaultRemirror(deps: PiDefaultRemirrorDeps): PiDefaultRemirror {
  const aliases = deps.aliases ?? modelAliases;
  const log = deps.log ?? ((msg: string) => console.log(msg));
  let last: string | undefined;
  let seeded = false;

  /** Resolution key of the current alias default; `undefined` for a concrete default. */
  const currentKey = (): string | undefined => {
    const r = resolveAliasDefault(deps.readDashboardConfig(), aliases());
    if (!r) return undefined;
    if ("unresolved" in r) return `unresolved:@${r.alias}`;
    return `${r.provider}/${r.id}:${r.level ?? ""}`;
  };
  const record = () => {
    last = currentKey();
    seeded = true;
  };

  return {
    seed: record,
    noteMirrorWrite: record,
    async remirror() {
      if (!seeded) {
        record(); // no baseline yet: seed, never write
        return;
      }
      const now = currentKey();
      if (now === undefined || now === last) {
        last = now;
        return;
      }
      const ref = deps.readDashboardConfig().defaultModel;
      const r = await mirrorDefaultsToPi(deps.readDashboardConfig, ["defaultModel", "defaultThinkingLevel"], deps.fsDeps, aliases());
      if (r.ok) {
        last = now;
        log(`[pi-settings] role default ${ref} re-mirrored → ${r.skipped ? `skipped: ${r.skipped}` : now}`);
      } else {
        log(`[pi-settings] role default ${ref} re-mirror failed: ${r.error}`);
      }
    },
    defaultModelRef() {
      const v = (deps.readDashboardConfig().defaultModel ?? "").trim();
      return v.startsWith("@") ? v : undefined;
    },
  };
}

/**
 * `onFirstRegister` hook for the host alias registry: the FIRST registration of
 * the `@` provider seeds `remirror` (no write). The registry never re-runs it on
 * a same-plugin re-register, so a resolution that moved meanwhile still mirrors.
 */
export function seedOnFirstAtProvider(remirror: Pick<PiDefaultRemirror, "seed">): (prefix: string) => void {
  return (prefix) => {
    if (prefix === "@") remirror.seed();
  };
}

// ── Process-wide instance (set by server.ts; routes note their mirror writes) ──

let active: PiDefaultRemirror | null = null;

export function setActivePiDefaultRemirror(r: PiDefaultRemirror | null): void {
  active = r;
}

/** Call after any successful dashboard→pi mirror. No-op before server start. */
export function notePiMirrorWrite(): void {
  active?.noteMirrorWrite();
}
