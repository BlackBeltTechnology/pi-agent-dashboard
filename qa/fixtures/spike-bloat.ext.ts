/**
 * E2E fixture (change: bound-bridge-event-payloads, test-plan #F3): a tool whose
 * text result is large enough that pi's `turn_end` boundary `context` preview
 * (contextEntries + contextMessages + llmMessages, each carrying the result)
 * pushed the forwarded `event_forward` frame past ws's 100 MiB default
 * `maxPayload` before the bridge stripped the boundary payload.
 * The bulk rides in `details` (never sent to the model, not token-counted): bulk
 * in `content` would overflow the faux model's 128k window, and the overflow
 * compaction stalls the scripted turn.
 * Size: `SPIKE_BLOAT_MB` env (default 40). Prototype: `spike/turn-end-oversize` 3d1dffc8a.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export default function activate(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "spike_bloat",
    label: "Spike Bloat",
    description: "E2E fixture: return a very large text tool result.",
    parameters: Type.Object({}),
    async execute() {
      const mb = Number(process.env.SPIKE_BLOAT_MB ?? 40);
      // An invalid size must fail loudly: an empty workload would let F3 pass untested.
      if (!Number.isFinite(mb) || mb < 1) throw new Error(`spike_bloat: invalid SPIKE_BLOAT_MB=${process.env.SPIKE_BLOAT_MB}`);
      const text = "x".repeat(mb * 1024 * 1024);
      return { content: [{ type: "text", text: `bloat ${text.length} bytes` }], details: { bytes: text.length, blob: text } };
    },
  } as never);
}
