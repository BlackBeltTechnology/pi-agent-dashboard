/**
 * Dashboard-side copy of pi's two `models.json` checks, so a block is refused
 * (or skipped) for the same reason pi would refuse it.
 *
 *   Layer 1 — pi's schema: `ModelConfig.load(path)` from the INSTALLED pi
 *     (`<pi>/dist/core/model-config.js`, loaded by resolved file path: the
 *     package `exports` map only exposes `.`). An import failure throws
 *     `ValidatorMissingError`; callers fail closed.
 *   Layer 2 — pi's composer rules (`provider-composer.js` `applyModelsJson`):
 *     a block with no customising field, and an added model with no `baseUrl`
 *     anywhere. Ported, parity-tested against pi's real composer.
 *
 * See change: add-provider-advanced-settings (D3, D4, tasks 1.2 / 1.6 / 1.7).
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";

const PI_PACKAGE = "@earendil-works/pi-coding-agent";
const MODEL_CONFIG_REL = join("dist", "core", "model-config.js");

/** The validator could not be loaded; callers fail closed (HTTP 503 `validator_missing`). */
export class ValidatorMissingError extends Error {
  code = "validator_missing";
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ValidatorMissingError";
  }
}

let overridePath: string | null = null;

/** Test seam: point the validator at another `model-config.js` path. `null` restores the default. */
export function _setPiModelConfigPathForTests(path: string | null): void {
  overridePath = path;
}

/** Directory of the installed pi package: `import.meta.resolve` first, else a `node_modules` walk-up. */
function findPiPackageDir(): string | null {
  try {
    if (typeof import.meta.resolve === "function") {
      let dir = dirname(fileURLToPath(import.meta.resolve(PI_PACKAGE)));
      for (let i = 0; i < 4; i++, dir = dirname(dir)) {
        if (existsSync(join(dir, "package.json")) && existsSync(join(dir, "dist"))) return dir;
      }
    }
  } catch {
    // fall through to the walk-up
  }
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = join(dir, "node_modules", ...PI_PACKAGE.split("/"));
    if (existsSync(join(candidate, "package.json"))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Absolute path of the installed pi's `dist/core/model-config.js` (resolved by file path). */
export function resolvePiModelConfigPath(): string {
  if (overridePath) return overridePath;
  const dir = findPiPackageDir();
  return resolve(dir ?? join("node_modules", ...PI_PACKAGE.split("/")), MODEL_CONFIG_REL);
}

interface PiModelConfig {
  load(path: string): Promise<{ error?: string }>;
}

async function loadModelConfig(): Promise<PiModelConfig> {
  const path = resolvePiModelConfigPath();
  try {
    if (!existsSync(path)) throw new Error(`not found: ${path}`);
    const mod = (await import(/* @vite-ignore */ pathToFileURL(path).href)) as { ModelConfig?: PiModelConfig };
    if (typeof mod.ModelConfig?.load !== "function") throw new Error("ModelConfig.load is not exported");
    return mod.ModelConfig;
  } catch (err) {
    throw new ValidatorMissingError(`pi validator unavailable: ${(err as Error).message}`, { cause: err });
  }
}

/** pi layer 1 on a file: `ModelConfig.load(path).error`. Throws `ValidatorMissingError` when pi cannot be loaded. */
export async function validateModelsJsonFile(path: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const ModelConfig = await loadModelConfig();
  const config = await ModelConfig.load(path);
  return config.error ? { ok: false, message: config.error } : { ok: true };
}

/**
 * pi layer 2 (`applyModelsJson`): returns pi's message, or `null` when the block passes.
 * `isBuiltIn` — a built-in's own models supply the default `baseUrl`, so an added model
 * needs none of its own there.
 */
export function checkComposerRules(providerId: string, block: ProviderBlock, isBuiltIn: boolean): string | null {
  const b = block as Record<string, unknown>;
  if (b.oauth && !b.baseUrl) return `Provider ${providerId}: "baseUrl" is required when "oauth" is set.`;
  const overrides = b.modelOverrides;
  const hasOverrides = typeof overrides === "object" && overrides !== null && Object.keys(overrides).length > 0;
  const models = Array.isArray(b.models) ? (b.models as Array<Record<string, unknown>>) : [];
  if (
    !models.length &&
    !b.baseUrl &&
    !b.headers &&
    !b.compat &&
    !hasOverrides &&
    !b.apiKey &&
    !b.oauth &&
    b.authHeader === undefined
  ) {
    return `Provider ${providerId}: must specify "baseUrl", "headers", "compat", "modelOverrides", or "models".`;
  }
  if (!isBuiltIn && !b.baseUrl && models.some((m) => !m.baseUrl)) {
    return `Provider ${providerId}: "baseUrl" is required when defining custom models.`;
  }
  return null;
}

export interface BlockError {
  provider: string;
  message: string;
}

/**
 * Validate every block on its own (both layers), so one bad block does not
 * take the rest with it. Writes temp files only when the whole set fails pi's
 * schema. Throws `ValidatorMissingError` when pi cannot be loaded.
 */
export async function validateProviderBlocks(
  blocks: Record<string, ProviderBlock>,
  isBuiltIn: (providerId: string) => boolean,
): Promise<{ valid: Record<string, ProviderBlock>; errors: BlockError[] }> {
  const valid: Record<string, ProviderBlock> = {};
  const errors: BlockError[] = [];
  const ids = Object.keys(blocks);
  if (ids.length === 0) return { valid, errors };

  const dir = mkdtempSync(join(tmpdir(), "pi-dash-blocks-"));
  try {
    const check = async (subset: Record<string, ProviderBlock>) => {
      const file = join(dir, "models.json");
      writeFileSync(file, JSON.stringify({ providers: subset }));
      return validateModelsJsonFile(file);
    };
    const all = await check(blocks);
    for (const id of ids) {
      if (!all.ok) {
        const one = await check({ [id]: blocks[id] });
        if (!one.ok) {
          errors.push({ provider: id, message: one.message });
          continue;
        }
      }
      const rule = checkComposerRules(id, blocks[id], isBuiltIn(id));
      if (rule) errors.push({ provider: id, message: rule });
      else valid[id] = blocks[id];
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { valid, errors };
}
