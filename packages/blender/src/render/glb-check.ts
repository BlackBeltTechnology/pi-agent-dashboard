/**
 * `checkGlbSelfContained` (scene-rendering "Self-contained GLB input only", design D3): parse a binary
 * glTF's 12-byte header and first (JSON) chunk, fail-closed. Any parse error, a header length that is not
 * the file size, or any `images[].uri` / `buffers[].uri` that is not a `data:` URI → `unsupported-format`.
 * A buffer without `uri` (the GLB BIN chunk) is allowed. Runs on `render` `input` and on the scene hand-off.
 * The `.gltf` check in `mcp/tools.ts` passes binary GLB silently, so it is not reused here.
 *
 * See change: add-sculta-modelling (task 3.1).
 */
import { ToolError } from "../errors.js";

const MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"

function reject(label: string, why: string): never {
  throw new ToolError("unsupported-format", `${label}: not a self-contained GLB (${why}); render takes a binary .glb whose images and buffers are embedded`);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: fail-closed header + chunk + uri checks, one reject per malformation.
export function checkGlbSelfContained(bytes: Uint8Array, label = "input"): void {
  if (bytes.byteLength < 20) reject(label, "file too short");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) reject(label, "no glTF magic");
  if (view.getUint32(4, true) !== 2) reject(label, "not glTF 2.0");
  const length = view.getUint32(8, true);
  if (length !== bytes.byteLength) reject(label, `header length ${length} differs from the file size ${bytes.byteLength}`);
  const chunkLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== CHUNK_JSON) reject(label, "first chunk is not JSON");
  if (20 + chunkLength > length) reject(label, "JSON chunk runs past the end of the file");
  let doc: unknown;
  try {
    doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(20, 20 + chunkLength)));
  } catch {
    reject(label, "unparseable JSON chunk");
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) reject(label, "JSON chunk is not an object");
  for (const group of ["images", "buffers"] as const) {
    const list = (doc as Record<string, unknown>)[group];
    if (list === undefined) continue;
    if (!Array.isArray(list)) reject(label, `"${group}" is not an array`);
    for (const item of list) {
      if (item === null || typeof item !== "object" || Array.isArray(item)) reject(label, `malformed ${group} entry`);
      const uri = (item as { uri?: unknown }).uri;
      if (uri === undefined) continue;
      if (typeof uri !== "string" || !uri.startsWith("data:")) {
        reject(label, `${group} references ${typeof uri === "string" ? JSON.stringify(uri.slice(0, 120)) : "a non-string uri"}`);
      }
    }
  }
}
