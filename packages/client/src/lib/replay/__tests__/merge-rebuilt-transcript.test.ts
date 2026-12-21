/**
 * `mergeRebuiltTranscript` keeps every row the view showed, including
 * dashboard-only rows without a session-file identity (a `/reload`
 * command_feedback the wipe dropped from the store).
 * See change: fix-reload-during-run (D6, test-plan #F1 follow-up).
 */
import { describe, expect, it } from "vitest";
import type { ChatMessage, SessionState } from "../../chat/event-reducer.js";
import { mergeRebuiltTranscript } from "../merge-rebuilt-transcript.js";

const row = (id: string, entryId?: string, role: ChatMessage["role"] = "assistant"): ChatMessage =>
  ({ id, role, content: id, ...(entryId ? { entryId } : {}) }) as ChatMessage;
const state = (messages: ChatMessage[]): SessionState => ({ messages }) as unknown as SessionState;

describe("mergeRebuiltTranscript", () => {
  it("keeps a shown identity-less row after the identified row it followed", () => {
    const held = state([row("a", "e1"), row("b", "e2"), row("fb", undefined, "commandFeedback"), row("c", "e3")]);
    const rebuilt = state([row("a2", "e1"), row("b2", "e2"), row("c2", "e3"), row("d2", "e4")]);
    expect(mergeRebuiltTranscript(held, rebuilt).messages.map((m) => m.id)).toEqual(["a2", "b2", "fb", "c2", "d2"]);
  });

  it("does not duplicate a row the rebuild already carries", () => {
    const fb = row("fb", undefined, "commandFeedback");
    const held = state([row("a", "e1"), fb]);
    const rebuilt = state([row("a2", "e1"), fb]);
    expect(mergeRebuiltTranscript(held, rebuilt).messages.map((m) => m.id)).toEqual(["a2", "fb"]);
  });

  it("drops a held pending /reload row the rebuild settled", () => {
    const fb = (id: string, status: string) =>
      ({ id, role: "commandFeedback", content: "", args: { command: "/reload", status } }) as unknown as ChatMessage;
    const held = state([row("a", "e1"), fb("cmdfb-1", "deferred")]);
    const rebuilt = state([row("a2", "e1"), fb("cmdfb-1", "completed")]);
    expect(mergeRebuiltTranscript(held, rebuilt).messages.map((m) => (m.args as { status: string } | undefined)?.status ?? m.id)).toEqual([
      "a2",
      "completed",
    ]);
  });

  it("keeps older held history above the rebuilt window", () => {
    const held = state([row("old", "e0"), row("a", "e1")]);
    const rebuilt = state([row("a2", "e1"), row("b2", "e2")]);
    expect(mergeRebuiltTranscript(held, rebuilt).messages.map((m) => m.id)).toEqual(["old", "a2", "b2"]);
  });
});
