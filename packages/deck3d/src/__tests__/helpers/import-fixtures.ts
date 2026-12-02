/**
 * pptx-import deck fixtures shared by `import.test.ts` and `import.budget.test.ts`.
 * See change: migrate-budget-assertions (B-deck3d-05).
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPptx } from "./pptx.js";

/** Env with an empty `PATH`: no local tools are reachable from the importer. */
export const NO_PATH = { PATH: "" };

export function tmp(): string {
  return mkdtempSync(join(tmpdir(), "deck3d-pptx-"));
}

export function writeDeck(dir: string, spec: Parameters<typeof buildPptx>[0], name = "talk.pptx"): string {
  const p = join(dir, name);
  writeFileSync(p, buildPptx(spec));
  return p;
}
