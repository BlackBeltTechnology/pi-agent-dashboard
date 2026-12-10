// Copied from @earendil-works/pi-coding-agent 1.8.0 dist/core/compaction/utils.js (MIT).
/**
 * File-operation extraction helpers of pi's compaction (`createFileOps`,
 * `extractFileOpsFromMessage`, `addFileOp`). pi exports them from
 * `core/compaction/utils.js`, not from the package root, so the vendored
 * `prepareCompaction` (`prepare-compaction.ts`) needs its own copy. Logic is pi's,
 * typed for TypeScript; see `../FORK.md` ("pi-vendor") for the diff notes.
 */
import type { FileOperations } from "@earendil-works/pi-coding-agent";

export function createFileOps(): FileOperations {
  return {
    read: new Set<string>(),
    written: new Set<string>(),
    edited: new Set<string>(),
  };
}

function addFileOp(toolName: unknown, args: unknown, fileOps: FileOperations): void {
  const path = typeof (args as { path?: unknown } | undefined)?.path === "string" ? (args as { path: string }).path : undefined;
  if (!path) return;
  switch (toolName) {
    case "read":
      fileOps.read.add(path);
      break;
    case "write":
      fileOps.written.add(path);
      break;
    case "edit":
      fileOps.edited.add(path);
      break;
  }
}

/**
 * Extract file operations from tool calls in an assistant message, or from the nested calls
 * recorded on a tool result.
 */
export function extractFileOpsFromMessage(message: unknown, fileOps: FileOperations): void {
  const m = message as { role?: unknown; nestedCalls?: { calls?: { name: unknown; arguments: unknown }[] }; content?: unknown };
  if (m.role === "toolResult") {
    // Calls made from codemode scripts are recorded on the script's result.
    for (const call of m.nestedCalls?.calls ?? []) addFileOp(call.name, call.arguments, fileOps);
    return;
  }
  if (m.role !== "assistant") return;
  if (!("content" in m) || !Array.isArray(m.content)) return;
  for (const block of m.content as unknown[]) {
    if (typeof block !== "object" || block === null) continue;
    const b = block as { type?: unknown; name?: unknown; arguments?: unknown };
    if (!("type" in b) || b.type !== "toolCall") continue;
    if (!("arguments" in b) || !("name" in b)) continue;
    addFileOp(b.name, b.arguments, fileOps);
  }
}
