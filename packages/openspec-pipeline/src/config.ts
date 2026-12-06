/**
 * Placeholder for `openspec-pipeline config` — the resolver lands in a later group of change
 * add-portable-openspec-pipeline (module path and `main` signature are stable). Until then
 * it only reports the one outcome that is already final: no `.pi/openspec-pipeline.json`
 * → exit 3 naming `setup-openspec-pipeline`.
 */
import fs from "node:fs";
import path from "node:path";

export function main(_argv: string[]): number {
  if (!fs.existsSync(path.join(process.cwd(), ".pi", "openspec-pipeline.json"))) {
    process.stderr.write("openspec-pipeline config: .pi/openspec-pipeline.json not found — run setup-openspec-pipeline\n");
    return 3;
  }
  process.stderr.write("openspec-pipeline config: not implemented in this build\n");
  return 2;
}
