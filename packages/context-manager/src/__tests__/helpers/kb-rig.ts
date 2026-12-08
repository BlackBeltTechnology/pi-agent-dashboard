// Shared rig of the handover suites (K4): the real kb-extension as a fake extension,
// the kernel beside it in either load order, and helpers that drive tool calls and
// read what the guard said. See change: context-manager-kernel (tasks 6.1, 6.2, 6.4).
import kbExtension, { type KbExtensionOptions } from "../../../../kb-extension/src/extension.js";
import { kernelExtension } from "./chassis-fixtures.js";
import { type FakeExtension, type FakePi, fromPiFactory } from "./fake-pi.js";

/** The real kb-extension (its own `loadConfig(process.cwd())` and guard defaults). */
export const kbFake = (options?: KbExtensionOptions): FakeExtension =>
  fromPiFactory("kb", ((pi: Parameters<typeof kbExtension>[0]) => kbExtension(pi, options)) as never);

/** `[kernel, kb]` and `[kb, kernel]`: the two load orders. */
export const loadOrders = (loadDir: string, options?: KbExtensionOptions): [string, FakeExtension[]][] => [
  ["kernel first", [kernelExtension(loadDir), kbFake(options)]],
  ["kb first", [kbFake(options), kernelExtension(loadDir)]],
];

export const GUARD_TEXT = "3 consecutive searches without consulting the knowledge base";
export const DOCTRINE_MARK = "── dox doctrine ──";

const textOf = (content: unknown): string => (Array.isArray(content) ? (content as { text?: string }[]).map((c) => c.text ?? "").join("\n") : "");

/** One tool invocation through pi's `tool_call` then `tool_result`; returns the text the model would see. */
export async function runTool(fake: FakePi, id: string, toolName: string, input: Record<string, unknown>): Promise<string> {
  const blocked = await fake.toolCall({ toolName, toolCallId: id, input });
  if (blocked?.block) return `BLOCKED ${blocked.reason}`;
  const composed = await fake.toolResult({ toolName, toolCallId: id, input, content: [{ type: "text", text: "ok" }], isError: false });
  return composed ? textOf(composed.content) : "ok";
}

/** Three consecutive `rg` bash calls; the texts of the three results. */
export const searchChain = async (fake: FakePi, prefix: string): Promise<string[]> => {
  const out: string[] = [];
  for (let i = 0; i < 3; i++) out.push(await runTool(fake, `${prefix}-${i}`, "bash", { command: "rg needle ." }));
  return out;
};

export const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1;
