// Shared fixtures for the kb query-worker tool-surface suites (`query-worker-tools.test.ts`, blocking, and
// `query-worker-tools.budget.test.ts`, budget lane): tool loader against a fake pi, and the indexed two-root
// project. See change: bound-kb-proximity-search; migrate-budget-assertions (M-kbx-03).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import kbExtension from "../../extension.js";
import { closeKbForCwd, createReindexState, reindexNow } from "../../reindex.js";

type Res = { content: { type: string; text: string }[]; details: Record<string, unknown> };
export type Tool = { execute: (id: string, p: Record<string, unknown>, s: AbortSignal | undefined, u: undefined, ctx: { cwd: string }) => Promise<Res> };
export type Handler = (event: unknown, ctx?: unknown) => Promise<unknown>;
export const FAKE = new URL("../../../../kb/src/__tests__/helpers/fake-query-worker.mjs", import.meta.url);

export function load(ext: typeof kbExtension = kbExtension) {
  const tools = new Map<string, Tool>();
  const handlers = new Map<string, Handler[]>();
  const pi = {
    registerTool: (t: Tool & { name: string }) => tools.set(t.name, t),
    on: (ev: string, h: Handler) => handlers.set(ev, [...(handlers.get(ev) ?? []), h]),
  } as unknown as Parameters<typeof kbExtension>[0];
  ext(pi);
  return { search: tools.get("kb_search")!, get: tools.get("kb_get")!, handlers };
}

export const body = (s: string) => `${s} — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.`;
/** Two-root project (+ colliding AGENTS.md path) with ≥ 20 docs, indexed. */
export async function setupProject(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "kb-qw-tools-"));
  mkdirSync(join(dir, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(
    join(dir, ".pi", "dashboard", "knowledge_base.json"),
    JSON.stringify({ sources: [{ ref: "docs" }, { ref: "packages/a" }, { ref: "packages/b" }], dbPath: ".pi/dashboard/kb/index.db" }),
  );
  mkdirSync(join(dir, "docs"), { recursive: true });
  for (let i = 0; i < 22; i++) {
    writeFileSync(join(dir, "docs", `guide-${i}.md`), `# Guide ${i}\n${body(`token rotation guide ${i} explains the refresh flow`)}\n## Details ${i}\n${body(`principal resolution details ${i} for the interceptor`)}\n`);
  }
  for (const p of ["a", "b"]) {
    mkdirSync(join(dir, "packages", p), { recursive: true });
    writeFileSync(join(dir, "packages", p, "AGENTS.md"), `# DOX ${p}\n| File | Purpose |\n|---|---|\n| \`x.ts\` | ${body(`token interceptor module ${p}`)} |\n`);
  }
  const state = createReindexState();
  await reindexNow(state, dir);
  closeKbForCwd(state, dir);
  return dir;
}
