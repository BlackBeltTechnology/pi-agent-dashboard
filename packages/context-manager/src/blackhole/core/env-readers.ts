// Part of the pi-blackhole fork; not upstream code.
/**
 * Env readers moved out of upstream's settings-framework config module
 * (`config.ts:542-555`) when that framework was dropped (design B2/B8). Same semantics: `1/true/yes/on`,
 * `0/false/no/off`, positive `parseInt`, else the fallback.
 */

export function readBooleanEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (["1", "true", "yes", "on"].includes(raw)) return true;
  if (["0", "false", "no", "off"].includes(raw)) return false;
  return fallback;
}

export function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
