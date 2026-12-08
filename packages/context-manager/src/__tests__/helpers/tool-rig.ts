// Shared rig of the tool suites (K7/K10): drive `context_search` / `context_get` / `kb_*` through the fake-pi
// runner, write a kb docs project, stub scopes. See change: context-manager-kernel (tasks 9.1–9.9g).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { kernelExtension } from "./chassis-fixtures.js";
import { createFakePi, type FakeExtension, type FakePi } from "./fake-pi.js";
import { kbFake } from "./kb-rig.js";
import { body, type LessonsRig } from "./lessons-rig.js";
import { providerExtension } from "./provider-rig.js";

export interface ToolResult {
  content: { type: string; text: string }[];
  details: Record<string, any>;
}
export const textOf = (r: unknown): string => ((r as ToolResult).content ?? []).map((c) => c.text).join("\n");
export const detailsOf = (r: unknown): Record<string, any> => (r as ToolResult).details;

export const search = (fake: FakePi, params: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> => fake.callTool("context_search", params, signal) as Promise<ToolResult>;
export const get = (fake: FakePi, params: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> => fake.callTool("context_get", params, signal) as Promise<ToolResult>;
export const kbCall = (fake: FakePi, tool: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> => fake.callTool(tool, params, signal) as Promise<ToolResult>;

/** `<root>/.pi/dashboard/knowledge_base.json` with the given source refs (and the db under `.pi/dashboard/kb`). */
export function writeKbConfig(root: string, refs: string[], extra: Record<string, unknown> = {}): void {
  mkdirSync(join(root, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(root, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: refs.map((ref) => ({ ref })), dbPath: ".pi/dashboard/kb/index.db", ...extra }));
}

/** A markdown file under `<root>`, with sections `{heading: text}` (each body long enough to stay its own chunk). */
export function writeDoc(root: string, rel: string, title: string, sections: Record<string, string> = {}): string {
  const file = join(root, rel);
  mkdirSync(join(file, ".."), { recursive: true });
  const parts = [`# ${title}`, body(title)];
  for (const [h, t] of Object.entries(sections)) parts.push(`## ${h}`, body(t));
  writeFileSync(file, `${parts.join("\n")}\n`);
  return file;
}

/** Kernel + the real kb-extension on `rig.root`. */
export async function bootReal(rig: LessonsRig, extensions?: FakeExtension[]): Promise<FakePi> {
  const fake = createFakePi({ cwd: rig.root, extensions: extensions ?? [kernelExtension(rig.loadDir), kbFake()] });
  await fake.start();
  return fake;
}

/** Kernel + a stub provider record bound as `kb-extension` (no real kb). */
export async function bootStub(rig: LessonsRig, record: () => Record<string, unknown>): Promise<FakePi> {
  const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), providerExtension("kb-extension", record)] });
  await fake.start();
  return fake;
}

export const hit = (scope: string, path: string, over: Record<string, unknown> = {}) => ({
  root: scope,
  path,
  headingPath: `${path} > Section`,
  chunkId: `${scope}:${path}`,
  docType: "doc",
  score: -1,
  snippet: `snippet of ${path}`,
  ...over,
});
