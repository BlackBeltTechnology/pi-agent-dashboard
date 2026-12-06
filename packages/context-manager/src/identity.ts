// Overlap detection by package identity (never by tool name). A registered tool
// belongs to an old context package when its `sourceInfo.source` is `npm:<name>`
// (any version) or its `sourceInfo.path` resolves upward to a package.json whose
// `name` is one of OLD_PACKAGES. Resolutions are cached per path and directory.
// See change: context-manager-kernel (task 4.4).
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

export const OLD_PACKAGES: readonly string[] = ["pi-hermes-memory", "pi-blackhole", "context-mode"];

export interface SourceInfoLike {
  source?: string;
  path?: string;
}

export interface ToolInfoLike {
  name: string;
  parameters?: unknown;
  sourceInfo?: SourceInfoLike;
}

/** The old package a tool belongs to, and where the match came from. */
export interface Overlap {
  pkg: string;
  tool: string;
  source: string;
  path: string | undefined;
}

/** Directory → name of the nearest package.json at or above it (`null`: none found). */
export type IdentityCache = Map<string, string | null>;

export const createIdentityCache = (): IdentityCache => new Map();
/** Process-wide cache: package.json files do not change under a running process in practice. */
export const sharedIdentityCache: IdentityCache = createIdentityCache();

/** `npm:name`, `npm:name@1.2.3`, `npm:@scope/name@1.2.3` → the package name. */
function npmName(source: string): string | undefined {
  if (!source.startsWith("npm:")) return undefined;
  const spec = source.slice(4);
  const at = spec.lastIndexOf("@");
  return at > 0 ? spec.slice(0, at) : spec;
}

/**
 * `name` of the nearest package.json at or above `file`; synthetic (non-absolute) paths have none.
 * Every directory walked is cached with the result, so sibling paths share one walk.
 * `existsSync` first: a failed `readFileSync` throws, which is slow under test runners.
 */
function packageNameAbove(file: string, cache: IdentityCache): string | null {
  if (!isAbsolute(file)) return null;
  const walked: string[] = [];
  let found: string | null = null;
  for (let dir = file; ; dir = dirname(dir)) {
    const cached = cache.get(dir);
    if (cached !== undefined) {
      found = cached;
      break;
    }
    walked.push(dir);
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        const name = (JSON.parse(readFileSync(manifest, "utf8")) as { name?: unknown }).name;
        if (typeof name === "string") {
          found = name;
          break;
        }
      } catch {
        // unreadable or invalid package.json: keep walking up
      }
    }
    if (dirname(dir) === dir) break;
  }
  for (const dir of walked) cache.set(dir, found);
  return found;
}

/** The first registered tool that belongs to an old package, if any. */
export function findOverlap(tools: readonly ToolInfoLike[], cache: IdentityCache = sharedIdentityCache): Overlap | undefined {
  for (const tool of tools) {
    const { source, path } = tool.sourceInfo ?? {};
    const npm = source === undefined ? undefined : npmName(source);
    const pkg = npm !== undefined && OLD_PACKAGES.includes(npm) ? npm : path === undefined ? null : packageNameAbove(path, cache);
    if (pkg && OLD_PACKAGES.includes(pkg)) return { pkg, tool: tool.name, source: source ?? "(unknown)", path };
  }
  return undefined;
}
