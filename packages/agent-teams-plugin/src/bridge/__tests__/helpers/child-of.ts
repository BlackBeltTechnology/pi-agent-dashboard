/**
 * A real `TeammateSpawn` and a real faux-provider child over its command, shared by the blocking
 * `inproc-child-guards.test.ts` and its budget copy `inproc-child-guards.budget.test.ts`.
 * See change: migrate-budget-assertions (X-teams-01).
 */
import { expect } from "vitest";
import { fauxAssistantMessage, startFauxChild } from "../../../__tests__/harness/faux-child.js";
import type { ChildWorld } from "../../../__tests__/harness/inproc-child-env.js";

export const done = fauxAssistantMessage("done");

/** A real `TeammateSpawn` and a real child over its command; `allowlist` = the package's post-load narrowing. */
export async function childOf(w: ChildWorld, name: string, script: unknown[], args: Record<string, unknown> = {}, over: { allowlist?: boolean; extra?: Array<(pi: never) => void>; noExtensions?: boolean; discovered?: Record<string, string> } = {}) {
  const { result, command } = await w.spawn(name, args);
  expect(result.ok, JSON.stringify(result)).toBe(true);
  const spec = (command as NonNullable<typeof command>).spec;
  const child = await startFauxChild({
    extensionFactories: [w.extensionOf(name), ...((over.extra ?? []) as never[])],
    script,
    ...(over.allowlist === false || !spec.tools ? {} : { allowlist: spec.tools }),
    ...(over.noExtensions ? { noExtensions: true } : {}),
    ...(over.discovered ? { discovered: over.discovered } : {}),
    noContextFiles: spec.noContextFiles,
  });
  return { child, spec, command: command as NonNullable<typeof command> };
}
