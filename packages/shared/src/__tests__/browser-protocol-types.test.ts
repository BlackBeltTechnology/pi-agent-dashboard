/**
 * Type-level tests ensuring PromptBus messages are included in ServerToBrowserMessage.
 *
 * These tests prevent the regression where `case "prompt_request" as any:` etc.
 * in switch statements were dead-code eliminated by esbuild because the message
 * types were not in the ServerToBrowserMessage union.
 */
import { describe, expect, it } from "vitest";
import type {
  BatchAnswer,
  BatchQuestion,
  BrowserAssetRegisterMessage,
  BrowserExtUiDecoratorMessage,
  BrowserNotifyMessage,
  BrowserPromptCancelMessage,
  BrowserPromptDismissMessage,
  BrowserPromptRequestMessage,
  BrowserToServerMessage,
  OpenSpecGetMessage,
  OpenSpecGetResultMessage,
  QuestionsUpdateMessage,
  RecoveryDismissMessage,
  ServerToBrowserMessage,
  SessionsPageMessage,
  SessionsPageResultMessage,
  SessionsSnapshotMessage,
  SpawnRegisterTimeoutMessage,
} from "../browser-protocol.js";
import type { PluginStatus } from "../dashboard-plugin/plugin-status.js";
import type {
  AssetRegisterMessage,
  ExtensionToServerMessage,
  ExtUiDecoratorMessage,
  NotifyMessage,
} from "../protocol.js";
import type { BriefStatus, QuestionAnswerRequest, QuestionRow } from "../question-types.js";
import type { BrowseResult } from "../rest-api.js";
import type { DecoratorDescriptor } from "../types.js";

// Type-level assertion: if these types are NOT in the union, this will fail to
// compile. `AssertTrue` is what makes it bite — a bare `T extends U ? true :
// never` alias is legal when it resolves to `never`, so the alias alone asserts
// nothing. See change: split-notify-from-prompt-request.
type AssertTrue<T extends true> = T;
type AssertExtends<T, U> = AssertTrue<T extends U ? true : never>;
type _PromptRequestInUnion = AssertExtends<BrowserPromptRequestMessage, ServerToBrowserMessage>;
type _PromptDismissInUnion = AssertExtends<BrowserPromptDismissMessage, ServerToBrowserMessage>;
type _PromptCancelInUnion = AssertExtends<BrowserPromptCancelMessage, ServerToBrowserMessage>;
// Phase-2 (add-extension-ui-decorations): ext_ui_decorator must be a member of
// BOTH the extension→server union and the server→browser union, otherwise
// esbuild strips the switch arms in production builds.
type _ExtUiDecoratorInExtensionUnion = AssertExtends<ExtUiDecoratorMessage, ExtensionToServerMessage>;
type _ExtUiDecoratorInBrowserUnion   = AssertExtends<BrowserExtUiDecoratorMessage, ServerToBrowserMessage>;
// chat-markdown-local-images-and-math: asset_register must live in BOTH the
// extension→server union (so the server's switch arm survives esbuild) AND
// the server→browser union (so the client's reducer arm survives esbuild).
type _AssetRegisterInExtensionUnion = AssertExtends<AssetRegisterMessage, ExtensionToServerMessage>;
type _AssetRegisterInBrowserUnion   = AssertExtends<BrowserAssetRegisterMessage, ServerToBrowserMessage>;
// split-notify-from-prompt-request: notify must live in BOTH unions so the
// server's dispatch arm and the client's reducer arm survive esbuild.
type _NotifyInExtensionUnion = AssertExtends<NotifyMessage, ExtensionToServerMessage>;
type _NotifyInBrowserUnion   = AssertExtends<BrowserNotifyMessage, ServerToBrowserMessage>;
// fix-recovery-offer-dismiss-and-phantom-reopen: recovery_dismiss must live in
// the browser→server union so the server's switch arm survives esbuild.
type _RecoveryDismissInBrowserToServerUnion = AssertExtends<RecoveryDismissMessage, BrowserToServerMessage>;
// add-pending-question-stack: questions_update must be in the server→browser
// union so the client's reducer arm survives esbuild; it carries rows only.
type _QuestionsUpdateInUnion = AssertExtends<QuestionsUpdateMessage, ServerToBrowserMessage>;
type _QuestionsUpdateHasNoContext = AssertTrue<
  Extract<keyof QuestionsUpdateMessage["questions"][number], "question" | "snapshot" | "brief" | "options"> extends never
    ? true
    : never
>;

// Runtime verification that the type discriminants are reachable in a switch
function extractPromptType(msg: ServerToBrowserMessage): string | null {
  switch (msg.type) {
    case "prompt_request": return msg.promptId;
    case "prompt_dismiss": return msg.promptId;
    case "prompt_cancel": return msg.promptId;
    default: return null;
  }
}

describe("ServerToBrowserMessage includes PromptBus messages", () => {
  it("prompt_request is a valid discriminant", () => {
    const msg: BrowserPromptRequestMessage = {
      type: "prompt_request",
      sessionId: "s1",
      promptId: "p1",
      prompt: { question: "Q?", type: "input" },
      component: { type: "generic-dialog", props: {} },
      placement: "inline",
    };
    expect(extractPromptType(msg)).toBe("p1");
  });

  it("prompt_dismiss is a valid discriminant", () => {
    const msg: BrowserPromptDismissMessage = {
      type: "prompt_dismiss",
      sessionId: "s1",
      promptId: "p1",
    };
    expect(extractPromptType(msg)).toBe("p1");
  });

  it("prompt_cancel is a valid discriminant", () => {
    const msg: BrowserPromptCancelMessage = {
      type: "prompt_cancel",
      sessionId: "s1",
      promptId: "p1",
    };
    expect(extractPromptType(msg)).toBe("p1");
  });

  it("batch prompt_request carries questions[] in metadata", () => {
    const questions: BatchQuestion[] = [
      { method: "input", title: "Project name" },
      { method: "select", title: "Language", options: ["TS", "Go"] },
      { method: "multiselect", title: "Tooling", options: ["ESLint", "Vitest"] },
    ];
    const msg: BrowserPromptRequestMessage = {
      type: "prompt_request",
      sessionId: "s1",
      promptId: "p1",
      prompt: { question: "Project setup", type: "batch", metadata: { questions } },
      component: { type: "generic-dialog", props: {} },
      placement: "inline",
    };
    expect(extractPromptType(msg)).toBe("p1");
    expect((msg.prompt.metadata!.questions as BatchQuestion[]).length).toBe(3);
  });

  it("BatchAnswer covers confirm/value/values shapes", () => {
    const answers: BatchAnswer[] = [
      { value: "pi-dashboard" },
      { value: "TS" },
      { values: ["ESLint", "Vitest"] },
      { confirmed: true },
    ];
    expect(answers).toHaveLength(4);
  });
});

// split-notify-from-prompt-request: notify switch-arm reachability (test-plan #E10).
function extractNotifyId(msg: ServerToBrowserMessage): string | null {
  switch (msg.type) {
    case "notify":
      return msg.notifyId;
    default:
      return null;
  }
}

describe("notify is a member of both protocol unions", () => {
  it("server→browser notify is a statically known discriminant", () => {
    const msg: BrowserNotifyMessage = {
      type: "notify",
      sessionId: "s1",
      notifyId: "n1",
      message: "hello",
      level: "info",
    };
    expect(extractNotifyId(msg)).toBe("n1");
  });

  it("extension→server notify needs no cast at the send site", () => {
    // No `as any`: the object literal is assignable to the union directly.
    const msg: ExtensionToServerMessage = {
      type: "notify",
      sessionId: "s1",
      notifyId: "n1",
      message: "hello",
      level: "success",
    };
    expect(msg.type).toBe("notify");
  });

  it("carries no promptId / component / placement", () => {
    const msg: NotifyMessage = {
      type: "notify",
      sessionId: "s1",
      notifyId: "n1",
      message: "hello",
    };
    const parsed = JSON.parse(JSON.stringify(msg));
    expect(parsed).toEqual({ type: "notify", sessionId: "s1", notifyId: "n1", message: "hello" });
    expect("level" in parsed).toBe(false);
  });
});

// Phase-2: ext_ui_decorator switch-arm reachability.
function extractDecoratorKey(msg: ServerToBrowserMessage): string | null {
  switch (msg.type) {
    case "ext_ui_decorator":
      return `${msg.descriptor.kind}:${msg.descriptor.namespace}:${msg.descriptor.id}`;
    default:
      return null;
  }
}

describe("ext_ui_decorator is a member of both protocol unions", () => {
  const sample: DecoratorDescriptor = {
    kind: "footer-segment",
    namespace: "judo",
    id: "model-state",
    payload: { text: "3 mut" },
  };

  it("server→browser ext_ui_decorator is a valid discriminant", () => {
    const msg: BrowserExtUiDecoratorMessage = {
      type: "ext_ui_decorator",
      sessionId: "s1",
      descriptor: sample,
    };
    expect(extractDecoratorKey(msg)).toBe("footer-segment:judo:model-state");
  });

  it("removed flag round-trips through the union", () => {
    const msg: BrowserExtUiDecoratorMessage = {
      type: "ext_ui_decorator",
      sessionId: "s1",
      descriptor: sample,
      removed: true,
    };
    expect(extractDecoratorKey(msg)).toBe("footer-segment:judo:model-state");
    // Round-trip via JSON to confirm `removed` survives serialization.
    const parsed = JSON.parse(JSON.stringify(msg)) as BrowserExtUiDecoratorMessage;
    expect(parsed.removed).toBe(true);
  });

  it("extension→server ext_ui_decorator carries the same shape", () => {
    const msg: ExtUiDecoratorMessage = {
      type: "ext_ui_decorator",
      sessionId: "s1",
      descriptor: sample,
    };
    expect(msg.type).toBe("ext_ui_decorator");
    expect(msg.descriptor.kind).toBe("footer-segment");
  });
});

// fix-recovery-offer-dismiss-and-phantom-reopen: recovery_dismiss round-trip.
function extractDismissIds(msg: BrowserToServerMessage): string[] | null {
  switch (msg.type) {
    case "recovery_dismiss":
      return msg.sessionIds;
    default:
      return null;
  }
}

describe("recovery_dismiss is a member of the browser→server union", () => {
  it("is a valid discriminant carrying sessionIds", () => {
    const msg: RecoveryDismissMessage = {
      type: "recovery_dismiss",
      sessionIds: ["s1", "s2"],
    };
    expect(extractDismissIds(msg)).toEqual(["s1", "s2"]);
  });

  it("round-trips through JSON serialization", () => {
    const msg: RecoveryDismissMessage = {
      type: "recovery_dismiss",
      sessionIds: ["abc", "def"],
    };
    const parsed = JSON.parse(JSON.stringify(msg)) as RecoveryDismissMessage;
    expect(parsed.type).toBe("recovery_dismiss");
    expect(parsed.sessionIds).toEqual(["abc", "def"]);
  });
});

// chat-markdown-local-images-and-math: asset_register switch-arm reachability.
function extractAssetHash(msg: ServerToBrowserMessage): string | null {
  switch (msg.type) {
    case "asset_register":
      return msg.hash;
    default:
      return null;
  }
}

describe("asset_register is a member of both protocol unions", () => {
  it("server→browser asset_register is a valid discriminant", () => {
    const msg: BrowserAssetRegisterMessage = {
      type: "asset_register",
      sessionId: "s1",
      hash: "abc1234567890123",
      mimeType: "image/png",
      data: "iVBORw0KGgo=",
    };
    expect(extractAssetHash(msg)).toBe("abc1234567890123");
  });

  it("extension→server asset_register carries the same shape", () => {
    const msg: AssetRegisterMessage = {
      type: "asset_register",
      sessionId: "s1",
      hash: "abc1234567890123",
      mimeType: "image/svg+xml",
      data: "PHN2Zy8+",
    };
    expect(msg.type).toBe("asset_register");
    expect(msg.hash).toBe("abc1234567890123");
    expect(msg.mimeType).toBe("image/svg+xml");
  });
});

// fix-connect-snapshot-frame-loss: the four new messages must be members of the
// unions (else esbuild strips the server dispatch / client reducer arms) and the
// snapshot must carry `endedTotals`.
type _OpenSpecGetInUnion = AssertExtends<OpenSpecGetMessage, BrowserToServerMessage>;
type _SessionsPageInUnion = AssertExtends<SessionsPageMessage, BrowserToServerMessage>;
type _OpenSpecGetResultInUnion = AssertExtends<OpenSpecGetResultMessage, ServerToBrowserMessage>;
type _SessionsPageResultInUnion = AssertExtends<SessionsPageResultMessage, ServerToBrowserMessage>;

function extractOpenSpecGetRequestId(msg: BrowserToServerMessage): string | null {
  switch (msg.type) {
    case "openspec_get": return msg.requestId;
    default: return null;
  }
}
function extractSessionsPageOffset(msg: BrowserToServerMessage): number | null {
  switch (msg.type) {
    case "sessions_page": return msg.offset;
    default: return null;
  }
}
function extractOpenSpecGetResultFinal(msg: ServerToBrowserMessage): boolean | null {
  switch (msg.type) {
    case "openspec_get_result": return msg.final;
    default: return null;
  }
}
function extractSessionsSnapshotEndedTotals(msg: ServerToBrowserMessage): Record<string, number> | null {
  switch (msg.type) {
    case "sessions_snapshot": return msg.endedTotals;
    default: return null;
  }
}

describe("fix-connect-snapshot-frame-loss protocol types (E28)", () => {
  it("openspec_get narrows with requestId + cwd", () => {
    const msg: OpenSpecGetMessage = { type: "openspec_get", requestId: "r1", cwd: "/a" };
    expect(extractOpenSpecGetRequestId(msg)).toBe("r1");
  });

  it("sessions_page narrows with cwd + offset", () => {
    const msg: SessionsPageMessage = { type: "sessions_page", cwd: "/a", offset: 50 };
    expect(extractSessionsPageOffset(msg)).toBe(50);
  });

  it("openspec_get_result narrows with data + final", () => {
    const msg: OpenSpecGetResultMessage = {
      type: "openspec_get_result",
      requestId: "r1",
      cwd: "/a",
      data: { initialized: false, pending: true, changes: [] },
      final: false,
    };
    expect(extractOpenSpecGetResultFinal(msg)).toBe(false);
  });

  it("sessions_snapshot narrows with endedTotals", () => {
    const msg: SessionsSnapshotMessage = {
      type: "sessions_snapshot",
      sessions: [],
      orders: {},
      endedTotals: { "/a": 3 },
      archivedCountByCwd: {},
    };
    expect(extractSessionsSnapshotEndedTotals(msg)).toEqual({ "/a": 3 });
  });

  it("rejects a missing requestId / offset at compile time", () => {
    // @ts-expect-error requestId is required on openspec_get
    const noRequestId: OpenSpecGetMessage = { type: "openspec_get", cwd: "/a" };
    // @ts-expect-error offset is required on sessions_page
    const noOffset: SessionsPageMessage = { type: "sessions_page", cwd: "/a" };
    expect(noRequestId.cwd).toBe("/a");
    expect(noOffset.cwd).toBe("/a");
  });
});

describe("questions_update (add-pending-question-stack)", () => {
  it("is a valid server→browser discriminant carrying rows only", () => {
    const row: QuestionRow = {
      id: "AAAAAAAAAAAAAAAAAAAAAA",
      sessionId: "s1",
      sessionLabel: "Run",
      preview: "Resume or hand back?",
      type: "select",
      origin: "widget-bar",
      askedAt: 1,
      briefStatus: "pending",
    };
    const msg: ServerToBrowserMessage = { type: "questions_update", questions: [row] };
    expect(msg.type === "questions_update" && msg.questions[0].id).toBe(row.id);
  });

  it("QuestionAnswerRequest is exactly one of answer | cancelled", () => {
    const a: QuestionAnswerRequest = { answer: "x" };
    const c: QuestionAnswerRequest = { cancelled: true };
    // @ts-expect-error cancelled must be literal true
    const bad: QuestionAnswerRequest = { cancelled: false };
    expect([a, c, bad]).toHaveLength(3);
  });

  it("BriefStatus covers the five lifecycle states", () => {
    const all: BriefStatus[] = ["provided", "pending", "ready", "failed", "unavailable"];
    expect(new Set(all).size).toBe(5);
  });
});


// decouple-plugins-from-core test-plan #E63 (task 8.81): `plugins_changed` is additive.
describe("plugins_changed (decouple-plugins-from-core)", () => {
  type Old = { id: string; displayName: string; enabled: boolean; loaded: boolean; claims: number };
  const oldRow: Old = { id: "demo", displayName: "Demo", enabled: true, loaded: true, claims: 0 };
  const newRow: PluginStatus = { ...oldRow, source: "workspace", restartRequired: true, client: { delivery: "refused", refusedReason: "missing-dep" } };
  const msg: ServerToBrowserMessage = { type: "plugins_changed", plugins: [newRow] };

  it("is a member of the server→browser union", () => {
    expect(msg.type).toBe("plugins_changed");
  });

  it("a pre-change client handler (known-type switch with a no-op default) ignores it: no throw, state unchanged", () => {
    const state = { sessions: 1, plugins: [oldRow] };
    const before = JSON.stringify(state);
    // Mirrors the pre-change `useMessageHandler` shape: unknown types fall through to a no-op.
    const handle = (m: { type: string }) => {
      switch (m.type) {
        case "plugin_config_update":
          state.sessions++;
          break;
        default:
          break;
      }
    };
    expect(() => handle(msg)).not.toThrow();
    expect(JSON.stringify(state)).toBe(before);
  });

  it("old-shape and new-shape status rows both parse as a PluginStatus", () => {
    const parse = (raw: string): PluginStatus => JSON.parse(raw) as PluginStatus;
    const o = parse(JSON.stringify(oldRow));
    const n = parse(JSON.stringify(newRow));
    expect([o.id, o.source, o.restartRequired, o.client]).toEqual(["demo", undefined, undefined, undefined]);
    expect([n.source, n.restartRequired, n.client?.refusedReason]).toEqual(["workspace", true, "missing-dep"]);
  });
});

// ─── harden-server-capability-bounds (test-plan #E35, #E38) ──────────────────
describe("terminal_limit_reached / folder_refused / BrowseResult.confined types", () => {
  it("both new messages are members of ServerToBrowserMessage", () => {
    const a: ServerToBrowserMessage = { type: "terminal_limit_reached", scope: "owner", limit: 16, cwd: "/w", inline: false };
    const b: ServerToBrowserMessage = { type: "folder_refused", path: "/", reason: "outside_allowed_roots" };
    // @ts-expect-error scope must be "global" | "owner"
    const bad: ServerToBrowserMessage = { type: "terminal_limit_reached", scope: "cwd", limit: 1, cwd: "/w", inline: false };
    expect([a.type, b.type, bad.type]).toEqual(["terminal_limit_reached", "folder_refused", "terminal_limit_reached"]);
  });

  it("BrowseResult.confined is boolean | undefined", () => {
    const base: BrowseResult = { entries: [], parent: null, current: "/h" };
    const confined: boolean | undefined = base.confined;
    expect(confined).toBeUndefined();
    const yes: BrowseResult = { ...base, confined: true };
    expect(yes.confined).toBe(true);
    // @ts-expect-error confined is a boolean
    const bad: BrowseResult = { ...base, confined: "yes" };
    expect(bad).toBeDefined();
  });
});

// ─── harden-git-terminal-plugin-boundaries (D14) ─────────────────────────────
describe("terminal_error type", () => {
  it("is a member of ServerToBrowserMessage with a closed code set", () => {
    const a: ServerToBrowserMessage = { type: "terminal_error", code: "cwd_not_admitted", cwd: "/w", inline: false, message: "no" };
    const b: ServerToBrowserMessage = { type: "terminal_error", code: "session_not_found", cwd: "", inline: true, message: "gone" };
    // @ts-expect-error code must be one of the three refusal codes
    const bad: ServerToBrowserMessage = { type: "terminal_error", code: "nope", cwd: "/w", inline: false, message: "x" };
    expect([a.type, b.type, bad.type]).toEqual(["terminal_error", "terminal_error", "terminal_error"]);
  });
});

// ─── fix-session-bridge-registration (D3, test-plan E24) ─────────────────────
describe("SpawnRegisterTimeoutMessage reclaim evidence", () => {
  it("accepts optional terminated/terminatedPids, and a message without them still type-checks", () => {
    const withEvidence: SpawnRegisterTimeoutMessage = {
      type: "spawn_register_timeout",
      cwd: "/p",
      pid: 4242,
      timeoutMs: 30000,
      terminated: true,
      terminatedPids: [4242],
    };
    const without: SpawnRegisterTimeoutMessage = { type: "spawn_register_timeout", cwd: "/p" };
    // @ts-expect-error terminatedPids must be a number[]
    const bad: SpawnRegisterTimeoutMessage = { type: "spawn_register_timeout", cwd: "/p", terminatedPids: ["4242"] };
    const asUnion: ServerToBrowserMessage = withEvidence;
    expect(asUnion.type).toBe("spawn_register_timeout");
    expect("terminated" in without).toBe(false);
    expect(bad.type).toBe("spawn_register_timeout");
  });
});
