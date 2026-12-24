/**
 * Backend provenance of committed `.blend` files (design D9): `<name>.blend.craft.json` holds the backend and the
 * content hash. Native refuses anything but a matching `native` sidecar; WASM refuses only a `native` one.
 *
 * See change: port-blender-craft-skills.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { ToolError } from "../errors.js";
import { confineExisting, type OutputFile } from "../mcp/workspace.js";
import type { CraftBackend } from "./manifest.js";

const SUFFIX = ".craft.json";
const isBlend = (name: string): boolean => name.toLowerCase().endsWith(".blend");
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** `files` plus one sidecar per `.blend`; a script-written file cannot stand in for a sidecar. */
export function withSidecars(files: readonly OutputFile[], backend: CraftBackend): OutputFile[] {
  const sidecars = files
    .filter((f) => isBlend(f.key))
    .map((f) => ({ key: `${f.key}${SUFFIX}`, bytes: new Uint8Array(Buffer.from(`${JSON.stringify({ backend, sha256: sha256(f.bytes) })}\n`, "utf8")) }));
  const names = new Set(sidecars.map((s) => s.key));
  return [...files.filter((f) => !names.has(f.key)), ...sidecars];
}

function readSidecar(root: string, rel: string): { backend?: unknown; sha256?: unknown } | undefined {
  try {
    const doc: unknown = JSON.parse(fs.readFileSync(confineExisting(root, `${rel}${SUFFIX}`).real, "utf8"));
    return doc !== null && typeof doc === "object" ? doc : undefined;
  } catch {
    return undefined;
  }
}

/** Why `backend` must not open this `.blend`; `undefined` when it may. */
function refusal(side: ReturnType<typeof readSidecar>, bytes: Uint8Array, backend: CraftBackend): string | undefined {
  if (backend === "wasm") return side?.backend === "native" ? "it was written by the native backend" : undefined;
  if (!side) return "its origin is unknown (no sidecar)";
  if (side.backend !== "native") return "it was written by the wasm backend";
  return side.sha256 === sha256(bytes) ? undefined : "it changed since blender_craft wrote it";
}

/** Refuse `.blend` inputs of the other backend (or, on native, of unknown origin). */
export function checkSidecars(root: string, inputs: Record<string, Uint8Array>, backend: CraftBackend): void {
  for (const [rel, bytes] of Object.entries(inputs).filter(([name]) => isBlend(name))) {
    const why = refusal(readSidecar(root, rel), bytes, backend);
    if (why) throw new ToolError("backend-mismatch", `${rel}: the ${backend} backend cannot open this .blend, ${why}. Stay on one backend per workflow, or hand over a GLB`);
  }
}
