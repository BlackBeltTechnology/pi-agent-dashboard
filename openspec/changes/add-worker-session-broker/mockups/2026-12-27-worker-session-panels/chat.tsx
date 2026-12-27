// The whole session view: shipped chat, composer and split layout around the worker panel (./parts.tsx).
// The chat of a worker session comes over its own connection (add-remote-worker-delegation) and does not change here.
import { ChatView } from "@app/components/chat/ChatView.tsx";
import { CommandInput } from "@app/components/chat/CommandInput.tsx";
import { SplitWorkspace } from "@app/components/split/SplitWorkspace.tsx";
import { makeToolContext } from "@app/components/tool-renderers/make-tool-context.tsx";
import { type ChatMessage, createInitialState } from "@app/lib/chat/event-reducer.ts";
import { Fix } from "mock-site/kit";
import { type ReactNode, useMemo, useState } from "react";
import { Pane } from "./parts.tsx";

const T0 = Date.parse("2026-11-27T10:00:00Z");
const ctx = makeToolContext({ cwd: "/task", sessionId: "s-remote" });
const ROWS = [
  { id: "u1", role: "user", content: "The bridge reconnect test fails now and then. Find out why and fix it.", timestamp: T0 - 9 * 60_000 },
  { id: "a1", role: "assistant", content: "The delay has no upper limit for its random part, so two retries can overlap. I'll cap it in `packages/extension/src/reconnect.ts`.", timestamp: T0 - 8 * 60_000 },
  { id: "t1", role: "toolResult", content: "", toolName: "bash", toolCallId: "c1", args: { command: "npm test -- reconnect" }, result: "Test Files  1 passed (1)\n     Tests  14 passed (14)", toolStatus: "complete", timestamp: T0 - 6 * 60_000 },
  { id: "a2", role: "assistant", content: "Fixed and committed. The test passed 20 times in a row.", timestamp: T0 - 5 * 60_000 },
] as ChatMessage[];
const noop = () => {};

export function Chat() {
  const [draft, setDraft] = useState("");
  const state = useMemo(() => { const s = createInitialState(); s.messages.push(...ROWS); return s; }, []);
  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-primary)]" data-testid="session-chat">
      <ChatView sessionId="s-remote" state={state} toolContext={ctx} />
      <CommandInput commands={[]} onSend={noop} sessionStatus="idle" onAbort={noop} onStopAfterTurn={noop} sessionId="s-remote" currentCwd="/task" model="anthropic/claude-haiku-5-5" draft={draft} onDraftChange={setDraft} history={[]} />
    </div>
  );
}
/** `panel` false = the session as change 1 leaves it: chat only. */
export function SessionView({ panel = true, ring }: { panel?: boolean; ring?: string }) {
  const [ratio, setRatio] = useState(0.45);
  const ringed = (node: ReactNode) => (ring ? <Fix n={ring} tip="Files, terminal, preview beside the chat" block><div className="flex h-[548px] flex-col">{node}</div></Fix> : node);
  if (!panel) return <div className="flex min-h-0 flex-1 flex-col"><Chat /></div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SplitWorkspace mode="split" ratio={ratio} orientation="h" onRatioChange={setRatio} onModeChange={noop} chat={<Chat />} editor={<div className="flex h-full min-h-0 flex-1 flex-col" data-testid="session-panel">{ringed(<Pane />)}</div>} />
    </div>
  );
}
