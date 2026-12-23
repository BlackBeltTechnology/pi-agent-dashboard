/**
 * The outdated warning (spec "Outdated tix warning", design D13). The newest published version comes from a file in the
 * user's cache. A background process refreshes it, so no command ever waits for the network.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Context } from "./context.js";

export const PACKAGE = "@blackbelt-technology/tix";
const DAY = 24 * 60 * 60 * 1000;

const SEMVER = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

/** The version comes from a registry and is printed, so its form is checked. */
export const isVersion = (text: unknown): text is string => typeof text === "string" && text.length <= 64 && SEMVER.test(text);

/** Order of two pre-release parts; numbers come before words. */
function comparePrerelease(a: string, b: string): number {
  const [p, q] = [a.split("."), b.split(".")];
  const at = p.findIndex((part, i) => part !== q[i]);
  if (at < 0 || at >= q.length) return p.length - q.length;
  const [m, n] = [/^\d+$/.test(p[at]), /^\d+$/.test(q[at])];
  if (m && n) return Number(p[at]) - Number(q[at]);
  if (m !== n) return m ? -1 : 1;
  return p[at] < q[at] ? -1 : 1;
}

/** Semver order: negative when `a` is older. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [SEMVER.exec(a), SEMVER.exec(b)];
  if (!x || !y) return 0;
  const differs = [1, 2, 3].find((i) => Number(x[i]) !== Number(y[i]));
  if (differs) return Number(x[differs]) - Number(y[differs]);
  // A version without a pre-release part is newer than one with it.
  return x[4] && y[4] ? comparePrerelease(x[4], y[4]) : Number(!x[4]) - Number(!y[4]);
}

/** Without `latest` nothing is known yet. */
export interface Known {
  latest?: string;
  checkedAt: number;
}

export function cacheFile({ env, home, platform }: Pick<Context, "env" | "home" | "platform">): string {
  const named = platform === "win32" ? env.LOCALAPPDATA : env.XDG_CACHE_HOME;
  const fallback = platform === "win32" ? join(home, "AppData", "Local") : join(home, ".cache");
  return join(named && isAbsolute(named) ? named : fallback, "tix", "latest.json");
}

/** An unreadable or odd file counts as missing. */
export function readKnown(path: string): Known | undefined {
  try {
    const { latest, checkedAt } = JSON.parse(readFileSync(path, "utf8")) as Partial<Known>;
    if (typeof checkedAt !== "number" || (latest !== undefined && !isVersion(latest))) return undefined;
    return { ...(latest === undefined ? {} : { latest }), checkedAt };
  } catch {
    return undefined;
  }
}

/** Other processes see the old file or the new one, never half of it. */
export function writeKnown(path: string, known: Known): boolean {
  const own = `${path}.${process.pid}`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(own, JSON.stringify(known));
    renameSync(own, path);
    return true;
  } catch {
    rmSync(own, { force: true });
    return false;
  }
}

/** One line to print when a newer version is known. Starts the refresh when the known one is a day old. */
export function outdatedWarning(ctx: Context): string | undefined {
  const { env, version } = ctx;
  if (env.CI || env.TIX_NO_UPDATE_CHECK === "1") return undefined;
  const path = cacheFile(ctx);
  const known = readKnown(path);
  const now = ctx.now();
  if (!known || now - known.checkedAt >= DAY || known.checkedAt > now) {
    // Recorded before the request, so that an offline machine and a burst of commands ask once a day.
    if (writeKnown(path, { ...known, checkedAt: now })) {
      const registry = env.npm_config_registry || "https://registry.npmjs.org";
      ctx.exec.background(fileURLToPath(new URL("./update-check.js", import.meta.url)), [registry, path], dirname(path));
    }
  }
  if (known?.latest === undefined || compareVersions(version, known.latest) >= 0) return undefined;
  return `warning: tix ${version} is outdated, ${known.latest} is available; update with \`npm install -g ${PACKAGE}@latest\``;
}
