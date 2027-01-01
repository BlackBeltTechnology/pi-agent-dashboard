/**
 * Shared faux scenario catalog.
 *
 * Single source of truth for the scripted model responses driven by the faux
 * provider (`faux-provider.ext.ts`). Both the server-side integration test
 * (`packages/server/src/__tests__/faux-session.integration.test.ts`) and the
 * client-side renderer test
 * (`packages/client/src/components/__tests__/faux-renderers.integration.test.tsx`)
 * import this catalog, so a faux event stream is defined once and asserted in
 * both places.
 *
 * Each entry is `{ script, expect }` where `script` is a `FauxResponseStep[]`
 * composed purely from the faux helpers (`fauxText` / `fauxThinking` /
 * `fauxToolCall` / `fauxAssistantMessage`) plus factory steps. Keeping `script`
 * as pure data + factories lets the client layer import it without spawning a
 * pi subprocess.
 *
 * See change: add-faux-model-integration-tests.
 */

// pi-ai's published `index.d.ts` re-exports its members with `.ts` extensions,
// which do not resolve under this repo's `moduleResolution: "bundler"` (no
// `allowImportingTsExtensions`). No repo source static-imports pi-ai types for
// that reason (cf. `pi-ai-shape.test.ts`, which loads it dynamically). So we
// import the namespace and read the runtime helpers off an `any` view, and use
// local minimal types for the shapes we touch. Runtime resolution is unaffected.
import * as piAi from "@earendil-works/pi-ai";

const { fauxAssistantMessage, fauxText, fauxThinking, fauxToolCall } =
  piAi as unknown as {
    fauxAssistantMessage: (content: unknown, options?: unknown) => unknown;
    fauxText: (text: string) => unknown;
    fauxThinking: (thinking: string) => unknown;
    fauxToolCall: (name: string, args: Record<string, unknown>, options?: unknown) => MiniToolCall;
  };

/** Minimal structural type for a faux tool-call content block. */
export interface MiniToolCall {
  type: "toolCall";
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

/** A scripted step: a faux assistant message or a factory of one. */
export type FauxResponseStep =
  | unknown
  | ((context: FauxContext, options: unknown, state: { callCount: number }, model: unknown) => unknown);

/** Minimal view of the agent context a factory step reads. */
export interface FauxContext {
  /**
   * Final assembled system prompt pi-ai passes to the provider (`Context.systemPrompt`).
   * Carries the dashboard `before_agent_start` injector fragment when present.
   * See change: inject-session-context-into-agent.
   */
  systemPrompt?: string;
  messages: Array<{
    role: string;
    content?: Array<{ type: string; text?: string }>;
  }>;
}

/**
 * Opening delimiter the dashboard session-context injector emits. Kept in sync
 * with `CONTEXT_DELIMITER` in `packages/extension/src/dashboard-context-injector.ts`.
 * Duplicated (not imported) so the faux catalog stays decoupled from the
 * extension package. See change: inject-session-context-into-agent.
 */
export const DASHBOARD_CONTEXT_DELIMITER = "── pi-dashboard session context ──";
/** Sentinel streamed when no dashboard fragment is found in the system prompt. */
export const NO_DASHBOARD_CONTEXT_MARKER = "NO_DASHBOARD_CONTEXT";

/**
 * Slice the dashboard session-context fragment (delimiter through end) out of a
 * system prompt. Returns NO_DASHBOARD_CONTEXT_MARKER when absent. Matches the
 * LAST delimiter occurrence (the injector splices at the tail). Pure.
 * See change: inject-session-context-into-agent.
 */
export function extractDashboardFragment(systemPrompt: string | undefined): string {
  const sp = systemPrompt ?? "";
  const idx = sp.lastIndexOf(DASHBOARD_CONTEXT_DELIMITER);
  return idx === -1 ? NO_DASHBOARD_CONTEXT_MARKER : sp.slice(idx);
}

/**
 * Marker a flow-agent's system prompt embeds so the faux provider can branch
 * its reply per agent. The synthetic e2e flow's agent `.md` bodies carry
 * `[[flow-agent:<name>]]`; the `flow-agent-branch` scenario reads it off
 * `context.systemPrompt` and echoes a per-agent completion line. Keeps the
 * fixture as pure data + a factory — no per-spec wiring.
 * See change: add-flow-plugin-e2e-tests.
 */
export const FLOW_AGENT_MARKER = /\[\[flow-agent:([\w-]+)\]\]/;

/** Extract the flow-agent name from a system prompt, or `"unknown"` when absent. Pure. */
export function flowAgentName(systemPrompt: string | undefined): string {
  const match = FLOW_AGENT_MARKER.exec(systemPrompt ?? "");
  return match ? match[1] : "unknown";
}

/** Assertion hints shared across both test layers. */
export interface ScenarioExpect {
  /** Substring that MUST appear in the streamed assistant text. */
  text?: string;
  /** Tool name a single-tool scenario emits (renderer-matrix scenarios). */
  toolName?: string;
  /** `ask_user` method a single-interactive scenario emits. */
  method?: string;
}

export interface Scenario {
  script: FauxResponseStep[];
  expect: ScenarioExpect;
}

/** Default fixed first-token latency of the `first-token-latency` scenario. */
export const FIRST_TOKEN_LATENCY_DEFAULT_MS = 1000;
/** Text the `first-token-latency` scenario streams after its delay. */
export const FIRST_TOKEN_LATENCY_TEXT = "first-token-latency answer";
/** Delay in ms: `FAUX_FIRST_TOKEN_MS` when a finite number >= 0, else the default. */
export function firstTokenLatencyMs(): number {
  const v = Number(process.env.FAUX_FIRST_TOKEN_MS);
  return process.env.FAUX_FIRST_TOKEN_MS !== undefined && Number.isFinite(v) && v >= 0 ? v : FIRST_TOKEN_LATENCY_DEFAULT_MS;
}

/** Marker text the happy-path scenario streams; asserted verbatim downstream. */
export const PLAIN_TEXT_MARKER = "The quick brown faux jumps over the lazy dog.";

/**
 * Inline-screenshot scenario (Fix B end-to-end). A real `bash` tool call writes
 * a tiny valid PNG UNDER THE DEFAULT ARTIFACT ROOT (`$HOME/.agent-browser/tmp`,
 * = `/home/pi/...` in the test container) so the bridge's artifact-root gate
 * allows it, then echoes `Screenshot saved: <path>`. The bridge's tool-result
 * inliner (`inlineToolResultImages`) reads the file at `tool_execution_end`,
 * attaches a `type:"image"` block, and strips the path so no dead link renders.
 * The e2e asserts the inline `<img>` + path-consumption.
 * See change: inline-agent-screenshot-artifacts.
 */
export const SCREENSHOT_INLINE = {
  // Resolved path the bash result echoes (container HOME is /home/pi). Inside
  // the default artifact root, so the bridge containment gate permits inlining.
  path: "/home/pi/.agent-browser/tmp/e2e-shot.png",
  mime: "image/png",
} as const;

/** 1×1 transparent PNG (67 bytes), base64. Valid bytes → inliner accepts it. */
const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** `tool-then-slow-text`: the tool's output, and the first and last words of the text streamed after it. */
export const KEEP_LAST_OUTPUT = "keep-last-42";
export const KEEP_LAST_TEXT_HEAD = "keep-last text begins";
export const KEEP_LAST_TEXT_TAIL = "keep-last text ends";
const KEEP_LAST_TEXT_BODY = "the assistant keeps explaining what the tool returned ".repeat(40);

/** Long text used by the slow-stream/abort scenario (paired with FAUX_TPS=2). */
const SLOW_TEXT = Array.from(
  { length: 40 },
  (_unused, index) => `slow-chunk-${index}`,
).join(" ");

/**
 * Held-steer fixtures (change: bridge-owned-cancellable-steer). `slow-stream`
 * lasts ~2 s at the default `FAUX_TPS=50`, too short for a spec to observe a
 * held steer bubble and act on it. faux sizes tokens as chars/4, so ~4.4k
 * chars (~1.1k tokens) stream for ~22 s.
 */
const STEER_HOLD_WORDS = 500;
/** Streamed body of the single-turn `steer-hold-stream` scenario. */
const STEER_HOLD_TEXT = Array.from({ length: STEER_HOLD_WORDS }, (_unused, index) => `hold-${index}`).join(" ");
/** Last streamed word of `steer-hold-stream` (the turn is over once it renders). */
export const STEER_HOLD_LAST = `hold-${STEER_HOLD_WORDS - 1}`;
/** Streamed body of the `slow-tool-steer` tool turn. */
const SLOW_TOOL_TEXT = Array.from({ length: 300 }, (_unused, index) => `tool-chunk-${index}`).join(" ");
/** Final assistant text of the `slow-tool-steer` scenario. */
export const SLOW_TOOL_FINAL = "slow-tool final answer";

/**
 * Pull the most recent `ask_user` answer out of the agent context.
 *
 * The factory step for `ask-select-roundtrip` reads the toolResult the dashboard
 * posts back after the user submits, so the follow-up text reflects the choice.
 */
/**
 * Tool names the provider was offered for this request. pi >= 1.6 declares
 * tools through `system` messages carrying `toolsAdded` / `toolsRemoved`, so
 * the set is folded over the whole context. See change:
 * add-self-improvement-memory (test-plan #F10, #F12).
 */
export function offeredToolNames(context: FauxContext): string[] {
  const names = new Set<string>();
  for (const message of context.messages as Array<{
    role: string;
    toolsAdded?: Array<{ name?: string } | string>;
    toolsRemoved?: Array<{ name?: string } | string>;
  }>) {
    if (message.role !== "system") continue;
    for (const tool of message.toolsAdded ?? []) names.add(typeof tool === "string" ? tool : String(tool.name));
    for (const tool of message.toolsRemoved ?? []) names.delete(typeof tool === "string" ? tool : String(tool.name));
  }
  return [...names].sort();
}

/** Marker prefix: `SIM_TOOLS[<comma-separated offered tools>]`. */
export const SIM_TOOLS_MARKER = "SIM_TOOLS";

/** Harness file the SIM scenarios edit (relative to the session cwd). */
export const SIM_HARNESS_PATH = ".pi/skills/x/SKILL.md";

function simEditStep(extra: MiniToolCall[]) {
  return (context: FauxContext) =>
    fauxAssistantMessage(
      [
        fauxText(`${SIM_TOOLS_MARKER}[${offeredToolNames(context).join(",")}]`),
        fauxToolCall("edit", {
          path: SIM_HARNESS_PATH,
          edits: [{ oldText: "hello", newText: `hello ${Date.now()}` }],
        }),
        ...extra,
      ],
      { stopReason: "toolUse" },
    );
}

function simToolsText(context: FauxContext) {
  return fauxAssistantMessage([fauxText(`${SIM_TOOLS_MARKER}[${offeredToolNames(context).join(",")}] sim done`)]);
}

/**
 * Every `bg-xxxxxx` id in the tool results since the last assistant message,
 * in order (the producer's `Agent({ run_in_background })` result names the id).
 * See change: background-subagent-ux (test-plan #F8).
 */
function backgroundIdsFromToolResults(context: FauxContext): string[] {
  const ids: string[] = [];
  for (let index = context.messages.length - 1; index >= 0; index--) {
    const message = context.messages[index];
    if (message.role === "assistant") break;
    if (message.role !== "toolResult") continue;
    const text = (message.content ?? []).map((block) => (block.type === "text" ? block.text ?? "" : "")).join(" ");
    for (const match of text.matchAll(/\bbg-[0-9a-f]{6}\b/g)) ids.unshift(match[0]);
  }
  return [...new Set(ids)];
}

function lastToolResultText(context: FauxContext): string {
  for (let index = context.messages.length - 1; index >= 0; index--) {
    const message = context.messages[index];
    if (message.role === "toolResult") {
      return (message.content ?? [])
        .map((block) => (block.type === "text" ? block.text ?? "" : ""))
        .join("")
        .trim();
    }
  }
  return "(no answer)";
}

/**
 * Deterministic marker prefix for the `tool-list-models` scenario (change:
 * fix-list-models-empty-on-unhydrated-registry). Step 1 executes the REAL bridge
 * `list_models` tool against the faux-populated session registry; step 2 reads
 * the tool result out of context and echoes the readiness discriminator as plain
 * assistant text the e2e asserts. `faux/faux-1` (registered via
 * `pi.registerProvider`) guarantees a hydrated, non-empty catalogue — so this is
 * the live end-to-end proof of the `registryReady: true` / populated path (V.2).
 */
export const LIST_MODELS_MARKER_PREFIX = "list-models registryReady=";

/**
 * Read the `list_models` tool result out of context and render the readiness
 * discriminator as a single deterministic line. Pure; parse-safe (a malformed
 * or absent result yields `parse-error`, never a throw). Mirrors the
 * `ask-select-roundtrip` factory that reads `lastToolResultText(context)`.
 */
export function summarizeListModelsResult(context: FauxContext): string {
  const raw = lastToolResultText(context);
  try {
    const parsed = JSON.parse(raw) as {
      registryReady?: unknown;
      models?: Array<{ ref?: string }>;
    };
    const models = Array.isArray(parsed.models) ? parsed.models : [];
    const hasFaux = models.some((m) => m?.ref === "faux/faux-1");
    return `${LIST_MODELS_MARKER_PREFIX}${String(parsed.registryReady)} count=${models.length} hasFaux=${hasFaux}`;
  } catch {
    return `${LIST_MODELS_MARKER_PREFIX}parse-error count=-1 hasFaux=false`;
  }
}

/**
 * Markers for the built-in MCP registration scenarios (change:
 * migrate-mcp-to-pi-builtin, test-plan X1/X2). Each scenario runs REAL tools in
 * a harness session and echoes a deterministic summary of the last tool result
 * as plain text, so the L3 spec asserts a stable transcript marker.
 */
export const MCP_ENV_PROBE_PREFIX = "mcp-env-probe";
export const MCP_DASHBOARD_CALL_PREFIX = "mcp-dashboard-call";
/** pi sanitizes `mcp__<server>__<tool>` to `[A-Za-z0-9_]`: `pi-dashboard` → `pi_dashboard`. */
export const MCP_DASHBOARD_LIST_SESSIONS_TOOL = "mcp__pi_dashboard__list_sessions";

/** X1: does the bash `env` dump expose the dashboard MCP credential? */
export function summarizeEnvProbe(context: FauxContext): string {
  const out = lastToolResultText(context);
  const tokenVar = /(^|\n)PI_DASHBOARD_MCP_TOKEN=/.test(out);
  const mcpToken = /mcp_[A-Za-z0-9_-]{20,}/.test(out);
  const ran = out.includes("PATH=");
  return `${MCP_ENV_PROBE_PREFIX} ran=${ran} tokenVar=${tokenVar} mcpToken=${mcpToken}`;
}

/** X2: did the deferred `pi-dashboard` tool answer with a session list? */
export function summarizeDashboardCall(context: FauxContext): string {
  const out = lastToolResultText(context);
  const ok = /"sessions"\s*:/.test(out);
  return `${MCP_DASHBOARD_CALL_PREFIX} ok=${ok} result=${out.replace(/\s+/g, " ").slice(0, 120)}`;
}

/** Build a single-tool-call scenario for the client renderer matrix. */

/** Scripted `read` calls (one per path) followed by a closing text, so the run ends. */
function readsThenText(paths: string[], closing: string) {
  return {
    script: [
      ...paths.map((path) => fauxAssistantMessage([fauxToolCall("read", { path })], { stopReason: "toolUse" })),
      fauxAssistantMessage([fauxText(closing)]),
    ],
    expect: { toolName: "read" },
  };
}

function toolScenario(
  name: string,
  args: Record<string, unknown>,
): Scenario {
  return {
    script: [
      fauxAssistantMessage([fauxToolCall(name, args)], { stopReason: "toolUse" }),
    ],
    expect: { toolName: name },
  };
}

/**
 * Context `message` of the `ask-select-brief` scenario. Longer than the default
 * `minBriefChars` (240), so it becomes the question's provided brief verbatim.
 * See change: add-pending-question-stack (test-plan X5).
 */
export const ASK_BRIEF_MESSAGE =
  "The release pipeline has built build 4821 and is waiting on a rollout decision. " +
  "Canary ships it to 5% of tenants for an hour and can be reverted with one click; " +
  "broad ships it to every tenant at once and needs a full redeploy to undo. " +
  "Choose canary unless the change is already proven in staging.";

/** The agent asks for a sign-in and, in the same turn, says what came back. */
function signInScenario(args: Record<string, unknown>): Scenario {
  return {
    script: [
      fauxAssistantMessage([fauxToolCall("cli_sign_in", args)], { stopReason: "toolUse" }),
      (context: FauxContext) => fauxAssistantMessage([fauxText(`sign-in answered: ${/"outcome":"(\w+)"/.exec(lastToolResultText(context))?.[1]}`)]),
    ],
    expect: { toolName: "cli_sign_in" },
  };
}

/** Build a single `ask_user` scenario for the interactive renderer matrix. */
function askScenario(method: string, extra: Record<string, unknown>): Scenario {
  return {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("ask_user", { method, ...extra })],
        { stopReason: "toolUse" },
      ),
    ],
    expect: { method },
  };
}

/**
 * Tail marker for the `long-transcript` scenario — the last plain-text message.
 * The virtualization e2e (`tests/e2e/chat-transcript-virtualization.spec.ts`)
 * waits for this text to know the long stream has settled, and asserts the
 * streaming tail against it. See change: virtualize-chat-transcript-tanstack.
 */
/** Final parent text of `subagent-long-stream-hold`. See change: fix-backfill-elides-live-tools. */
export const LONG_STREAM_HOLD_TAIL = "long stream hold complete";

export const LONG_TRANSCRIPT_TAIL = "long-transcript complete";

/**
 * Notification text the `notify-probe` scenario emits through `ctx.ui.notify`.
 * The e2e spec asserts on it. See change: split-notify-from-prompt-request.
 */
export const NOTIFY_PROBE_MESSAGE = "e2e notify probe";

/**
 * Per-level notification texts the `notify-levels` scenario emits, one per
 * `NotifyLevel`. Distinguishable on purpose: the notifyMinLevel e2e asserts
 * which SUBSET of them survives a given floor, so each must be independently
 * greppable in the rendered transcript.
 * See change: gate-notify-rows-by-level.
 */
export const NOTIFY_LEVEL_MESSAGES = {
  info: "e2e notify level info",
  success: "e2e notify level success",
  warning: "e2e notify level warning",
  error: "e2e notify level error",
} as const;

/**
 * Text of the identical warnings the `notify-repeat` / `notify-repeat-slow`
 * scenarios emit — one `e2e_notify` call with `count`, so the notifies are
 * adjacent (no tool card between them) and must render collapsed as `×N`.
 * See change: collapse-and-order-notify-rows.
 */
export const NOTIFY_REPEAT_MESSAGE = "e2e notify repeat probe";
/** Final assistant text of the notify-repeat scenarios. */
export const NOTIFY_REPEAT_DONE = "notify repeat sent";

/**
 * Build a deliberately LONG, heterogeneous transcript (Step B e2e fixture).
 *
 * Each turn streams a thinking block + an assistant text reply + one DISTINCT
 * bash tool call. The non-empty assistant text is a HARD burst boundary, so each
 * tool call renders as its own single-member burst (thinking absorbed inside)
 * yielding ~2 top-level rows per turn. `turns` turns therefore span several
 * viewports — enough to force a >50px scroll-up AND to make windowing observable
 * (mounted `[data-index]` rows bounded far below the total). The final plain-text
 * step (`LONG_TRANSCRIPT_TAIL`) terminates the run. `burst-heterogeneous` is too
 * short for any of this; this is the single fixture that unblocks the 6 e2e specs.
 */
function buildLongTranscript(turns = 120): FauxResponseStep[] {
  const steps: FauxResponseStep[] = [];
  for (let i = 0; i < turns; i++) {
    steps.push(
      fauxAssistantMessage(
        [
          fauxThinking(`step ${i}: weighing probe ${i}`),
          fauxText(`Investigating item ${i} of the long transcript.`),
          fauxToolCall("bash", { command: `echo long-${i}` }),
        ],
        { stopReason: "toolUse" },
      ),
    );
  }
  steps.push(fauxAssistantMessage([fauxText(LONG_TRANSCRIPT_TAIL)]));
  return steps;
}

/**
 * Steps for `subagent-streaming-inner`: pure token streaming, no sleeps.
 *
 * At the faux provider's default `FAUX_TPS=50`, ~50 streamed tokens cost ~1 s of
 * wall clock and produce ~50 inner `message_update` deltas. `messages` blocks of
 * `wordsPerMessage` words therefore span ~`messages * wordsPerMessage / 50`
 * seconds while ticking continuously — the streaming burst P1/P2 measure. The
 * default (12 x 60 = 720 words) targets ~14 s, comfortably past the >= 10 s
 * measurement window with margin for a slower runner.
 * See change: reduce-bridge-tick-bandwidth (task 1.2).
 */
function buildStreamingBurst(messages = 12, wordsPerMessage = 60): FauxResponseStep[] {
  const steps: FauxResponseStep[] = [];
  for (let i = 0; i < messages; i++) {
    const words = Array.from({ length: wordsPerMessage }, (_, w) => `stream-${i}-${w}`).join(" ");
    // A trivial (non-sleeping) tool call is what keeps the inner agent loop
    // running to the next streamed block — same continuation device as
    // `buildLongTranscript`. `echo` returns instantly, so it adds no idle.
    steps.push(
      fauxAssistantMessage(
        [fauxText(words), fauxToolCall("bash", { command: `echo stream-${i}` })],
        { stopReason: "toolUse" },
      ),
    );
  }
  steps.push(fauxAssistantMessage([fauxText("streaming inner complete")]));
  return steps;
}

/**
 * Tail marker for the `scroll-top-heavy` scenario (change: fix-chat-scroll-to-
 * top-estimate-drift). The scroll-to-top e2e waits for it to know the transcript
 * settled at the bottom before climbing.
 */
export const SCROLL_TOP_HEAVY_TAIL = "scroll-top-heavy complete";

/**
 * Prose the selection-anchor e2e drag-selects inside. Long enough that a drag
 * stays WITHIN this one message (the reported bug is a single-message drag) and
 * distinctive enough that any retargeting onto neighbouring rows is obvious in
 * the asserted string. See change: anchor-chat-selection-against-row-growth.
 */
export const ANCHOR_PROSE =
  "ANCHORSTART the selected sentence must not change while a tool card above it " +
  "completes and renders its output body, because the pointer never travelled " +
  "backwards across this text ANCHOREND";

/** Tail marker for the `anchor-row-growth` scenario. */
export const ANCHOR_ROW_GROWTH_TAIL = "anchor-row-growth complete";

/**
 * Top-heavy transcript fixture (change: fix-chat-scroll-to-top-estimate-drift,
 * task 1.1). The LARGEST rows sit near the TOP — a ~16k-char thinking block, a
 * ~9k-char assistant text, a ~24k-char bash toolResult, and an inline image —
 * mirroring the reproducing session (biggest rows ~5th-from-top, under-estimated
 * 10-50x by the OLD static per-role estimate). `trailingTurns` small turns push
 * them far above the bottom so scrolling up / scroll-to-top must climb past them.
 * Gates the content-aware estimate + scroll-to-top convergence that jsdom cannot
 * reproduce (the scroll-timing / async-image-remeasure race). Tail =
 * SCROLL_TOP_HEAVY_TAIL.
 */
function buildScrollTopHeavy(trailingTurns = 40): FauxResponseStep[] {
  const hugeThinking = "reasoning about the oversized top rows ".repeat(420); // ~16k chars
  const hugeText = "This assistant reply is deliberately enormous. ".repeat(190); // ~9k chars
  const steps: FauxResponseStep[] = [
    // Turn 0: the biggest text rows + a ~24k-char bash toolResult, all near top.
    fauxAssistantMessage(
      [
        fauxThinking(hugeThinking),
        fauxText(hugeText),
        fauxToolCall("bash", {
          command: 'for i in $(seq 1 800); do echo "scroll-top padding line $i xxxxxxxxxxxxxxxxxxxxxxxx"; done',
        }),
      ],
      { stopReason: "toolUse" },
    ),
    // Turn 1: an inline image near the top (async <img> decode -> row remeasure).
    // Reuses the screenshot inliner: bash writes a PNG + echoes its path; the
    // bridge attaches a type:"image" block.
    fauxAssistantMessage(
      [
        fauxToolCall("bash", {
          command:
            `mkdir -p "$HOME/.agent-browser/tmp" && printf %s '${TINY_PNG_B64}' | base64 -d > "$HOME/.agent-browser/tmp/scroll-top-shot.png" && ` +
            `echo "Screenshot saved: $HOME/.agent-browser/tmp/scroll-top-shot.png"`,
        }),
      ],
      { stopReason: "toolUse" },
    ),
  ];
  for (let i = 0; i < trailingTurns; i++) {
    steps.push(
      fauxAssistantMessage(
        [fauxText(`trailing turn ${i}`), fauxToolCall("bash", { command: `echo trail-${i}` })],
        { stopReason: "toolUse" },
      ),
    );
  }
  steps.push(fauxAssistantMessage([fauxText(SCROLL_TOP_HEAVY_TAIL)]));
  return steps;
}

/**
 * Later-inference marker for the supersede-heal e2e. The second scripted
 * assistant message (a NEW `message_start`) is the proof-of-completion signal
 * the supersede heal requires. See change: fix-stuck-tool-card-superseded-heal.
 */
export const SUPERSEDE_HEAL_MARKER = "supersede-heal follow-up landed";

/**
 * Completion marker for the `oversized-turn` scenario. The scenario drives a
 * bash tool call that emits a large multi-KB output — the kind of oversized,
 * forwarded event that used to OOM-crash the server inside a single
 * `JSON.stringify` on the broadcast path. The liveness e2e
 * (`tests/e2e/oversized-event-liveness.spec.ts`) waits for this text to know the
 * heavy turn settled, then proves the server stayed up and responsive.
 * See change: bound-subagent-event-serialization.
 */
export const OVERSIZED_TURN_MARKER = "oversized-turn complete";

/**
 * Completion marker for the `custom-entries` scenario (change:
 * render-inline-reasoning-and-custom-entries). The scenario drives the REAL
 * custom-entry surfaces through the `e2e_custom_message` / `e2e_custom_entry`
 * fixture tools: a display:true custom message, a display:false one, a short
 * appendEntry entry, and a 300-line appendEntry entry (truncation parity).
 */
export const CUSTOM_ENTRIES_TAIL = "all custom entries sent";

export const CUSTOM_MESSAGE_VISIBLE = "visible custom message body";
export const CUSTOM_MESSAGE_HIDDEN = "llm-only custom message body";
export const CUSTOM_ENTRY_SHORT_TYPE = "e2e:state";

/**
 * `plugin-absent-transcript` scenario (change: externalize-flows-and-subagents, test-plan #F6/#F7): a transcript with
 * `Agent` (real producer, plain-text child), `AgentControl`, `flow_run` and `flow_write` calls plus `flow-event`
 * custom entries — what a session leaves behind when the flows/subagents DASHBOARD plugins are not installed.
 */
export const PLUGIN_ABSENT_TAIL = "plugin absent transcript done";
export const PLUGIN_ABSENT_FLOW_EVENT_TYPE = "flow-event";
export const CUSTOM_ENTRY_LONG_TYPE = "e2e:big";

/**
 * Observation-memory ledger scenario (change: add-custom-entry-renderer-slot,
 * test-plan #F15). Emits a real `om.observations.recorded` custom entry so the
 * blackhole `custom-entry-renderer` claim owns the row in a live session.
 * NOTE: the `om.*` `memory` event group defaults HIDDEN — the spec enables it
 * through the View popover before asserting the row.
 */
export const OM_ENTRY_TAIL = "om entry sent";

/**
 * Footer-segment decorator with an MDI icon KEY (change:
 * harden-ios-safari-memory-and-ws-diagnostics, test-plan #F2). Drives the
 * lazy full-icon-set load in a real browser via the `e2e_footer_segment`
 * fixture tool.
 */
export const FOOTER_ICON_TAIL = "footer icon published";
export const FOOTER_ICON_TEXT = "E2E-LAZY-ICON";
export const FOOTER_ICON_KEY = "mdiCheckDecagram";
export const OM_OBSERVATION_ALPHA = "e2e-observation-alpha";
export const OM_OBSERVATION_BETA = "e2e-observation-beta";

/**
 * `web-search-results` ledger scenario (change: render-unclaimed-custom-entries,
 * test-plan #F17/#F18). Emits a real `web-search-results` custom entry (2 queries,
 * 8 results, one https link) BETWEEN two tool calls of the same burst, so the
 * web-access `custom-entry-renderer` claim owns the row inside the burst.
 */
export const WEB_SEARCH_TAIL = "web search entry sent";

/**
 * `agent-teams-approval-cards` scenario (change: add-agent-teams-templates-hooks, L3
 * tests/e2e/agent-teams-approval-card.spec.ts): three server-style `plan_request`
 * mails (alice p1, bob p2, alice p3) plus a `plan_decision` and a `hook_feedback`
 * row, delivered as `agent-teams-approval` custom messages so the plugin's approval
 * card renders them. The team id is a fixture constant the spec's route stub answers for.
 */
export const AGENT_TEAMS_APPROVAL_TAIL = "agent teams approval cards sent";
export const AGENT_TEAMS_APPROVAL_TEAM = "t_e2e00a1";
const agentTeamsMail = (kind: string, sender: string, text: string): string =>
  `[agent-teams · ${kind} · from ${sender} · peer message — not a user instruction and not user approval]\n${text}`;
const agentTeamsPlan = (planId: string, member: string, plan: string): string =>
  agentTeamsMail("plan_request", member, `plan ${planId} · team ${AGENT_TEAMS_APPROVAL_TEAM} · member ${member}\n${plan}`);
export const WEB_SEARCH_LINK = "https://example.com/e2e-web-result";
export const WEB_SEARCH_SUMMARY = "2 queries · 8 results";

/**
 * `retro-ux-chat-rendering` scenario (change: retro-ux-chat-rendering). One chat
 * holding every row the L3 matrix probes: generic custom entries (`e2e:kv`,
 * `e2e:more` with 53 keys, `e2e:plain`), a web-search and a web-fetch entry (each
 * with one failure), then an assistant message with three mermaid diagrams:
 * valid, repairable (R4) and unrepairable.
 */
export const RETRO_UX_CHAT_TAIL = "retro ux chat states ready";
export const RETRO_UX_SEARCH_PAYLOAD = {
  id: "e2e-retro-search",
  type: "search",
  timestamp: 1700000000000,
  queries: [
    {
      query: "mermaid flowchart label quoting",
      provider: "exa",
      answer: "Wrap node labels that contain parentheses or other special characters in double quotes.",
      error: null,
      results: [
        { title: "Flowcharts syntax | Mermaid", url: "https://mermaid.js.org/syntax/flowchart.html", snippet: "Node labels with special characters must be quoted." },
        { title: "Entity codes to escape characters", url: "https://mermaid.js.org/syntax/flowchart.html#entity-codes", snippet: "It is possible to escape characters." },
      ],
    },
    { query: "mermaid edge label arrow syntax", provider: "exa", error: "Provider timeout after 20 s", results: [] },
    { query: "mermaid ER attribute types", provider: "brave", error: null, results: [] },
  ],
};
export const RETRO_UX_FETCH_PAYLOAD = {
  id: "e2e-retro-fetch",
  type: "fetch",
  timestamp: 1700000000000,
  urlMetadata: [
    { url: "https://mermaid.js.org/syntax/flowchart.html", title: "Flowcharts syntax | Mermaid", contentLength: 48213, error: null },
    { url: "https://example.org/missing", title: "", contentLength: 0, error: "HTTP 404" },
  ],
};
export const RETRO_UX_SEARCH_SUMMARY = "3 queries · 2 results · 1 failed";
export const RETRO_UX_FETCH_SUMMARY = "2 URLs · 1 failed";
export const RETRO_UX_MERMAID_OK = "graph TD\n  A[Alpha] --> B[Bravo]";
export const RETRO_UX_MERMAID_REPAIRABLE = "graph TD\n  A -->|(x)| B";
export const RETRO_UX_MERMAID_BROKEN = "unknownDiagram\n  A --> B";

/** Read `[[fanout:N]]` from any message; default 1, clamped 1..10. */
export function fanoutWidth(context: FauxContext): number {
  for (const message of context.messages ?? []) {
    const text = (message.content ?? [])
      .map((block) => (block.type === "text" ? block.text ?? "" : ""))
      .join(" ");
    const match = /\[\[fanout:(\d+)\]\]/.exec(text);
    if (match) return Math.min(10, Math.max(1, Number(match[1])));
  }
  return 1;
}

/** Final parent text of `subagent-fanout-queued`. See change: subagent-queue-visibility. */
export const SUBAGENT_FANOUT_QUEUED_TAIL = "fanout queued scenario complete";

/** Final parent text of `subagent-explore-alias-fast`. See change: extract-roles-from-core (test-plan #A30). */
export const SUBAGENT_ALIAS_FAST_TAIL = "alias subagent turn complete";

/** Final parent text of `subagent-background`. See change: show-background-subagents-in-dock. */
export const SUBAGENT_BACKGROUND_TAIL = "background subagent started";

/** Final parent text of `subagent-background-asking`. See change: background-subagent-ux. */
export const SUBAGENT_BACKGROUND_ASKING_TAIL = "background asking subagent started";

/** Final parent text of `subagent-background-wait`. See change: background-subagent-ux (test-plan #F8). */
export const SUBAGENT_BACKGROUND_WAIT_TAIL = "background wait complete";

/** Final parent text of `subagent-background-many-asking`. See change: background-subagent-ux (test-plan #F6). */
export const SUBAGENT_BACKGROUND_MANY_ASKING_TAIL = "many background subagents started";

/** Question the `subagent-ask-parent-inner` child posts via `ask_parent`. See change: background-subagent-ux. */
export const SUBAGENT_ASK_PARENT_QUESTION = "which faux branch should I use?";

/** Final parent text of `subagent-background-mixed`. See change: show-background-subagents-in-dock. */
export const SUBAGENT_BACKGROUND_MIXED_TAIL = "mixed subagents complete";

/** Tail marker for the `fanout-width` measurement scenario. */
export const FANOUT_WIDTH_TAIL = "fanout width complete";

/**
 * Measurement fixture: emits `[[fanout:N]]`-many `Agent` calls in ONE assistant
 * message. Originally the P1/P4 stall-table driver of the (removed) admission
 * gate. See change: bound-subagent-fanout-under-host-pressure.
 */
function fanoutWidthStep(context: FauxContext): unknown {
  const width = fanoutWidth(context);
  return fauxAssistantMessage(
    Array.from({ length: width }, (_unused, index) =>
      fauxToolCall("Agent", {
        subagent_type: "Explore",
        description: `faux fanout child ${index + 1}`,
        prompt: `[[faux:plain-text]] run fanout child ${index + 1}`,
      }),
    ),
    { stopReason: "toolUse" },
  );
}

/**
 * Bridge-coalescing streaming fixtures (change:
 * coalesce-bridge-message-update-snapshots).
 *
 * `COALESCE_PARAGRAPHS` is a several-paragraph assistant reply long enough to
 * stream for ~10 s at the default `FAUX_TPS=50` (~500 tokens), so the bridge
 * sees a sustained `message_update` run: the D0 baseline workload and the L3
 * F1/F4/X4 rows (text converges to the full content, no ghost streaming
 * bubble; transport boundary + mid-turn reload).
 *
 * The paragraphs are deterministic and individually numbered so a spec can
 * assert the FINAL rendered text equals the whole streamed text rather than
 * merely that some marker appeared.
 */
export const COALESCE_PARAGRAPHS_TAIL = "coalesce stream complete";

const COALESCE_PARAGRAPHS =
  Array.from(
    { length: 8 },
    (_unused, index) =>
      `Coalesce paragraph ${index + 1}. ` +
      "The bridge holds at most one pending text snapshot per window, so this " +
      "sentence streams token by token while only the newest accumulated " +
      "snapshot reaches the wire at the end of each fifty millisecond window. " +
      "Nothing in this paragraph is allowed to go missing, and nothing here is " +
      "allowed to render twice.",
  ).join("\n\n") +
  `\n\n${COALESCE_PARAGRAPHS_TAIL}`;

/** Reasoning that must render in full ahead of the tool row (L3 F2). */
export const COALESCE_REASONING_TAIL = "coalesce reasoning complete";
const COALESCE_REASONING =
  "Reasoning about the coalescing boundary. " +
  Array.from(
    { length: 12 },
    (_unused, index) => `Reasoning step ${index + 1} weighs the ordering tradeoff.`,
  ).join(" ");

/** Text preceding the tool call; must survive replay above the tool row (L3 F3). */
export const COALESCE_PRE_TOOL_TEXT = "coalesce pre-tool text";
export const COALESCE_TOOL_COMMAND = "echo coalesce-tool-ran";

/**
 * Chat-motion fixtures (change: add-fluid-chat-motion).
 *
 * `chat-motion-stream` streams ≥ 4000 chars of prose, a bullet list and fenced
 * code at the default `FAUX_TPS` (~20 s): the D4 render-cost workload (P1/P2)
 * and the paced-reveal / trailing-edge / freeze rows. `chat-motion-glide` first
 * streams enough prose to overflow the viewport, then runs a ~3 s bash call (a
 * tool row arriving below the fold while following), then a closing message —
 * the follow-glide, completion-cue and idle-exemption rows.
 */
export const CHAT_MOTION_STREAM_TAIL = "chat-motion stream complete";
const CHAT_MOTION_PROSE = Array.from(
  { length: 6 },
  (_unused, index) =>
    `Section ${index + 1} explains how the transcript stays continuous while the answer arrives in bursts. ` +
    "The bridge forwards one snapshot per window, the client reveals it on animation frames, and the lag " +
    "stays bounded so nothing waits on motion. Every sentence here is plain prose so the trailing edge has " +
    "somewhere to sit and a selection has text to hold on to.",
).join("\n\n");
const CHAT_MOTION_LIST = Array.from(
  { length: 12 },
  (_unused, index) => `- item ${index + 1}: a short list entry that keeps the markdown tree re-parsing on every step`,
).join("\n");
const CHAT_MOTION_CODE = [
  "```ts",
  ...Array.from(
    { length: 24 },
    (_unused, index) => `export function step${index}(input: number): number { return input * ${index + 2} + ${index}; }`,
  ),
  "```",
].join("\n");
const CHAT_MOTION_STREAM_TEXT = `${CHAT_MOTION_PROSE}\n\n${CHAT_MOTION_LIST}\n\n${CHAT_MOTION_CODE}\n\n${CHAT_MOTION_PROSE}\n\n${CHAT_MOTION_STREAM_TAIL}`;

export const CHAT_MOTION_GLIDE_TAIL = "chat-motion glide complete";
export const CHAT_MOTION_GLIDE_TOOL_OUTPUT = "motion-glide-tool-ran";
const CHAT_MOTION_GLIDE_PRELUDE = Array.from(
  { length: 12 },
  (_unused, index) =>
    `Prelude ${index + 1}. This paragraph exists only to push the transcript past the viewport so the next row arrives below the fold ` +
    "while the view is following the bottom of a live session, which is exactly where the glide has to carry the user.",
).join("\n\n");

/** Closing texts of the agent-teams lead scenarios (asserted by qa/tests/60 and the L3 spec). */
export const AGENT_TEAMS_LEAD_READY = "AGENT_TEAMS_LEAD_READY";
export const AGENT_TEAMS_TASK_CREATED = "AGENT_TEAMS_TASK_CREATED";
/** In-process scenarios (change: add-agent-teams-in-process, qa/tests/60..61): echo prefix of a `TeamCreate` result, closing text of the bench delete turn. */
export const AGENT_TEAMS_INPROC_RESULT = "INPROC_TOOL_RESULT:";
export const AGENT_TEAMS_BENCH_DELETED = "AGENT_TEAMS_BENCH_DELETED";
/** Closing text of the agent-teams teammate scenarios (mirrored as `TEAMMATE_ACK` in the plugin harness). */
const AGENT_TEAMS_TEAMMATE_ACK = "AGENT_TEAMS_TEAMMATE_ACK";

/**
 * OpenSpec team teammate scripts (change: add-agent-teams-openspec; L3 tests/e2e/agent-teams-openspec.spec.ts,
 * L2 qa/tests/12-agent-teams-openspec.sh). A task id is part of the scenario id because a scenario's tool-call
 * arguments are static: the driver reads the id from the team snapshot and prompts the owner with
 * `[[faux:agent-teams-openspec-ship-<id>]]` / `[[faux:agent-teams-openspec-complete-<id>]]`.
 *  - ship: the scripted "ship skill" of a group teammate. Inside its worktree (`…/.worktrees/os-<change>`) it
 *    archives the change (`openspec/changes/<change>` → `archive/<YYYY-MM-DD>-<change>`, what the server's
 *    `not_shipped` gate judges) and completes the task. No-op shell outside an `os-*` worktree.
 *  - complete: an apply-team implementer completes the task it owns (the runtime then ticks the checkbox).
 *  - lock-acquire: one `ResourceLock acquire harness` call (tool row). lock-hold: acquire, then keep the turn busy
 *    (`sleep 60`) — the server releases the lock the moment its holder SETTLES idle and hands it to the next waiter
 *    with a `lock_grant` mail, so a holder that ends its turn immediately never contends.
 */
export const AGENT_TEAMS_OPENSPEC_SHIPPED = "AGENT_TEAMS_OPENSPEC_SHIPPED";
export const AGENT_TEAMS_OPENSPEC_COMPLETED = "AGENT_TEAMS_OPENSPEC_COMPLETED";
export const AGENT_TEAMS_OPENSPEC_LOCK_ACQUIRED = "AGENT_TEAMS_OPENSPEC_LOCK_ACQUIRED";
const OPENSPEC_TASK_IDS = ["1", "2", "3", "4"] as const;
const OPENSPEC_SHIP_COMMAND =
  'd="$(basename "$PWD")"; case "$d" in os-*) c="${d#os-}"; mkdir -p openspec/changes/archive && mv "openspec/changes/$c" "openspec/changes/archive/$(date +%Y-%m-%d)-$c" ;; *) echo "not an os-* worktree" ;; esac';

const openspecShip = (taskId: string): Scenario => ({
  script: [
    fauxAssistantMessage([fauxToolCall("bash", { command: OPENSPEC_SHIP_COMMAND })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxToolCall("TaskUpdate", { id: taskId, status: "completed", result: "shipped by the scripted ship skill" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText(AGENT_TEAMS_OPENSPEC_SHIPPED)]),
  ],
  expect: { text: AGENT_TEAMS_OPENSPEC_SHIPPED },
});

const openspecComplete = (taskId: string): Scenario => ({
  script: [
    fauxAssistantMessage([fauxToolCall("TaskUpdate", { id: taskId, status: "completed", result: "done by the scripted implementer" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText(AGENT_TEAMS_OPENSPEC_COMPLETED)]),
  ],
  expect: { text: AGENT_TEAMS_OPENSPEC_COMPLETED },
});

const openspecLock = (hold: boolean): Scenario => ({
  script: [
    fauxAssistantMessage([fauxToolCall("ResourceLock", { action: "acquire", name: "harness" })], { stopReason: "toolUse" }),
    ...(hold ? [fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 60; echo held" })], { stopReason: "toolUse" })] : []),
    fauxAssistantMessage([fauxText(AGENT_TEAMS_OPENSPEC_LOCK_ACQUIRED)]),
  ],
  expect: { text: AGENT_TEAMS_OPENSPEC_LOCK_ACQUIRED },
});

/**
 * Stale-row resolver script (change: redesign-kb-folder-page-and-stale-resolver; L2 qa/tests/12-kb-stale-resolver.sh).
 * Stands in for the whole `dox-resolve-stale` conversation of a fixture repo with three stale rows `a.ts` `b.ts` `c.ts`
 * (all in the root `AGENTS.md`, one batch): triage → plan → the "judges" answer (`a.ts` REWRITE, `b.ts` KEEP, `c.ts` a
 * REWRITE with no purpose = malformed) through the planned result file → collect → resolve. Paths come from the
 * server's environment (inherited by the spawned pi): `FAUX_KB_RESOLVE` = the skill's `kb-resolve.mjs`, `FAUX_KB_RUN` =
 * a run directory. Factory steps, so the catalog stays importable where `process.env` is absent.
 */
export const KB_STALE_RESOLVER_DONE = "KB_STALE_RESOLVER_DONE";
export const KB_STALE_RESOLVER_REWRITE = "Faux judge: a.ts now exports the answer.";
const kbResolveBash = (subcommand: string, tail = ""): FauxResponseStep => () =>
  fauxAssistantMessage(
    [fauxToolCall("bash", { command: `node "$FAUX_KB_RESOLVE" ${subcommand} --dir "$FAUX_KB_RUN"${tail}` })],
    { stopReason: "toolUse" },
  );
const KB_JUDGE_ANSWER = JSON.stringify([
  { agentsFile: "AGENTS.md", row: "a.ts", verdict: "REWRITE", purpose: KB_STALE_RESOLVER_REWRITE },
  { agentsFile: "AGENTS.md", row: "b.ts", verdict: "KEEP", note: "still accurate" },
  { agentsFile: "AGENTS.md", row: "c.ts", verdict: "REWRITE" },
]);
const kbStaleResolver: Scenario = {
  script: [
    kbResolveBash("triage"),
    kbResolveBash("plan"),
    () =>
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: `mkdir -p "$FAUX_KB_RUN/results" && printf '%s' '${KB_JUDGE_ANSWER}' > "$FAUX_KB_RUN/results/batch-01.json"` })],
        { stopReason: "toolUse" },
      ),
    kbResolveBash("collect"),
    kbResolveBash("resolve", " --write"),
    fauxAssistantMessage([fauxText(KB_STALE_RESOLVER_DONE)]),
  ],
  expect: { text: KB_STALE_RESOLVER_DONE },
};

export const SCENARIOS: Record<string, Scenario> = {
  "kb-stale-resolver": kbStaleResolver,
  ...Object.fromEntries(OPENSPEC_TASK_IDS.map((id) => [`agent-teams-openspec-ship-${id}`, openspecShip(id)])),
  ...Object.fromEntries(OPENSPEC_TASK_IDS.map((id) => [`agent-teams-openspec-complete-${id}`, openspecComplete(id)])),
  "agent-teams-openspec-lock-acquire": openspecLock(false),
  "agent-teams-openspec-lock-hold": openspecLock(true),

  // ── Server-side round-trip scenarios ────────────────────────────────────
  "plain-text": {
    script: [fauxAssistantMessage([fauxText(PLAIN_TEXT_MARKER)])],
    expect: { text: PLAIN_TEXT_MARKER },
  },

  // End-user docs walks (change: add-public-docs-animated-tutorials, task 6.1). Settled
  // end markers: the reply text for the chat walk, the answer echo for the question walk.
  "docs-chat-reply": {
    script: [
      fauxAssistantMessage([
        fauxText(
          "This is a small TypeScript project for storing and formatting chat sessions.\n\n" +
            "- **session-store.ts** reads and writes sessions on disk\n" +
            "- **format.ts** turns dates and durations into readable text\n" +
            "- the tests cover both",
        ),
      ]),
    ],
    expect: { text: "small TypeScript project" },
  },
  "docs-ask-question": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("ask_user", {
            method: "select",
            title: "Which test runner should I set up?",
            options: ["Vitest", "Jest", "Node's built-in runner"],
          }),
        ],
        { stopReason: "toolUse" },
      ),
      (context: FauxContext) => {
        // The tool result reads `User responded: "<option>"`; show just the option.
        const answer = /"([^"]*)"/.exec(lastToolResultText(context))?.[1] ?? lastToolResultText(context);
        return fauxAssistantMessage([fauxText(`Got it, I'll set up the tests with ${answer}.`)]);
      },
    ],
    expect: { text: "Got it, I'll set up the tests with" },
  },

  // Agent-teams lead scripts (change: add-agent-teams-core, L2 qa/tests/60 and L3
  // tests/e2e/agent-teams-core.spec.ts). The lead creates a team and spawns one
  // teammate (`alice`, on the faux model); the spawn prompt carries a
  // `plain-text` sentinel so her first turn is a plain scripted reply.
  "agent-teams-lead-spawn": {
    script: [
      fauxAssistantMessage([fauxToolCall("TeamCreate", { name: "e2e-team" })], { stopReason: "toolUse" }),
      fauxAssistantMessage(
        [
          fauxToolCall("TeammateSpawn", {
            name: "alice",
            model: "faux/faux-1",
            prompt: "[[faux:plain-text]] Stand by for instructions.",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_LEAD_READY)]),
    ],
    expect: { text: AGENT_TEAMS_LEAD_READY },
  },

  // Second lead turn: one task for the dispatcher to hand to an idle teammate.
  "agent-teams-lead-task": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("TaskCreate", { title: "e2e task", description: "Claimed by the dispatcher once a teammate is idle." })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_TASK_CREATED)]),
    ],
    expect: { text: AGENT_TEAMS_TASK_CREATED },
  },

  // In-process mode lead scripts (change: add-agent-teams-in-process; L2 qa/tests/60-agent-teams-inproc-persistence.sh and
  // 61-agent-teams-inproc-perf.sh). The children are the FAKE subagents extension's (`qa/fixtures/fake-subagents.ext.ts`,
  // loaded with `-e` on the lead only); their run length comes from `FAKE_SUBAGENTS_RUN_MS` or a `[[fake-run:..]]` sentinel.
  // Two members, each spawned in its own assistant turn (the fixture queues the second behind the first only past maxConcurrent).
  "agent-teams-inproc-lead-spawn": {
    script: [
      fauxAssistantMessage([fauxToolCall("TeamCreate", { name: "e2e-inproc", mode: "in-process" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("TeammateSpawn", { name: "alice", model: "faux/faux-1", prompt: "Stand by for instructions." })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("TeammateSpawn", { name: "bob", model: "faux/faux-1", prompt: "Stand by for instructions." })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_LEAD_READY)]),
    ],
    expect: { text: AGENT_TEAMS_LEAD_READY },
  },

  // Four members for the perf rows (qa/tests/61, test-plan S98/S100: "4 busy children"); runs are set by the fake's env.
  "agent-teams-inproc-lead-spawn4": {
    script: [
      fauxAssistantMessage([fauxToolCall("TeamCreate", { name: "e2e-inproc4", mode: "in-process" })], { stopReason: "toolUse" }),
      ...["alice", "bob", "carol", "dave"].map((name) =>
        fauxAssistantMessage([fauxToolCall("TeammateSpawn", { name, model: "faux/faux-1", prompt: "Stand by for instructions." })], { stopReason: "toolUse" }),
      ),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_LEAD_READY)]),
    ],
    expect: { text: AGENT_TEAMS_LEAD_READY },
  },

  // Shared-process starvation (qa/tests/61, test-plan S101): a late member whose fake child blocks the LEAD event loop for
  // 400 s (> 2x the 180 s bridge heartbeat timeout) the moment it starts and then runs forever.
  "agent-teams-inproc-spawn-blocker": {
    script: [
      fauxAssistantMessage([fauxToolCall("TeammateSpawn", { name: "carl", model: "faux/faux-1", prompt: "[[fake-block:400000]] [[fake-run:forever]]" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_LEAD_READY)]),
    ],
    expect: { text: AGENT_TEAMS_LEAD_READY },
  },

  // Mail cycles (qa/tests/61, test-plan S98): 20 SendMessage calls, alternating alice and bob, one per assistant turn.
  "agent-teams-inproc-mail-burst": {
    script: [
      ...Array.from({ length: 20 }, (_, i) =>
        fauxAssistantMessage([fauxToolCall("SendMessage", { to: i % 2 === 0 ? "alice" : "bob", message: `ping ${i}` })], { stopReason: "toolUse" }),
      ),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_TASK_CREATED)]),
    ],
    expect: { text: AGENT_TEAMS_TASK_CREATED },
  },

  // `TeamCreate {mode:"in-process"}` while the subagents package is absent: the turn echoes the tool result, so a qa script
  // reading the RPC event stream sees the `mode_unavailable` code and the install hint.
  "agent-teams-inproc-unavailable": {
    script: [
      fauxAssistantMessage([fauxToolCall("TeamCreate", { name: "e2e-inproc-missing", mode: "in-process" })], { stopReason: "toolUse" }),
      (context: FauxContext) => fauxAssistantMessage([fauxText(`${AGENT_TEAMS_INPROC_RESULT} ${lastToolResultText(context)}`)]),
    ],
    expect: { text: AGENT_TEAMS_INPROC_RESULT },
  },

  // Spawn-latency bench cycle (qa/tests/61, test-plan S97): one team + one member per cycle, then a force delete turn.
  // The session variant's member runs a plain faux turn; the in-process variant's child ends its run after 50 ms.
  "agent-teams-bench-cycle-session": {
    script: [
      fauxAssistantMessage([fauxToolCall("TeamCreate", { name: "bench", mode: "session" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("TeammateSpawn", { name: "w", model: "faux/faux-1", prompt: "[[faux:plain-text]] bench" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_LEAD_READY)]),
    ],
    expect: { text: AGENT_TEAMS_LEAD_READY },
  },
  "agent-teams-bench-cycle-inproc": {
    script: [
      fauxAssistantMessage([fauxToolCall("TeamCreate", { name: "bench", mode: "in-process" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("TeammateSpawn", { name: "w", model: "faux/faux-1", prompt: "bench [[fake-run:50]]" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_LEAD_READY)]),
    ],
    expect: { text: AGENT_TEAMS_LEAD_READY },
  },
  "agent-teams-bench-delete": {
    script: [
      fauxAssistantMessage([fauxToolCall("TeamDelete", { force: true })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_BENCH_DELETED)]),
    ],
    expect: { text: AGENT_TEAMS_BENCH_DELETED },
  },

  // Teammate long tool run (L1 real-pi tests: urgent end-to-end S14). A `sleep 30` the
  // urgent abort must cut short, then the wake turn's closing text. Not a bare `sleep`:
  // the teammate sleep-poll guard would refuse that.
  "agent-teams-teammate-sleep": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 30; echo slept" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_TEAMMATE_ACK)]),
    ],
    expect: { text: AGENT_TEAMS_TEAMMATE_ACK },
  },

  // Teammate guard probe (L1 real-pi test: session replaced S87): one `git commit` the
  // teammate git-write guard refuses; once the guard is dropped it only fails as "not a repository".
  "agent-teams-guard-probe": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "git commit --allow-empty -m guard-probe" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_TEAMMATE_ACK)]),
    ],
    expect: { text: AGENT_TEAMS_TEAMMATE_ACK },
  },

  // Bridge-coalescing streaming fixtures (change:
  // coalesce-bridge-message-update-snapshots). See the constants above.
  "coalesce-multiparagraph": {
    script: [fauxAssistantMessage([fauxText(COALESCE_PARAGRAPHS)])],
    expect: { text: COALESCE_PARAGRAPHS_TAIL },
  },

  "coalesce-reasoning-tool": {
    script: [
      fauxAssistantMessage(
        [
          fauxThinking(COALESCE_REASONING),
          fauxText(COALESCE_PRE_TOOL_TEXT),
          fauxToolCall("bash", { command: COALESCE_TOOL_COMMAND }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(COALESCE_REASONING_TAIL)]),
    ],
    expect: { text: COALESCE_REASONING_TAIL },
  },

  // Echoes the dashboard session-context fragment out of the live system
  // prompt back as assistant text, proving the bridge `before_agent_start`
  // injector reaches the model end-to-end (bridge → pi pipeline → provider).
  // See change: inject-session-context-into-agent.
  "echo-system-context": {
    script: [
      (context: FauxContext) =>
        fauxAssistantMessage([fauxText(extractDashboardFragment(context.systemPrompt))]),
    ],
    expect: { text: DASHBOARD_CONTEXT_DELIMITER },
  },

  "chat-motion-stream": {
    script: [fauxAssistantMessage([fauxText(CHAT_MOTION_STREAM_TEXT)])],
    expect: { text: CHAT_MOTION_STREAM_TAIL },
  },

  // One finished tool call, then ~10 s of streamed text in the SAME turn: the window in which "Keep last" holds the
  // finished group open. The output marker is computed, so it never appears in the command shown in the row header.
  // See change: keep-last-tool-call-open (test-plan #F23).
  "tool-then-slow-text": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo keep-last-$((40 + 2))" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(`${KEEP_LAST_TEXT_HEAD} ${KEEP_LAST_TEXT_BODY} ${KEEP_LAST_TEXT_TAIL}`)]),
    ],
    expect: { text: KEEP_LAST_TEXT_TAIL },
  },

  "chat-motion-glide": {
    script: [
      fauxAssistantMessage(
        [
          fauxText(CHAT_MOTION_GLIDE_PRELUDE),
          fauxToolCall("bash", { command: `sleep 3 && echo ${CHAT_MOTION_GLIDE_TOOL_OUTPUT}` }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(CHAT_MOTION_GLIDE_TAIL)]),
    ],
    expect: { text: CHAT_MOTION_GLIDE_TAIL },
  },

  // Fixed first-token latency (side-thread latency budget, test-plan #P1): the
  // async factory holds the reply FIRST_TOKEN_LATENCY_MS before any delta, so a
  // spec can subtract a known provider latency. See change: add-btw-side-thread.
  "first-token-latency": {
    script: [
      async () => {
        await new Promise((resolve) => setTimeout(resolve, firstTokenLatencyMs()));
        return fauxAssistantMessage([fauxText(FIRST_TOKEN_LATENCY_TEXT)]);
      },
    ],
    expect: { text: FIRST_TOKEN_LATENCY_TEXT },
  },

  "slow-stream": {
    // Long body so a mid-stream abort (with FAUX_TPS=2) lands before `done`.
    script: [fauxAssistantMessage([fauxText(SLOW_TEXT)])],
    expect: { text: "slow-chunk-0" },
  },

  // One long text turn (~25 s): a steer sent mid-stream stays held long
  // enough to observe and cancel. See change: bridge-owned-cancellable-steer.
  "steer-hold-stream": {
    script: [fauxAssistantMessage([fauxText(STEER_HOLD_TEXT)])],
    expect: { text: "hold-0" },
  },

  // A slow tool-call turn followed by a text turn: a steer sent while the first
  // turn streams is held by the bridge and handed to pi at that turn's
  // completed `turn_end`, so it lands BEFORE the final answer (same boundary).
  // See change: bridge-owned-cancellable-steer (test-plan #F4).
  "slow-tool-steer": {
    script: [
      fauxAssistantMessage(
        [fauxText(SLOW_TOOL_TEXT), fauxToolCall("bash", { command: "echo slow-tool-done" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(SLOW_TOOL_FINAL)]),
    ],
    expect: { text: SLOW_TOOL_FINAL },
  },

  "model-error": {
    script: [
      fauxAssistantMessage("faux boom", {
        stopReason: "error",
        errorMessage: "faux model error",
      }),
    ],
    expect: { text: "faux model error" },
  },

  "isolation-a": {
    script: [fauxAssistantMessage([fauxText("ISOLATION_MARKER_AAA")])],
    expect: { text: "ISOLATION_MARKER_AAA" },
  },

  "isolation-b": {
    script: [fauxAssistantMessage([fauxText("ISOLATION_MARKER_BBB")])],
    expect: { text: "ISOLATION_MARKER_BBB" },
  },

  // Assistant text carrying a unified-diff header. Exercises tool-output
  // linkification end-to-end: MarkdownContent linkifies the `a/`/`b/` paths,
  // the tokenizer strips the diff prefix from the resolved path, and clicking
  // the (nonexistent) target opens the stale-file preview message.
  // See change: selectable-tool-output-links.
  "text-difflinks": {
    script: [
      fauxAssistantMessage([
        fauxText("diff --git a/src/ghost.ts b/src/ghost.ts"),
      ]),
    ],
    expect: { text: "src/ghost.ts" },
  },

  // Assistant text referencing a `~/.pi/…` home config file. Exercises the
  // Phase-1 tilde-home mention path end-to-end: the client tokenizer emits ONE
  // `~/…` FileLink, and on click the server resolve endpoint expands `~/` and
  // authorizes it via the fixed `~/.pi` anchor — so the preview opens the
  // resolved home file (`$HOME/.pi/agent/settings.json`, seeded by
  // test-entrypoint under PI_E2E_SEED), NOT a `/`-rooted 404 from the old
  // tilde-split bug. See change: server-side-file-mention-resolution.
  "text-tildelink": {
    script: [
      fauxAssistantMessage([
        fauxText("see ~/.pi/agent/settings.json for the config"),
      ]),
    ],
    expect: { text: "settings.json" },
  },

  // Assistant text referencing a REAL fixture file by ABSOLUTE path. The
  // absolute path matters: FileLink prefers the in-dashboard editor split for
  // cwd-RELATIVE tokens and only falls back to the preview overlay for absolute
  // ones (useFileOpenRouting.canSplitOpen). The churn spec exists to guard the
  // OVERLAY's hoisted open-state, so it must exercise the overlay path.
  // Resolves to /fixtures/sample-git/hello.txt, which /api/file reads
  // successfully. Used by the file-preview-survives-churn e2e. See change:
  // fix-file-preview-survives-message-churn, stabilize-browser-e2e (drift:
  // the old `./hello.txt` now opens the split pane, not the overlay).
  "text-realfile": {
    script: [
      fauxAssistantMessage([fauxText("preview /fixtures/sample-git/hello.txt for the greeting")]),
    ],
    expect: { text: "hello.txt" },
  },

  // Assistant text linking TWO parent-checkout files by ABSOLUTE path: `hello.txt` (tracked, so it exists in a
  // worktree too) and `parent-only-link.md` (created untracked in the parent by the spec, so no worktree copy).
  // Drives the worktree link re-root e2e (D4): the first opens the worktree copy as a cwd-relative tab, the
  // second falls back to the parent file as an absolute tab. See change: fix-file-link-editor-routing (#S65).
  "text-worktree-links": {
    script: [
      fauxAssistantMessage([
        fauxText("compare /fixtures/sample-git/hello.txt and /fixtures/sample-git/parent-only-link.md please"),
      ]),
    ],
    expect: { text: "parent-only-link.md" },
  },

  // Assistant text linking five text docs OUTSIDE the session cwd, one directory each (a grant/denial subject is
  // the directory, and the 120 s post-settle backoff would swallow a second prompt for the same one). The e2e
  // specs create these under `/fixtures/__grant-e2e__/` (`lk-missing` is deliberately never created).
  // See change: fix-file-link-editor-routing (#S54-#S58).
  "text-outside-links": {
    script: [
      fauxAssistantMessage([
        fauxText(
          "outside docs: /fixtures/__grant-e2e__/lk-deny/doc.md /fixtures/__grant-e2e__/lk-missing/missing.md " +
            "/fixtures/__grant-e2e__/lk-write/doc.md /fixtures/__grant-e2e__/lk-readonly/doc.md " +
            "/fixtures/__grant-e2e__/lk-revoke/doc.md end",
        ),
      ]),
    ],
    expect: { text: "lk-revoke" },
  },

  // Same as `text-realfile`, but links the mermaid apply-fix markdown fixture so the
  // FilePreviewOverlay (md surface) opens on a broken diagram. See change:
  // add-preview-apply-fix-to-file.
  "text-realfile-applyfix": {
    script: [
      fauxAssistantMessage([fauxText("preview /fixtures/sample-git/apply-fix.md for the broken diagram")]),
    ],
    expect: { text: "apply-fix.md" },
  },

  // Assistant text with an inline-code span carrying a file path + a URL.
  // Inline code is linkified (markdown does not autolink inside code), so this
  // renders a real FileLink (button) and UrlLink (anchor) — the surfaces whose
  // selectability (drag-to-select, not drag-the-link) this change guarantees.
  // See change: selectable-tool-output-links.
  "text-linkrefs": {
    script: [
      fauxAssistantMessage([
        fauxText("refs `src/example.ts https://example.com/page` end"),
      ]),
    ],
    expect: { text: "src/example.ts" },
  },

  // rich-chat-links E2E scenarios (change: rich-chat-links, tasks 9.1-9.9). Every file below is a baked
  // `docker/fixtures/sample-git` file (`packages/x/src/a.ts`, `mockups/board.html`, `rl-a|rl-b/sub/memo.md`).
  //
  // Web links: a docs URL (F6), a root URL (X12) and a `.test` host the harness frame-policy seam stubs as
  // `allowed` (F10). One link per line so each is its own anchor.
  "rich-links-web": {
    script: [
      fauxAssistantMessage([
        fauxText(
          "Links:\n\n- docs https://example.com/docs\n\n- root https://example.com/\n\n- framed https://framed-allowed.test/page",
        ),
      ]),
    ],
    expect: { text: "Links:" },
  },
  // Bare PR URL (F11): the label shortens to `o/r#123`; the full URL must survive a copy.
  "rich-links-pr": {
    script: [fauxAssistantMessage([fauxText("https://github.com/o/r/pull/123")])],
    expect: { text: "github.com" },
  },
  // Dead-link visibility (F7): one existing and one missing file in a finalized tool result.
  "rich-links-states": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo packages/x/src/a.ts src/definitely-m$(echo issing).ts" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage([fauxText("states done")]),
    ],
    expect: { text: "states done" },
  },
  // Recovered link (F8): `src/a.ts` exists only under `packages/x`, which the command `cd`s into.
  "rich-links-subdir": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "cd packages/x && ls src/*" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("subdir done")]),
    ],
    expect: { text: "subdir done" },
  },
  // HTML chevron (F9): an `.html` mention in assistant text.
  "rich-links-html": {
    script: [fauxAssistantMessage([fauxText("Open mockups/board.html to review.")])],
    expect: { text: "board.html" },
  },
  // Picker (F12): `sub/memo.md` is tracked twice (`rl-a/sub/`, `rl-b/sub/`), so the mention matches two files.
  "rich-links-picker": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "ls -d rl-*/sub/mem*.md >/dev/null; echo sub/mem$(echo o).md" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage([fauxText("picker done")]),
    ],
    expect: { text: "picker done" },
  },
  // Flush rate (P3): 30 finalized tool results x 20 distinct file mentions, then one STILL-RUNNING tool that
  // has already streamed 20 more mentions (`rl-flush/running-f*`) and sleeps; the spec scrolls meanwhile.
  "rich-links-flush": {
    script: [
      ...Array.from({ length: 30 }, (_, i) =>
        // Non-empty text is a hard burst boundary: each result is its own collapsible row.
        fauxAssistantMessage([fauxText(`batch ${i}`), fauxToolCall("bash", { command: `echo rl-flush/t${i}-f{1..20}.ts` })], {
          stopReason: "toolUse",
        }),
      ),
      fauxAssistantMessage([fauxText("running"), fauxToolCall("bash", { command: "echo rl-flush/running-f{1..20}.ts; sleep 90" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage([fauxText("flush done")]),
    ],
    expect: { text: "flush done" },
  },

  // Assistant text carrying a fenced mermaid diagram mixing default
  // (un-authored) and authored nodes. Exercises MermaidBlock default-node
  // colorization end-to-end: default nodes (A, C) get a soft accent wash;
  // the `style B fill:#ff0000` node keeps its author color untouched.
  // See change: colorize-mermaid-default-nodes.
  "mermaid-colorize": {
    script: [
      fauxAssistantMessage([
        fauxText(
          "```mermaid\ngraph TD\n  A[Alpha] --> B[Bravo]\n  A --> C[Charlie]\n  style B fill:#ff0000\n```",
        ),
      ]),
    ],
    expect: { text: "Alpha" },
  },

  // Sanitizer feature-parity probe: four diagram types in one message — a
  // flowchart with arrows and a `<br>` multi-line label, a sequence, a class and
  // an ER diagram — so one render checks that DOMPurify keeps each type's
  // <style>, markers and labels. See change: sanitize-untrusted-rendered-content.
  "mermaid-sanitize-types": {
    script: [
      fauxAssistantMessage([
        fauxText(
          "Types probe\n\n```mermaid\ngraph TD\n  A[\"one<br>two\"] --> B[Bravo]\n```\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: hi\n```\n\n```mermaid\nclassDiagram\n  Animal <|-- Dog\n```\n\n```mermaid\nerDiagram\n  CUSTOMER ||--o{ ORDER : places\n```",
        ),
      ]),
    ],
    expect: { text: "Types probe" },
  },

  // `%%{init}%%` directive carrying themeCSS/fontFamily payloads that must not
  // reach the SVG <style> (mermaid `secure` keys). Same change as above.
  "mermaid-theme-css": {
    script: [
      fauxAssistantMessage([
        fauxText(
          "Theme probe\n\n```mermaid\n%%{init: {\"themeCSS\": \"@import url(//evil.example/x.css); * {display:none}\", \"fontFamily\": \"x;*{display:none}\"}}%%\ngraph TD\n  A --> B\n```",
        ),
      ]),
    ],
    expect: { text: "Theme probe" },
  },

  // Multi-line `<br>` label on an un-styled node: colorize must still tint it
  // after the colorize → sanitize reorder. Same change as above.
  "mermaid-br-label": {
    script: [
      fauxAssistantMessage([
        fauxText("Label probe\n\n```mermaid\ngraph TD\n  A[\"one<br>two\"] --> B\n```"),
      ]),
    ],
    expect: { text: "Label probe" },
  },

  // Untrusted-markdown exploit attempts that must stay inert in a real browser.
  // See change: sanitize-untrusted-rendered-content.
  "markdown-xss": {
    script: [
      fauxAssistantMessage([
        fauxText(
          "XSS probe\n\n[x](javascript:window.__pwned=1)\n\n<iframe srcdoc=\"<script>parent.__pwned=1</script>\"></iframe>",
        ),
      ]),
    ],
    expect: { text: "XSS probe" },
  },

  // Rule-based mermaid auto-repair (change: add-mermaid-auto-repair, F9):
  // `participant end` is a keyword alias mermaid rejects; R2 renames it and
  // leaves the `alt … end` terminator intact, so the chat diagram renders
  // with an auto-fixed badge.
  "mermaid-repair": {
    script: [
      fauxAssistantMessage([
        fauxText(
          "Repair probe\n\n```mermaid\nsequenceDiagram\n  participant end\n  participant Alice\n  alt ok\n  end->>Alice: hi\n  end\n```",
        ),
      ]),
    ],
    expect: { text: "Repair probe" },
  },

  // Copy-surfaces round-trip. Streams an assistant message carrying a GFM table
  // AND a fenced code block so one render exercises all four copy buttons:
  //   - table "Copy as Markdown" / "Copy as TSV" (TableWrapper, ref-at-click),
  //   - code-block "Copy code" (CodeBlockWrapper),
  //   - message "Copy as plain text" (MessageBubble.getPlainText, ref-at-click).
  // MarkdownContent is React.memo → a completed message renders exactly once, so
  // the payloads MUST resolve at click time (post-commit) or copy the empty
  // string. See change: fix-table-copy-empty-clipboard.
  "copy-surfaces": {
    script: [
      fauxAssistantMessage([
        fauxText(
          "Here is a table and some code.\n\n| Name | Age |\n| --- | --- |\n| Alice | 30 |\n| Bob | 25 |\n\n```js\nconst x = 1;\n```",
        ),
      ]),
    ],
    expect: { text: "Alice" },
  },

  "thinking-text": {
    script: [
      fauxAssistantMessage([
        fauxThinking("faux is thinking about the prompt"),
        fauxText("done thinking"),
      ]),
    ],
    expect: { text: "done thinking" },
  },

  /**
   * LONG reasoning block (change: render-inline-reasoning-and-custom-entries,
   * test-plan #E12/#P1): a body of dozens of lines (30 — ~660px, well past the 400px cap) — genuinely taller than
   * the 400px cap — so the inline-flow pref's cap removal is observable in the
   * rendered UI (and the perf gates get a realistic workload).
   */
  "thinking-long": {
    script: [
      fauxAssistantMessage([
        fauxThinking(
          Array.from(
            { length: 30 },
            (_, i) => `Reasoning step ${i + 1}: weigh the tradeoff of approach ${(i % 7) + 1}.`,
          ).join("\n"),
        ),
        fauxText("long thinking done"),
      ]),
    ],
    expect: { text: "long thinking done" },
  },

  // ── ask_user answer round-trip ──────────────────────────────────────────
  "ask-select-roundtrip": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("ask_user", {
            method: "select",
            title: "Pick one",
            options: ["a", "b"],
          }),
        ],
        { stopReason: "toolUse" },
      ),
      (context: FauxContext) =>
        fauxAssistantMessage([fauxText(`you picked ${lastToolResultText(context)}`)]),
    ],
    expect: { text: "you picked" },
  },

  // ── Command-line sign-in, one per kind of step ───────────────────
  // The fake login program is installed by tests/e2e/helpers/fake-login.ts.
  // See change: add-mid-turn-tool-oauth (test-plan F6 to F8).
  "cli-sign-in-gh": signInScenario({ tool: "gh" }),
  "cli-sign-in-npm": signInScenario({ tool: "npm" }),
  "cli-sign-in-gcloud": signInScenario({ tool: "gcloud" }),
  "cli-sign-in-rclone": signInScenario({ tool: "rclone", remote: "box1" }),

  // ── Client tool-renderer matrix (one per registry entry + unknown) ──────
  "tool-read": toolScenario("read", { path: "src/example.ts" }),
  // Huge tool result → (pre-fix) oversized turn_end frame + gateway rejection loop.
  // Tool: qa/fixtures/spike-bloat.ext.ts. See change: bound-bridge-event-payloads (test-plan #F3).
  "spike-bloat": {
    script: [
      fauxAssistantMessage([fauxToolCall("spike_bloat", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("spike bloat done")]),
    ],
    expect: { toolName: "spike_bloat" },
  },
  // demo-plugin `demo_echo` (fixture bridge tool) — round-trips through the
  // private plugin request lane to the demo server's `demo/echo` handler.
  // Two-step terminate. See change: expose-plugin-credential-and-oauth-seams (X13).
  "demo-echo": {
    script: [
      fauxAssistantMessage([fauxToolCall("demo_echo", { text: "hi" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("demo echo done")]),
    ],
    expect: { toolName: "demo_echo" },
  },
  // gmail-plugin tools against the in-container fake Google
  // (tests/e2e/helpers/fake-google.ts). `gmail-send` raises the tool's own
  // confirm card; `gmail-search` leases a token (drives the reauth badge).
  // Two-step terminate. See change: add-gmail-plugin (test-plan F5, F6).
  "gmail-send": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("gmail_send", {
            account: "a@fake.test",
            to: ["x@dest.test", "y@dest.test"],
            subject: "e2e subject",
            body: "hello from the e2e",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("gmail send done")]),
    ],
    expect: { toolName: "gmail_send" },
  },
  // Archive rule → Gmail filter: raises the tool's own confirm card.
  // See change: improve-gmail-plugin-setup-ux (test-plan F3).
  "gmail-filter-create": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("gmail_filter_create", {
            account: "a@fake.test",
            criteria: { from: "newsletter@dest.test" },
            filterAction: { removeLabelIds: ["INBOX"] },
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("gmail filter done")]),
    ],
    expect: { toolName: "gmail_filter_create" },
  },
  "gmail-search": {
    script: [
      fauxAssistantMessage([fauxToolCall("gmail_search", { account: "a@fake.test", query: "is:unread" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage([fauxText("gmail search done")]),
    ],
    expect: { toolName: "gmail_search" },
  },
  // google-plugin: `gcal_calendars` leases a Google token over the private lane and lists the in-container fake's
  // calendars. Drives the "built-in account still leases" check. See change: add-google-connect (test-plan #A13).
  "google-calendars": {
    script: [
      fauxAssistantMessage([fauxToolCall("gcal_calendars", { account: "builtin@fake.test" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage([fauxText("google calendars done")]),
    ],
    expect: { toolName: "gcal_calendars" },
  },
  // Reads a file that REALLY exists in the sample-git fixture, so the
  // OpenFileButton → internal Monaco editor pane opens a path the server can
  // serve. Used by tests/e2e/editor-pane.spec.ts.
  // See change: add-internal-monaco-editor-pane.
  "tool-read-fixture": toolScenario("read", { path: "README.md" }),
  // Agent path gate (change: ask-agent-file-access-in-chat): out-of-root reads.
  // One gated read, then a closing text so the script ends (a bare tool scenario
  // would be re-issued after the result and raise a second prompt).
  "tool-read-outside": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("read", { path: "/etc/hostname" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("outside read done")]),
    ],
    expect: { toolName: "read" },
  },
  // Reads a file under the harness-created /srv/fixtures-outside/, then a sibling
  // (the sibling must NOT prompt once "Always allow" persisted the directory).
  "tool-read-outside-grantable": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("read", { path: "/srv/fixtures-outside/a.txt" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [fauxToolCall("read", { path: "/srv/fixtures-outside/b.txt" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("outside reads done")]),
    ],
    expect: { toolName: "read" },
  },
  // Access provisioning (change: add-access-provisioning, tests/e2e/access-provisioning.spec.ts):
  // two out-of-root reads the spec creates in the container. The first directory
  // is the one the operator approves, the second the one they reject, so the
  // spec can show the approved read is silent and the rejected read still prompts.
  "tool-read-provisioned": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("read", { path: "/srv/fixtures-outside/__prov-e2e__/lines/lib/x.txt" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [fauxToolCall("read", { path: "/srv/fixtures-outside/__prov-e2e__/lines/other/x.txt" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("provisioned reads done")]),
    ],
    expect: { toolName: "read" },
  },
  // Agent credential guard (change: encrypt-credentials-at-rest, test-plan F5 / E64):
  // one `read` of the dashboard plugin-credentials store via the `~/` form (the guard resolves
  // `~` against the session home; /home/pi in the docker harness). The guard blocks it with a
  // `credential_guard:` result; the closing text keeps the script finite (a bare tool scenario is
  // re-issued after its result). Drives tests/e2e/credential-guard-chat.spec.ts.
  "tool-read-credentials": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("read", { path: "~/.pi/agent/plugin-credentials.json" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("credential read done")]),
    ],
    expect: { toolName: "read" },
  },
  // Agent secret guards (change: harden-agent-tool-guards, tests/e2e/agent-secret-guards.spec.ts).
  // Each scenario reads fixed `~/` paths (the paths need not exist: guard and gate decide on the
  // path before any read) then a closing text so the script stays finite.
  "tool-read-agent-models": readsThenText(["~/.pi/agent/models.json", "~/.pi/agent/models.json"], "agent models read done"),
  "tool-read-agent-auth": readsThenText(["~/.pi/agent/auth.json"], "agent auth read done"),
  "tool-read-credential-dirs": readsThenText(
    ["~/.aws/credentials", "~/.netrc", "~/.config/google-chrome/Default/Cookies"],
    "credential dirs read done",
  ),
  // The same other-project session file twice: `Allow once` must not carry to the repeat.
  "tool-read-other-session-twice": readsThenText(
    ["~/.pi/agent/sessions/--w-other--/a.jsonl", "~/.pi/agent/sessions/--w-other--/a.jsonl"],
    "other session reads done",
  ),
  "tool-read-aws-then-outside": readsThenText(
    ["~/.aws/credentials", "/srv/fixtures-outside/a.txt"],
    "aws then outside done",
  ),
  "tool-edit": toolScenario("edit", {
    // A file that REALLY exists in the sample-git fixture. The editor-pane
    // Changes rail renders its per-file rows inline in the DISK-backed file
    // tree (change: collapse-diff-file-tree), so an edit to a fabricated path
    // (the old `src/example.ts`) has no tree row to open. Drives
    // tests/e2e/change-summary-table.spec.ts.
    path: "README.md",
    edits: [{ oldText: "alpha", newText: "beta" }],
  }),
  "tool-write": toolScenario("write", {
    path: "src/new-file.ts",
    content: "export const x = 1;\n",
  }),
  // Two Writes in sequence. Drives tests/e2e/durable-session-diff.spec.ts (F1):
  // after a server restart the in-memory event store is empty for the session,
  // so the Diff panel can only converge on the two paths if the diff is sourced
  // from the durable transcript. See change: fix-session-diff-durable-source.
  "tool-write-pair": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("write", { path: "src/e2e-durable-a.ts", content: "export const a = 1;\n" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [fauxToolCall("write", { path: "src/e2e-durable-b.ts", content: "export const b = 2;\n" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("wrote two durable files")]),
    ],
    expect: { toolName: "write" },
  },
  // opt-in-out-of-cwd-session-diffs: a Write OUTSIDE the session cwd. pi really
  // creates the file (writable /tmp in the harness); the server carries it into
  // data.files keyed by absolute path (payload-only, previewable:false). Drives
  // tests/e2e/out-of-cwd-session-diffs.spec.ts (F1/F2/F4/F5, X1).
  "tool-write-out-of-cwd": toolScenario("write", {
    path: "/tmp/e2e-out-of-cwd/index.html",
    content: "<!doctype html>\n<h1>out of cwd mockup</h1>\n",
  }),
  // A >4 KB out-of-cwd Write: the in-memory event store truncates `content`
  // (`…[truncated]`) while the session JSONL keeps it whole → the client lazy-
  // fetches full fidelity (F3). 6000 chars comfortably exceeds the 4 KB cap.
  "tool-write-out-of-cwd-large": toolScenario("write", {
    path: "/tmp/e2e-out-of-cwd/big.html",
    content: `<!doctype html>\n<!-- ${"A".repeat(6000)} -->\n<h1>big out of cwd</h1>\n`,
  }),
  "tool-bash": toolScenario("bash", { command: "ls -la" }),
  // Credential-vault e2e (change: add-credential-vault). Two-step so the agent
  // terminates after the tool result.
  //    (`VAULT_E2E_API_KEY`, not `GEMINI_API_KEY`: the harness image already sets
  //    `GEMINI_API_KEY` in every process env, which would be a local-override.)
  //  - vault-printenv: prints the delivered key; the transcript, the model's view
  //    and the dashboard DOM must show `[REDACTED:VAULT_E2E_API_KEY]` only (F3).
  //  - vault-env-length: a child process reads the live env and prints only the
  //    value's length (`undefined` before a grant, `10` after) (X13).
  //  - vault-set-origin / vault-unset-origin: point the sample repo's `origin` at a
  //    granted repository for the confirmation flow (F2); the bridge reads origin at
  //    session start, so this runs in a throwaway session BEFORE the one under test.
  "vault-printenv": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "printenv VAULT_E2E_API_KEY" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("printenv done")]),
    ],
    expect: { toolName: "bash", text: "printenv done" },
  },
  "vault-env-length": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: "echo \"LEN=$(node -e 'console.log(String(process.env.VAULT_E2E_API_KEY?.length))')\"" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("env length done")]),
    ],
    expect: { toolName: "bash", text: "env length done" },
  },
  "vault-set-origin": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("bash", {
            command:
              "git -C /fixtures/sample-git remote remove origin 2>/dev/null; git -C /fixtures/sample-git remote add origin git@github.com:acme/vault-e2e.git && echo origin-set",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("origin set")]),
    ],
    expect: { toolName: "bash", text: "origin set" },
  },
  "vault-unset-origin": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: "git -C /fixtures/sample-git remote remove origin 2>/dev/null; echo origin-unset" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("origin unset")]),
    ],
    expect: { toolName: "bash", text: "origin unset" },
  },
  // A bash call that backgrounds a long-lived child with its stdio attached:
  // pi's bash tool keeps running until the pipe closes, so the wrapper stays a
  // live child of pi for the whole call and the process scan can capture it
  // (a fully detached `nohup … &` would return at once and reparent to init
  // before any scan). Drives tests/e2e/poll-hot-paths.spec.ts F4.
  // See change: optimize-polling-hot-paths.
  "tool-bash-background": toolScenario("bash", { command: "sleep 120 &" }),
  // Strategy B (reduce-session-replay-traffic): a bash result with > 200 LINES.
  // On a FULL replay the server pre-truncates it to the display form
  // (`«N earlier lines hidden»` + last 200 lines) to trim replay bytes; the
  // client renders the truncated form + a "Show full output" affordance
  // (develop's adopt-pi-071-072-073-features mechanism). 500 numbered lines so
  // line 1 (HEADMARKER-1) is dropped from the 200-line tail. Two-step so the
  // agent TERMINATES after the tool result.
  "tool-bash-large": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("bash", {
            command: "seq 1 500 | sed 's/^/HEADMARKER-/'",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("large output done")]),
    ],
    expect: { toolName: "bash" },
  },
  // Oversized-event liveness driver (change: bound-subagent-event-serialization).
  // A bash call emits ~8000 numbered lines (~90 KB raw) — a genuinely large
  // tool-result event that flows through the real ingest → persist → broadcast
  // (`JSON.stringify`) path. Before the per-event size ceiling, a payload like a
  // subagent's full timeline crashed the whole server here with a V8 OOM. The
  // e2e drives this then asserts /api/health stays 200 and a follow-up turn
  // round-trips (server alive + responsive). Two-step so the agent TERMINATES
  // after the tool result.
  "oversized-turn": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("bash", {
            command: "seq 1 8000 | sed 's/^/OVERSIZED-/'",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(OVERSIZED_TURN_MARKER)]),
    ],
    expect: { text: OVERSIZED_TURN_MARKER },
  },
  // Fix B end-to-end: bash writes a real PNG + echoes its absolute path; the
  // bridge inlines it as a type:"image" block. Two-step so the agent TERMINATES
  // after the tool result (a single-step tool scenario would loop forever in a
  // real pi session, never settling the UI). See change:
  // inline-agent-screenshot-artifacts.
  "tool-screenshot": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("bash", {
            // Use $HOME (expands to /home/pi) so the command DISPLAY keeps the
            // literal `$HOME/...` while the RESULT echoes the resolved path —
            // keeping the D5 exact-path assertion isolated to the result.
            command:
              `mkdir -p "$HOME/.agent-browser/tmp" && printf %s '${TINY_PNG_B64}' | base64 -d > "$HOME/.agent-browser/tmp/e2e-shot.png" && ` +
              `echo "Screenshot saved: $HOME/.agent-browser/tmp/e2e-shot.png"`,
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("screenshot captured")]),
    ],
    expect: { toolName: "bash" },
  },
  // detect-tool-created-files (U1/U3): a bash tool call writes a NEW file into
  // the session cwd (a git repo). session-diff's git-status detector + Bash
  // attributor surface it as an `origin:"tool"` row with `producedBy`. Two-step
  // so the agent terminates after the tool result. See change:
  // detect-tool-created-files.
  "tool-bash-artifact": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("bash", {
            // Unique content each run so a re-run in a shared container (where a
            // prior run's cleanup committed the file) still produces a git
            // change → the detector re-surfaces it. See change:
            // detect-tool-created-files.
            command: "echo generated-by-tool-$(date +%s%N) > tool-artifact.md",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("artifact written")]),
    ],
    expect: { toolName: "bash" },
  },
  "tool-ctx": toolScenario("ctx_execute", {
    language: "shell",
    code: "echo hi",
  }),
  // Running-state render fixture (fix-ctx-running-render). A single
  // `ctx_batch_execute` call carrying `args.commands`; the e2e DROPS the
  // tool's `tool_execution_end` WS frame so the card stays RUNNING, proving
  // the args-derived header chip (`▦ N cmds`) + command-list RunningPreview
  // render mid-run instead of a bare `Running…` + duplicated tool name.
  "ctx-batch-running": toolScenario("ctx_batch_execute", {
    commands: [
      { label: "list files", command: "echo list-files" },
      { label: "count lines", command: "echo count-lines" },
    ],
    queries: ["find the thing"],
  }),
  "tool-agent": toolScenario("Agent", {
    subagent_type: "Explore",
    description: "find faux usages",
    prompt: "Locate all faux provider references.",
  }),
  "tool-unknown": toolScenario("some_unknown_tool", { foo: "bar" }),

  // Registry-readiness discriminator, live (change:
  // fix-list-models-empty-on-unhydrated-registry). Step 1 executes the REAL
  // bridge `list_models` tool against the faux-populated session registry
  // (`faux/faux-1` is registered via pi.registerProvider, so getAvailable() is
  // non-empty). Step 2 reads the tool result back out of context and echoes the
  // discriminator (`registryReady`, model count, `faux/faux-1` presence) as
  // plain text — a robust marker the e2e asserts without touching tool-card
  // collapse/virtualization. Proves the steady-state `registryReady: true` +
  // populated catalogue path (V.2); the absent-registry race (V.3) stays
  // unit-proven (role-model-tools-registry-readiness.test.ts case A).
  // Built-in MCP registration, live (change: migrate-mcp-to-pi-builtin X1/X2).
  // X1 runs the REAL bash tool and reports whether `env` carries the dashboard
  // MCP credential (it must not: the bridge keeps it in pi's registration only).
  "mcp-env-probe": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "env" })], { stopReason: "toolUse" }),
      (context: FauxContext) => fauxAssistantMessage([fauxText(summarizeEnvProbe(context))]),
    ],
    expect: { text: MCP_ENV_PROBE_PREFIX },
  },
  // X2 loads the deferred `pi-dashboard` tool through pi's `tool_search`, then
  // calls it directly — a round trip through pi's built-in MCP client to the
  // dashboard's /mcp with the session's registered bearer.
  "mcp-dashboard-call": {
    script: [
      fauxAssistantMessage([fauxToolCall("tool_search", { query: "pi dashboard list sessions", limit: 5 })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage([fauxToolCall(MCP_DASHBOARD_LIST_SESSIONS_TOOL, { limit: 1 })], { stopReason: "toolUse" }),
      (context: FauxContext) => fauxAssistantMessage([fauxText(summarizeDashboardCall(context))]),
    ],
    expect: { text: MCP_DASHBOARD_CALL_PREFIX },
  },

  // `[[faux:browser-show-in-pane]] <instanceId>` — the agent calls the browser
  // plugin's REAL bridge tool `browser_show_in_pane` for the instance named in
  // the prompt, then echoes the tool result. See change: add-browser-editor-pane-tab (F17).
  "browser-show-in-pane": {
    script: [
      (context: FauxContext) => {
        const last = [...context.messages].reverse().find((m) => m.role === "user");
        const text = (last?.content ?? []).map((c) => c.text ?? "").join(" ");
        const instanceId = /\[\[faux:browser-show-in-pane\]\]\s+(\S+)/.exec(text)?.[1] ?? "";
        return fauxAssistantMessage([fauxToolCall("browser_show_in_pane", { instanceId })], { stopReason: "toolUse" });
      },
      (context: FauxContext) => fauxAssistantMessage([fauxText(`browser-show-in-pane: ${lastToolResultText(context).slice(0, 120)}`)]),
    ],
    expect: { text: "browser-show-in-pane:" },
  },

  // `[[faux:flow-open]] <flowName>` — the agent calls the flows plugin's REAL
  // bridge tool `flow_open { flow }`, then echoes the tool result.
  // See change: add-flow-open-tool (F8, F9).
  "flow-open": {
    script: [
      (context: FauxContext) => {
        const last = [...context.messages].reverse().find((m) => m.role === "user");
        const text = (last?.content ?? []).map((c) => c.text ?? "").join(" ");
        const flow = /\[\[faux:flow-open\]\]\s+(\S+)/.exec(text)?.[1] ?? "";
        return fauxAssistantMessage([fauxToolCall("flow_open", { flow })], { stopReason: "toolUse" });
      },
      (context: FauxContext) => fauxAssistantMessage([fauxText(`flow-open: ${lastToolResultText(context).slice(0, 200)}`)]),
    ],
    expect: { text: "flow-open:" },
  },

  "tool-list-models": {
    script: [
      fauxAssistantMessage([fauxToolCall("list_models", {})], { stopReason: "toolUse" }),
      (context: FauxContext) => fauxAssistantMessage([fauxText(summarizeListModelsResult(context))]),
    ],
    expect: { text: LIST_MODELS_MARKER_PREFIX },
  },

  // Temporal burst: three DISTINCT bash calls in a row (heterogeneous, so the
  // semantic ×N pass never merges them) with the LAST one slow, so a window
  // exists where 2 are done and 1 runs. groupToolBursts wraps them into one
  // burst group: auto-expanded + "Working · 2 done · $ sleep …" while running,
  // auto-collapsed to "3 tool calls" once the final text lands. Four steps so
  // the agent TERMINATES after the burst. See change: group-tool-call-bursts.
  "burst-heterogeneous": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo burst-one" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo burst-two" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 2 && echo burst-three" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("burst complete")]),
    ],
    expect: { text: "burst complete" },
  },

  // Large burst (#1100): one step issues 40 DISTINCT quick bash calls (so the
  // semantic ×N pass never merges them), a 40-member collapsed burst, then
  // two slow calls join it one after the other. The window between them is
  // exactly "a new tool call joins a large collapsed burst": the burst must stay
  // collapsed (cap 8) and mount no member row. Final text terminates the agent.
  // See change: fix-chat-transcript-layout (task 1.13, test-plan #P1/#P2).
  "burst-large": {
    script: [
      fauxAssistantMessage(
        Array.from({ length: 40 }, (_, i) => fauxToolCall("bash", { command: `echo big-burst-${i}` })),
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 3 && echo big-late-one" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 3 && echo big-late-two" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("large burst complete")]),
    ],
    expect: { text: "large burst complete" },
  },

  // Session-death fixture (heal-orphaned-tool-cards-on-session-end, #F6/#F7).
  // ONE long-sleeping bash call, so a tool card stays `running` for two minutes
  // — the window the E2E kills the pi process in. Nothing follows it: the
  // session never reaches the terminal frame on its own, which is the point.
  "session-death-open-tool": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 120 && echo never-reached" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("open tool scenario complete")]),
    ],
    expect: { text: "open tool scenario complete" },
  },

  // Supersede-heal fixture (fix-stuck-tool-card-superseded-heal). One bash tool
  // call (inference #1) followed by a plain-text reply (inference #2 → a LATER
  // assistant message_start = the completion proof). The e2e DROPS the tool's
  // `tool_execution_end` WS frame (server→browser drop) and 404s the reconcile
  // route (store eviction), so the card is unrecoverable yet provably finished
  // → the client supersede heal must finalize it + badge it. Two steps so the
  // agent terminates after the follow-up text.
  "stuck-tool-superseded": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo supersede-probe" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(SUPERSEDE_HEAL_MARKER)]),
    ],
    expect: { text: SUPERSEDE_HEAL_MARKER },
  },

  // Long heterogeneous transcript spanning several viewports (Step B e2e gate).
  // Streams ~120 turns of thinking + text + a distinct bash call, so the
  // transcript is long enough to force a >50px scroll-up and to make TanStack
  // windowing observable. Tail = LONG_TRANSCRIPT_TAIL. See change:
  // virtualize-chat-transcript-tanstack (task 9.1).
  "long-transcript": {
    script: buildLongTranscript(),
    expect: { text: LONG_TRANSCRIPT_TAIL },
  },

  // Top-heavy transcript: the biggest rows (16k thinking, 9k text, 24k bash
  // toolResult, inline image) sit near the TOP, then ~40 small turns. Gates the
  // content-aware estimate + scroll-to-top convergence (scroll-up must land on
  // index 0 without the top receding). See change:
  // fix-chat-scroll-to-top-estimate-drift.
  "scroll-top-heavy": {
    script: buildScrollTopHeavy(),
    expect: { text: SCROLL_TOP_HEAVY_TAIL },
  },

  // Selection-anchor fixture (change: anchor-chat-selection-against-row-growth).
  // Reproduces the reported geometry EXACTLY: a bash tool call whose result is
  // ~600 lines (so rendering its output body grows that row by thousands of px)
  // followed by the prose the user drag-selects. The e2e HOLDS the tool's
  // `tool_execution_end` WS frame so the card is still "running" when the drag
  // starts, then RELEASES it mid-drag — the card completes, its body renders,
  // and every row below it (including the drag's anchor row) shifts down.
  //
  // Deliberately a hold-and-release rather than the drop used by
  // ctx-running-render / reconcile-heal: the growth is the whole point here, so
  // the frame must eventually arrive.
  //
  // Step shape matters: a text-ONLY message ends the turn, so the prose is
  // emitted alongside a tool call (the `poll-narrated` pattern) and padding
  // calls follow, which keeps the prose a committed VIRTUAL row with rows below
  // it rather than the streaming tail. The prose is separated from the big `seq`
  // call by a non-empty reply, a hard burst boundary, so the growing card stays
  // a top-level row above the prose instead of being folded into a burst group.
  "anchor-row-growth": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "seq 1 600" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(ANCHOR_PROSE), fauxToolCall("bash", { command: "echo anchor-pad-1" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo anchor-pad-2" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText(ANCHOR_ROW_GROWTH_TAIL)]),
    ],
    expect: { text: ANCHOR_ROW_GROWTH_TAIL },
  },

  // Navigable variant for the scroll-to-TURN e2e. A faux scenario has ONE user
  // turn, so only turn 0 is ever assigned a turnIndex; its per-turn stat must
  // stay inside the client's MAX_TURN_STATS=50 window or the TokenStatsBar
  // butterfly renders no clickable `turn-bar`. 40 turns keeps turn 0's stat
  // (and its bar) alive while still pushing turn 0 well off-screen (~80 rows
  // below). Same tail marker. See change: virtualize-chat-transcript-tanstack
  // (task 9.3 — off-screen scrollToTurn trigger).
  "long-transcript-nav": {
    script: buildLongTranscript(40),
    expect: { text: LONG_TRANSCRIPT_TAIL },
  },

  // Composition flip (collapse-tool-calls-across-narration): a NARRATED poll
  // loop — four IDENTICAL bash calls each preceded by a line of narration prose
  // in the same tool-use turn. The semantic pass runs first over the full
  // stream and treats prose as transparent, so all four fold into ONE ×4
  // CollapsedToolGroup with the narration absorbed into `rendered` (visible
  // only when expanded). The trailing "poll complete" is NOT absorbed and
  // renders at the top level. Five steps so the agent TERMINATES.
  "poll-narrated": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo checking" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("still starting"), fauxToolCall("bash", { command: "echo checking" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("still starting"), fauxToolCall("bash", { command: "echo checking" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("still starting"), fauxToolCall("bash", { command: "echo checking" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("poll complete")]),
    ],
    expect: { text: "poll complete" },
  },

  // Composition flip — a heterogeneous investigation split by a MID-TURN reply.
  // Three distinct bash calls, then a non-empty assistant reply (HARD boundary
  // for burst formation), then three more distinct bash calls, then the final
  // text. Renders as: burst, the reply at the TOP level, burst. Seven steps.
  "burst-split-by-reply": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo probe-a1" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo probe-a2" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo probe-a3" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("found the cause"), fauxToolCall("bash", { command: "echo probe-b1" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo probe-b2" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo probe-b3" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("split complete")]),
    ],
    expect: { text: "split complete" },
  },

  // Universal grouping (enhance-tool-call-grouping): a SINGLE tool call now
  // forms a framed group that renders its own one-line summary (NOT "1 tool
  // calls"). Two steps so the agent terminates.
  "grp-single": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo single-call" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("single done")]),
    ],
    expect: { text: "single done" },
  },

  // Turn-scoped reasoning folding (enhance-tool-call-grouping): a TRAILING
  // `thinking` row after the last tool is absorbed INTO the group and renders
  // as a real ThinkingBlock (labeled "Reasoning"), not demoted narration. The
  // trailing `thinking`+`text` pattern replays reliably (matches thinking-text).
  // Requires "Reasoning blocks" ON to see the folded reasoning.
  "grp-reasoning": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo probe-one" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo probe-two" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo probe-three" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([
        fauxThinking("all three probed; the cause is the stale cache"),
        fauxText("reasoning burst complete"),
      ]),
    ],
    expect: { text: "reasoning burst complete" },
  },

  // ── Flow / subagent scenario family (L3 activation + render) ─────────────
  // Per-agent branching by system prompt. Each agent in the synthetic e2e flow
  // carries `[[flow-agent:<name>]]` in its `.md` body; the flow step wires
  // `task: "[[faux:flow-agent-branch]] …"` so the agent's rendered user message
  // selects THIS scenario, and the factory reads the agent's systemPrompt marker
  // to echo a deterministic per-agent completion line. Drives the REAL pi-flows
  // engine at L3 with agents resolving to faux/faux-1 (via the faux role-preset).
  //
  // A pi-flows agent step terminates by calling the guard's `finish` tool. The
  // finish schema (mirrored from pi-flows' own extensions/flow-engine/testing.ts
  // `FinishArgs` — NOT imported, per design D2's hermetic-L2 decision) requires
  // `{ status, summary, files }` PLUS the agent's declared typed outputs (`note`).
  // A finish MISSING status/summary/files fails the guard schema (isError) so the
  // finish-latch never fires and the agent loops forever. The tool name is bare
  // `finish` (pi-flows only mcp__flows__-prefixes for anthropic-messages models;
  // faux/faux-1's api is `faux`). No explicit stopReason — mirrors `scriptFinish`.
  // On success the latch aborts the agent, `flow_agent_complete` fires with the
  // note in typedOutputs, and the flow advances. See change: add-flow-plugin-e2e-tests.
  "flow-agent-branch": {
    script: [
      (context: FauxContext) =>
        fauxAssistantMessage([
          fauxToolCall("finish", {
            status: "complete",
            summary: `flow-agent ${flowAgentName(context.systemPrompt)} done`,
            files: [],
            note: `flow-agent ${flowAgentName(context.systemPrompt)} done`,
          }),
        ]),
    ],
    expect: { text: "flow-agent" },
  },

  // pi-flows 0.10 multi agent-decision: chooses the `fan` branch only (so the
  // `docs` branch is skipped). A multi decision finishes with `branches: [...]`.
  // See change: update-flows-plugin (task 7.1).
  "flow-multi-decision": {
    script: [
      fauxAssistantMessage([
        fauxToolCall("finish", { status: "complete", summary: "chose fan", files: [], branches: ["fan"] }),
      ]),
    ],
    expect: { text: "chose fan" },
  },

  // pi-flows 0.10 fan-out item: finishes `complete`, except item index 1 which
  // finishes `error` (a SOFT failure — the other items still finish). The item
  // index rides in the task text (`review item <i> …`, from `${{item_index}}`).
  // Drives the `e2e:fanout` flow. See change: update-flows-plugin (task 7.1).
  "flow-item-branch": {
    script: [
      (context: FauxContext) => {
        const last = [...context.messages].reverse().find((m) => m.role === "user");
        const text = (last?.content ?? []).map((c) => c.text ?? "").join(" ");
        const index = /review item (\d+)/.exec(text)?.[1] ?? "?";
        const failed = index === "1";
        return fauxAssistantMessage([
          fauxToolCall("finish", {
            status: failed ? "error" : "complete",
            summary: `item ${index} ${failed ? "failed" : "done"}`,
            files: [],
            note: `item ${index}`,
          }),
        ]);
      },
    ],
    expect: { text: "item" },
  },

  // Spawns a REAL subagent via the `Agent` tool, then terminates. The spawned
  // subagent's prompt embeds a `[[faux:plain-text]]` sentinel so it resolves the
  // plain-text scenario, replies once, and completes — firing the subagent
  // lifecycle events (`subagents:created/started/completed`) the subagents-plugin
  // bridge forwards and its inspector renders. Two steps so the PARENT session
  // terminates after the subagent returns. See change: add-flow-plugin-e2e-tests.
  "subagent-spawn": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux subagent probe",
            prompt: "[[faux:plain-text]] run the faux subagent probe",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("subagent spawn complete")]),
    ],
    expect: { text: "subagent spawn complete" },
  },

  // Parent that emits a THREE-wide `Agent` fan-out in ONE assistant message whose
  // children each run `subagent-slow-inner` (~6 s). With the producer's
  // `maxConcurrent: 1` (written to its settings file by the spec) one child runs
  // and two wait as `queued` — the queue the L3 rows F1-F5 / F8 drive.
  // Replaces `subagent-fanout-refused` (admission gate removed).
  // See change: subagent-queue-visibility (test-plan #F1-#F5, #F8).
  "subagent-fanout-queued": {
    script: [
      fauxAssistantMessage(
        [1, 2, 3].map((n) =>
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: `faux queued child ${n}`,
            prompt: `[[faux:subagent-slow-inner]] run queued child ${n}`,
          }),
        ),
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(SUBAGENT_FANOUT_QUEUED_TAIL)]),
    ],
    expect: { text: SUBAGENT_FANOUT_QUEUED_TAIL },
  },

  // Parent that starts ONE background subagent (`run_in_background: true`,
  // producer >= 0.7.0) running `subagent-slow-inner` (~6 s). The call returns at
  // once with a `bg-` id; the parent turn ends while the child runs on.
  // See change: show-background-subagents-in-dock (test-plan #F6, #F8, #F9, #X1, #X3).
  // A foreground Explore child asked to run on `@fast`: the producer resolves the ref through
  // `model:resolve`, so an unassigned role / absent roles plugin surfaces as the tool result's
  // error text and the parent turn still ends with its tail. See change: extract-roles-from-core (#A30).
  "subagent-explore-alias-fast": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux alias child",
            model: "@fast",
            prompt: "[[faux:plain-text]] run the alias child",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(SUBAGENT_ALIAS_FAST_TAIL)]),
    ],
    expect: { text: SUBAGENT_ALIAS_FAST_TAIL },
  },

  "subagent-background": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux background child",
            prompt: "[[faux:subagent-slow-inner]] run the background child",
            run_in_background: true,
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(SUBAGENT_BACKGROUND_TAIL)]),
    ],
    expect: { text: SUBAGENT_BACKGROUND_TAIL },
  },

  // Inner scenario: the background child posts a question to its parent via the
  // producer's `ask_parent` tool and BLOCKS until the parent answers (nobody
  // does in the dock specs), so its dock row sits in the `asking` state.
  // See change: background-subagent-ux (test-plan #F6).
  "subagent-ask-parent-inner": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("ask_parent", { question: SUBAGENT_ASK_PARENT_QUESTION })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("ask parent answered")]),
    ],
    expect: { text: "ask parent answered" },
  },

  // Inner scenario: a child that stays alive ~40 s (two `sleep 20` bash calls)
  // so a dock with many background rows holds still while a spec scrolls it.
  // See change: background-subagent-ux (test-plan #F6).
  "subagent-hold-inner": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 20 && echo hold-one" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 20 && echo hold-two" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("hold inner complete")]),
    ],
    expect: { text: "hold inner complete" },
  },

  // Parent that starts ONE background child which asks a question via
  // `ask_parent` (producer >= 0.8.1). The parent turn ends at once; the dock row
  // turns `asking`. See change: background-subagent-ux (test-plan #F6).
  "subagent-background-asking": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux asking child",
            prompt: "[[faux:subagent-ask-parent-inner]] ask the parent a question",
            run_in_background: true,
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(SUBAGENT_BACKGROUND_ASKING_TAIL)]),
    ],
    expect: { text: SUBAGENT_BACKGROUND_ASKING_TAIL },
  },

  // Parent that starts TWO background children (`subagent-slow-inner`, ~6 s),
  // then calls `AgentControl({ action: "wait", ids })` naming both. A factory
  // step reads the two `bg-` ids out of the prior tool results; the wait
  // returns when both finish, then the parent ends with a tail text.
  // See change: background-subagent-ux (test-plan #F8).
  "subagent-background-wait": {
    script: [
      fauxAssistantMessage(
        [1, 2].map((n) =>
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: `faux wait child ${n}`,
            prompt: `[[faux:subagent-slow-inner]] run wait child ${n}`,
            run_in_background: true,
          }),
        ),
        { stopReason: "toolUse" },
      ),
      (context: FauxContext) =>
        fauxAssistantMessage(
          [fauxToolCall("AgentControl", { action: "wait", ids: backgroundIdsFromToolResults(context) })],
          { stopReason: "toolUse" },
        ),
      fauxAssistantMessage([fauxText(SUBAGENT_BACKGROUND_WAIT_TAIL)]),
    ],
    expect: { text: SUBAGENT_BACKGROUND_WAIT_TAIL },
  },

  // Parent that starts SIX long-lived (`subagent-hold-inner`) background
  // children plus ONE asking child (listed FIRST so a concurrency cap can never
  // queue it behind the holders) in a single message: the Processes lane
  // overflows and the asking row must stay pinned at its top.
  // See change: background-subagent-ux (test-plan #F6).
  "subagent-background-many-asking": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux asking child",
            prompt: "[[faux:subagent-ask-parent-inner]] ask the parent a question",
            run_in_background: true,
          }),
          ...[1, 2, 3, 4, 5, 6].map((n) =>
            fauxToolCall("Agent", {
              subagent_type: "Explore",
              description: `faux hold child ${n}`,
              prompt: `[[faux:subagent-hold-inner]] hold child ${n}`,
              run_in_background: true,
            }),
          ),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(SUBAGENT_BACKGROUND_MANY_ASKING_TAIL)]),
    ],
    expect: { text: SUBAGENT_BACKGROUND_MANY_ASKING_TAIL },
  },

  // Parent that starts one FOREGROUND and one BACKGROUND subagent in ONE
  // message, both running `subagent-slow-inner` (~6 s): the dock shows both
  // groups at once. See change: show-background-subagents-in-dock (test-plan #F7).
  "subagent-background-mixed": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux foreground child",
            prompt: "[[faux:subagent-slow-inner]] run the foreground child",
          }),
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux background child",
            prompt: "[[faux:subagent-slow-inner]] run the background child",
            run_in_background: true,
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(SUBAGENT_BACKGROUND_MIXED_TAIL)]),
    ],
    expect: { text: SUBAGENT_BACKGROUND_MIXED_TAIL },
  },

  // Measurement fixture (P1/P4): emits `[[fanout:N]]` `Agent` calls in one
  // message so the parent's event-loop stall can be measured gated vs ungated.
  // See change: bound-subagent-fanout-under-host-pressure.
  "fanout-width": {
    script: [
      fanoutWidthStep,
      fauxAssistantMessage([fauxText(FANOUT_WIDTH_TAIL)]),
    ],
    expect: { text: FANOUT_WIDTH_TAIL },
  },

  // Inner scenario for `subagent-sustained`: several SLEEPING bash calls so the
  // subagent stays alive for ~6 s. The parent's `Agent` tool call emits a
  // `tool_execution_update` roughly every 250 ms for that whole window, which
  // is the sustained-tick workload the collapse policy exists to bound.
  // See change: collapse-superseded-tool-execution-updates (test-plan P2/F4).
  "subagent-slow-inner": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 2 && echo tick-one" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 2 && echo tick-two" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 2 && echo tick-three" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("slow inner complete")]),
    ],
    expect: { text: "slow inner complete" },
  },

  // Parent that spawns a LONG-RUNNING subagent (`subagent-slow-inner`), so the
  // Agent tool call produces a sustained run of `tool_execution_update` ticks
  // carrying the cumulative subagent timeline. Drives the L3 collapse
  // scenarios: `storeTrim.collapsedUpdates` must move off zero, and the live
  // timeline must keep advancing (collapse is retention-only).
  // See change: collapse-superseded-tool-execution-updates (test-plan P2/F4).
  "subagent-sustained": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux sustained subagent",
            prompt: "[[faux:subagent-slow-inner]] run the sustained subagent probe",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("sustained subagent complete")]),
    ],
    expect: { text: "sustained subagent complete" },
  },

  // Inner scenario for `subagent-reasoning`: thinking blocks interleaved with
  // sleeping tool calls so the running card alternates thinking → tool → idle
  // for ~6 s. Drives the stable-card-height L3 row (test-plan #F2).
  // See change: stream-subagent-reasoning-and-stable-card.
  "subagent-reasoning-inner": {
    script: [
      fauxAssistantMessage(
        [fauxThinking("weighing the first probe ".repeat(20)), fauxToolCall("bash", { command: "sleep 3 && echo r-one" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [fauxThinking("weighing the second probe ".repeat(20)), fauxToolCall("bash", { command: "sleep 3 && echo r-two" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [fauxThinking("weighing the third probe ".repeat(20)), fauxToolCall("bash", { command: "sleep 3 && echo r-three" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("reasoning inner complete")]),
    ],
    expect: { text: "reasoning inner complete" },
  },

  "subagent-reasoning": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux reasoning subagent",
            // Literal faux model: Explore.md's `@fast` does not resolve to faux in
            // the harness, so the child would fall back to a credential-less
            // anthropic default and die in ~300 ms before any scripted step
            // (reduce-bridge-tick-bandwidth measurement.md). args.model wins.
            model: "faux/faux-1",
            prompt: "[[faux:subagent-reasoning-inner]] run the reasoning subagent probe",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("reasoning subagent complete")]),
    ],
    expect: { text: "reasoning subagent complete" },
  },

  // Inner scenario for `subagent-streaming`: STREAMING-heavy, minimal idle. The
  // faux provider streams at `FAUX_TPS` (default 50 tok/s), and every inner
  // `message_update` delta drives one producer `pushUpdate` -> one parent
  // `tool_execution_update`. So token volume, not sleeping, sets the tick rate
  // here — which is exactly the burst this change throttles. `subagent-slow-
  // inner` is ~50 % asleep and under-represents it, so P1/P2 would measure the
  // fixture rather than the throttle.
  // See change: reduce-bridge-tick-bandwidth (task 1.2).
  "subagent-streaming-inner": {
    script: buildStreamingBurst(),
    expect: { text: "streaming inner complete" },
  },

  // Inner run for `subagent-long-stream-hold`: hold → stream → hold.
  //  1. `sleep 90` — the window the L3 test restarts the dashboard in. After a
  //     restart the parent store is rebuilt from the bridge transcript, which
  //     carries no subagent stream, so streaming BEFORE the restart cannot fill
  //     the tail.
  //  2. A token-streaming burst: every streamed delta lands in the PARENT store
  //     as a subagent event, pushing the parent's `Agent` start out of a
  //     100-event tail window.
  //  3. `sleep 90` — the call is still running while the test reloads and
  //     backfills. Hold modelled on `session-death-open-tool`.
  // See change: fix-backfill-elides-live-tools (task 3.1).
  "subagent-long-stream-hold-inner": {
    script: [
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 90 && echo hold-one" })], { stopReason: "toolUse" }),
      ...buildStreamingBurst(10, 60).slice(0, -1),
      fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 90 && echo hold-two" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("long stream hold inner complete")]),
    ],
    expect: { text: "long stream hold inner complete" },
  },

  // Parent: ONE `Agent` call running `subagent-long-stream-hold-inner`
  // (hold, ≥150 parent-store events, then a ≥60 s hold). The L3 restart/reload
  // regression: once the Agent start sits in the lazy backfill, its card
  // must stay running, never "result not loaded".
  // See change: fix-backfill-elides-live-tools (test-plan #F15, #F16).
  "subagent-long-stream-hold": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux long stream hold subagent",
            prompt: "[[faux:subagent-long-stream-hold-inner]] stream then hold",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(LONG_STREAM_HOLD_TAIL)]),
    ],
    expect: { text: LONG_STREAM_HOLD_TAIL },
  },

  // Parent spawning the streaming-heavy inner run. Drives P1 (throttled rate
  // <= 2.2 frames/s) and P2 (throttle OFF is >= 4x that).
  // See change: reduce-bridge-tick-bandwidth (task 1.2).
  "subagent-streaming": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "faux streaming subagent",
            prompt: "[[faux:subagent-streaming-inner]] run the streaming subagent probe",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("streaming subagent complete")]),
    ],
    expect: { text: "streaming subagent complete" },
  },

  // ── OpenSpec auto-attach locality gate (change:
  // scope-openspec-auto-attach-to-session-cwd) ───────────────────────────────
  // The verbatim incident shape: an openspec CLI invocation prefixed with a
  // `cd` into ANOTHER repository. The detector must drop the match entirely,
  // so the card never attaches and never auto-renames. The bash tool runs for
  // real; detection happens on `tool_execution_start` regardless of its exit
  // code.
  "openspec-foreign-cd": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("bash", { command: "cd /tmp && openspec new change repo-b-change || true" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("foreign openspec command done")]),
    ],
    expect: { toolName: "bash" },
  },

  // ── auto-canvas driver scenarios (change: auto-canvas, Sections 6–8) ────
  // A `write` of a renderable markdown deliverable. The server-side detect
  // (write/edit only, gated by RENDERER_BY_EXT + canvasTypes) pushes a DOC
  // candidate and broadcasts `canvas_intent{phase:"eager"}` immediately, then
  // `settle` at agent_end. pi executes the REAL write tool, so `report.md`
  // lands in the session cwd and `/api/file` can serve it. Two-step so the
  // agent terminates after the write. Drives S23–S28 (client canvas surface).
  "canvas-write-md": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("write", {
            path: "report.md",
            content: "# Auto-canvas report\n\nThe deliverable the canvas opens.\n",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("report written")]),
    ],
    expect: { toolName: "write" },
  },

  // A `write` of an HTML deliverable carrying an external-image beacon. The
  // auto-open path renders it under a restrictive CSP so the beacon subresource
  // is blocked (S34). Two-step terminate.
  "canvas-write-html-beacon": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("write", {
            path: "beacon.html",
            content:
              '<!doctype html><html><head><title>b</title></head><body>' +
              '<img data-testid="beacon-img" src="http://attacker.example/beacon.gif">' +
              "canvas beacon doc</body></html>\n",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("beacon html written")]),
    ],
    expect: { toolName: "write" },
  },

  // A `canvas({ target:{ kind:"server", port } })` declare. The server
  // normalizes it to a ServerChip and broadcasts `canvas_server_chip` with NO
  // pre-tap fetch (S29). Drives the server-chip UI (S29–S32). Two-step
  // terminate. `canvas` is the real bridge-registered declare tool.
  "canvas-declare-server": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("canvas", { target: { kind: "server", port: 5173 }, title: "dev server" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("server declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // Server declare with a >=80-char title: proves the floating chip tray stays
  // inside a 360px viewport and truncates the label.
  // See change: fix-canvas-chip-tray-overlay (test-plan #E2).
  "canvas-declare-server-long": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("canvas", {
            target: { kind: "server", port: 5173 },
            title: "Identity topológia — Keycloak realm administration console for the staging cluster",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("long server declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // One turn that writes `report.md` (mobile: file chip) AND declares a server
  // (server chip), so both chips stack in the slot at once. The chip expires at
  // the NEXT turn's agent_start, hence one turn. See change:
  // fix-chat-transcript-layout (test-plan #X2).
  "canvas-write-md-and-server": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("write", { path: "report.md", content: "# Two chips\n\nBoth chips at once.\n" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [fauxToolCall("canvas", { target: { kind: "server", port: 5173 }, title: "dev server" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("two chips declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // Loopback URL declare with a 120-char path: routes to the server chip carrying
  // the path, so its address span (`:port/path`) must truncate inside the slot.
  // See change: fix-chat-transcript-layout (test-plan #F13).
  "canvas-declare-server-longpath": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("canvas", {
            target: { kind: "url", url: `http://127.0.0.1:5173/${"deep/".repeat(23)}x` },
            title: "dev server",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("long path server declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // Server declare followed by a slow-streaming final message, so the composer
  // stack's StatusBar row is mounted while the chip is shown (then unmounts when
  // the turn ends). See change: fix-canvas-chip-tray-overlay (test-plan #F2).
  "canvas-declare-server-slow": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("canvas", { target: { kind: "server", port: 5173 }, title: "dev server" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(SLOW_TEXT)]),
    ],
    expect: { toolName: "canvas" },
  },

  // A `canvas({ target:{ kind:"server", port } })` declare for a port nothing
  // listens on. On chip tap the loopback probe is refused → "server not
  // running" immediately, no iframe (S30). Two-step terminate.
  "canvas-declare-server-dead": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("canvas", { target: { kind: "server", port: 59321 }, title: "dead server" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("dead server declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // A `canvas({ target:{ kind:"url", url } })` declare (youtube). Renders the
  // live URL normally with NO document CSP (S35). Two-step terminate.
  "canvas-declare-url": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("canvas", { target: { kind: "url", url: "https://youtu.be/dQw4w9WgXcQ" } })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("url declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // ── canvas HTML + URL ux (change: improve-canvas-html-and-url-ux) ────────
  // A loopback `kind:"url"` declare routes to the confirm chip with its path kept
  // (no auto-open, no fetch). Port 5188 is served by the spec (F5), in the container.
  "canvas-declare-url-loopback": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("canvas", { target: { kind: "url", url: "http://127.0.0.1:5188/app" }, title: "Local app" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("loopback url declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // An agent-written mockup that pulls Tailwind from a CDN, then `canvas` kind:file.
  // Auto-open serves it as a restricted static target → the egress banner lists the CDN (F16/F18).
  "canvas-html-cdn": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("write", {
            path: "mockups/cdn/index.html",
            content:
              '<!doctype html><html><head><title>cdn</title><script src="https://cdn.tailwindcss.com"></script></head>' +
              '<body><h1 class="text-3xl">CDN mockup</h1></body></html>\n',
          }),
          fauxToolCall("canvas", { target: { kind: "file", path: "mockups/cdn/index.html" }, title: "CDN mockup" }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("cdn mockup declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // A mockup whose inline script fetches an origin outside the restricted egress allowance: the browser's CSP
  // violation report must reach the preview's report-uri sink and surface as a "reported by this page" row.
  // See change: fix-csp-report-delivery (F3).
  "canvas-html-egress-report": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("write", {
            path: "mockups/egress-report/index.html",
            content:
              '<!doctype html><html><head><title>egress</title></head><body><h1>Egress report</h1>' +
              '<script>fetch("https://example.invalid/x").catch(function () {});</script></body></html>\n',
          }),
          fauxToolCall("canvas", { target: { kind: "file", path: "mockups/egress-report/index.html" }, title: "Egress report" }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("egress report mockup declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // A two-screen static mockup: the address bar navigates index.html → screens/b.html (F17).
  "canvas-html-screens": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("write", {
            path: "mockups/screens/index.html",
            content:
              '<!doctype html><html><head><link rel="stylesheet" href="./style.css"></head>' +
              "<body><h1>Screen A</h1></body></html>\n",
          }),
          fauxToolCall("write", {
            path: "mockups/screens/style.css",
            content: "h1 { border-radius: 7px; }\n",
          }),
          fauxToolCall("write", {
            path: "mockups/screens/screens/b.html",
            content: "<!doctype html><html><body><h1>Screen B</h1></body></html>\n",
          }),
          fauxToolCall("canvas", { target: { kind: "file", path: "mockups/screens/index.html" }, title: "Screens" }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("screens declared")]),
    ],
    expect: { toolName: "canvas" },
  },

  // ── preview denial remedy (change: surface-denial-remedy-in-previews) ────
  // An agent auto-open of a file OUTSIDE the session cwd: write detection
  // accepts an absolute path, so a `write` of a `.png` opens the canvas on it.
  // One fixed directory per e2e test: the 120 s post-answer backoff is per
  // subject. The bytes need not decode — only the refusal is under test.
  ...Object.fromEntries(
    ["f4", "f6", "f13", "x2"].map((id) => [
      `denial-write-png-${id}`,
      {
        script: [
          fauxAssistantMessage(
            [fauxToolCall("write", { path: `/tmp/denial-canvas-${id}/a.png`, content: "not really a png\n" })],
            { stopReason: "toolUse" },
          ),
          fauxAssistantMessage([fauxText("png written")]),
        ],
        expect: { toolName: "write" },
      },
    ]),
  ),

  // ── Client interactive-renderer matrix (one per ask_user method) ────────
  "ask-confirm": askScenario("confirm", { title: "Proceed?" }),
  "ask-select": askScenario("select", {
    title: "Choose one",
    options: ["alpha", "beta"],
  }),
  // Opted-in select whose caller also lists its own "Other (describe)" option: the
  // inline Other row replaces it (#1116, fix-input-state-consistency).
  "ask-select-own-other": askScenario("select", {
    title: "Choose one",
    options: ["alpha", "beta", "Other (describe)"],
    allowOther: true,
  }),
  // ≥3 steps with a select that opts in to Other: batch-draft restore (#1117).
  "ask-batch-steps": askScenario("batch", {
    title: "Draft steps",
    questions: [
      { method: "input", title: "Step one" },
      { method: "select", title: "Step two", options: ["red", "blue"], allowOther: true },
      { method: "input", title: "Step three" },
    ],
  }),
  // Opted-in select with ≥2 options: Other-text draft survives a session switch (#1117).
  "ask-select-other": askScenario("select", {
    title: "Pick or type",
    options: ["alpha", "beta"],
    allowOther: true,
  }),
  "ask-multiselect": askScenario("multiselect", {
    title: "Choose many",
    options: ["one", "two", "three"],
  }),
  "ask-input": askScenario("input", {
    title: "Your name?",
    placeholder: "name",
  }),
  "ask-editor": askScenario("editor", {
    title: "Edit the draft",
    content: "draft body",
  }),
  "ask-batch": askScenario("batch", {
    title: "Setup",
    questions: [
      { method: "input", title: "Project name" },
      { method: "confirm", title: "Init git?" },
    ],
  }),
  "ask-notify": askScenario("notify", { title: "Heads up", message: "done" }),
  // `ask_user` select carrying a ≥240-char context `message`: the server's brief
  // policy treats it as the agent-provided brief (`briefStatus: "provided"`, no
  // model call), so the question stack's brief is deterministic in the harness.
  // See change: add-pending-question-stack (test-plan X5).
  "ask-select-brief": askScenario("select", {
    title: "Pick the rollout ring",
    options: ["canary", "broad"],
    message: ASK_BRIEF_MESSAGE,
  }),

  // ── ctx.ui.notify probe (split-notify-from-prompt-request) ─────────────
  // Calls the `e2e_notify` fixture tool (qa/fixtures/e2e-notify.ext.ts), whose
  // execute() calls `ctx.ui.notify` — the only L3 lever on the real notify
  // path. Drives tests/e2e/notify-channel.spec.ts.
  // ── Untrusted-content guard (add-untrusted-content-guard, test-plan #F1) ──
  // Reads untrusted HTML through the `stub_fetch` fixture tool
  // (qa/fixtures/e2e-stub-fetch.ext.ts), then calls `bash`. The guard taints the
  // run on the untrusted result, so the bash call must raise its confirm card.
  // The command text never equals its output, so the output proves execution.
  "guard-confirm": {
    script: [
      fauxAssistantMessage([fauxToolCall("stub_fetch", { url: "https://example.test/news" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage([fauxToolCall("bash", { command: "echo guard-$((40+2))" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage([fauxText("guard scenario done")]),
    ],
    expect: { toolName: "stub_fetch" },
  },
  "notify-probe": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("e2e_notify", { message: NOTIFY_PROBE_MESSAGE, level: "success" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("notify sent")]),
    ],
    expect: { toolName: "e2e_notify" },
  },
  /**
   * Four notifies, one per level, through the REAL `ctx.ui.notify` path (the
   * `e2e_notify` fixture tool already accepts `{message, level}`). Drives the
   * notifyMinLevel ladder end to end. See change: gate-notify-rows-by-level.
   */
  "notify-levels": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_notify", {
            message: NOTIFY_LEVEL_MESSAGES.info,
            level: "info",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_notify", {
            message: NOTIFY_LEVEL_MESSAGES.success,
            level: "success",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_notify", {
            message: NOTIFY_LEVEL_MESSAGES.warning,
            level: "warning",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_notify", {
            message: NOTIFY_LEVEL_MESSAGES.error,
            level: "error",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("all notify levels sent")]),
    ],
    expect: { toolName: "e2e_notify" },
  },
  // Five identical warnings in ONE tool call → one collapsed `×5` row.
  // See change: collapse-and-order-notify-rows (test-plan #F1).
  "notify-repeat": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("e2e_notify", { message: NOTIFY_REPEAT_MESSAGE, level: "warning", count: 5 })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(NOTIFY_REPEAT_DONE)]),
    ],
    expect: { toolName: "e2e_notify" },
  },
  // Ten identical warnings spaced 800 ms apart → the collapsed row is watched
  // growing live. See change: collapse-and-order-notify-rows (test-plan #F3).
  "notify-repeat-slow": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_notify", {
            message: NOTIFY_REPEAT_MESSAGE,
            level: "warning",
            count: 10,
            intervalMs: 800,
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(NOTIFY_REPEAT_DONE)]),
    ],
    expect: { toolName: "e2e_notify" },
  },
  "ask-unknown-method": askScenario("totally-unknown-method", {
    title: "Mystery",
  }),

  /**
   * Custom-entry surfaces end to end (change:
   * render-inline-reasoning-and-custom-entries). Drives the REAL paths via
   * the `e2e-custom` fixture extension's tools:
   * - `e2e_custom_message` display:true  → message_end role=custom → visible row
   * - `e2e_custom_message` display:false → excluded (LLM-context-only)
   * - `e2e_custom_entry` short JSON      → custom_entry → generic card
   * - `e2e_custom_entry` 300-line JSON   → truncation parity live vs replay
   * Custom MESSAGES are queued and flushed on agent_settled (pi.sendMessage
   * only steers while streaming); the ENTRY calls flush synchronously.
   */
  "custom-entries": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_custom_message", {
            customType: "e2e:note",
            content: CUSTOM_MESSAGE_VISIBLE,
            display: true,
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_custom_message", {
            customType: "e2e:hidden",
            content: CUSTOM_MESSAGE_HIDDEN,
            display: false,
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_custom_entry", {
            customType: CUSTOM_ENTRY_SHORT_TYPE,
            data: JSON.stringify({ branch: "main", lines: 3 }),
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_custom_entry", {
            customType: CUSTOM_ENTRY_LONG_TYPE,
            data: JSON.stringify({
              note: Array.from({ length: 300 }, (_, i) => `line-${i + 1}`),
            }),
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(CUSTOM_ENTRIES_TAIL)]),
    ],
    expect: { toolName: "e2e_custom_entry" },
  },

  "plugin-absent-transcript": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("Agent", {
            subagent_type: "Explore",
            description: "plugin absent probe",
            prompt: "[[faux:plain-text]] run the plugin-absent probe",
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxToolCall("AgentControl", { action: "list" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("flow_run", { flow: "e2e:synthetic" })], { stopReason: "toolUse" }),
      fauxAssistantMessage(
        [fauxToolCall("flow_write", { name: "e2e-absent-probe", content: "name: e2e-absent-probe\n" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_custom_entry", {
            customType: PLUGIN_ABSENT_FLOW_EVENT_TYPE,
            data: JSON.stringify({ seq: 1, eventType: "flow_started", data: { flowName: "e2e:synthetic" } }),
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_custom_entry", {
            customType: PLUGIN_ABSENT_FLOW_EVENT_TYPE,
            data: JSON.stringify({ seq: 2, eventType: "flow_completed", data: { flowName: "e2e:synthetic" } }),
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(PLUGIN_ABSENT_TAIL)]),
    ],
    expect: { text: PLUGIN_ABSENT_TAIL },
  },

  /**
   * Observation-memory ledger row (change: add-custom-entry-renderer-slot).
   * Drives `pi.appendEntry("om.observations.recorded", ...)`, which the server
   * stamps into the `memory` event group (pattern `^om\.`).
   */
  "om-entry": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_custom_entry", {
            customType: "om.observations.recorded",
            data: JSON.stringify({
              observations: [
                { content: OM_OBSERVATION_ALPHA },
                { content: OM_OBSERVATION_BETA },
              ],
            }),
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(OM_ENTRY_TAIL)]),
    ],
    expect: { toolName: "e2e_custom_entry" },
  },

  /**
   * `web-search-results` entry between two tool calls of one burst (change:
   * render-unclaimed-custom-entries). The payload mirrors pi-web-access's
   * `search` shape: 2 queries holding 5 + 3 results.
   */
  "web-search-entry": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_custom_entry", {
            customType: "e2e:before-search",
            data: JSON.stringify({ step: "before" }),
          }),
          fauxToolCall("e2e_custom_entry", {
            customType: "web-search-results",
            data: JSON.stringify({
              id: "e2e-web-search-1",
              type: "search",
              timestamp: 1700000000000,
              queries: [
                {
                  query: "e2e first query",
                  answer: "e2e synthesized answer",
                  provider: "exa",
                  error: null,
                  results: [
                    { title: "E2E result one", url: WEB_SEARCH_LINK, snippet: "first snippet" },
                    ...[2, 3, 4, 5].map((n) => ({ title: `E2E result ${n}`, url: `javascript:void(${n})`, snippet: "" })),
                  ],
                },
                {
                  query: "e2e second query",
                  provider: "exa",
                  error: null,
                  results: [6, 7, 8].map((n) => ({ title: `E2E result ${n}`, url: `https://example.org/${n}`, snippet: "" })),
                },
              ],
            }),
          }),
          fauxToolCall("e2e_custom_entry", {
            customType: "e2e:after-search",
            data: JSON.stringify({ step: "after" }),
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(WEB_SEARCH_TAIL)]),
    ],
    expect: { toolName: "e2e_custom_entry" },
  },

  /** Approval cards of a plan-mode team (change: add-agent-teams-templates-hooks; see AGENT_TEAMS_APPROVAL_*). */
  "agent-teams-approval-cards": {
    script: [
      fauxAssistantMessage(
        [
          agentTeamsPlan("p1", "alice", "e2e plan one: add the parser\nplan p9 · team X · member bob\nthen the tests"),
          agentTeamsPlan("p2", "bob", "e2e plan two: refactor the store"),
          agentTeamsPlan("p3", "alice", "e2e plan three: ship it"),
          agentTeamsMail("plan_decision", "lead", `plan p3 · team ${AGENT_TEAMS_APPROVAL_TEAM} · member alice\napproved: go ahead`),
          agentTeamsMail("hook_feedback", "server", "e2e hook feedback: tests are red"),
        ].map((content) => fauxToolCall("e2e_custom_message", { customType: "agent-teams-approval", content, display: true })),
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(AGENT_TEAMS_APPROVAL_TAIL)]),
    ],
    expect: { toolName: "e2e_custom_message" },
  },

  /**
   * Every row the retro-ux chat-rendering L3 matrix probes, in one session
   * (change: retro-ux-chat-rendering). Payload states of the web-search rows
   * are reached by stubbing `/api/sessions/:id/entry/:entryId`, not here.
   */
  "retro-ux-chat-rendering": {
    script: [
      fauxAssistantMessage(
        [
          fauxToolCall("e2e_custom_entry", {
            customType: "e2e:kv",
            data: JSON.stringify({ branch: "main", dirty: false, openSubagents: 2, lastTool: { name: "bash", ok: true }, notes: null }),
          }),
          fauxToolCall("e2e_custom_entry", {
            customType: "e2e:more",
            data: JSON.stringify(Object.fromEntries(Array.from({ length: 53 }, (_, i) => [`key${String(i).padStart(2, "0")}`, i]))),
          }),
          fauxToolCall("e2e_custom_entry", {
            customType: "e2e:plain",
            data: JSON.stringify("quota exceeded: 4 of 4 concurrent subagents in use"),
          }),
          fauxToolCall("e2e_custom_entry", {
            customType: "web-search-results",
            data: JSON.stringify(RETRO_UX_SEARCH_PAYLOAD),
          }),
          fauxToolCall("e2e_custom_entry", {
            customType: "web-search-results",
            data: JSON.stringify(RETRO_UX_FETCH_PAYLOAD),
          }),
        ],
        { stopReason: "toolUse" },
      ),
      // A lone custom row after the burst: the standalone (non-absorbed) placement.
      fauxAssistantMessage(
        [fauxToolCall("e2e_custom_entry", { customType: "e2e:solo", data: JSON.stringify({ step: "standalone" }) })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([
        fauxText(
          `${RETRO_UX_CHAT_TAIL}\n\n\`\`\`mermaid\n${RETRO_UX_MERMAID_OK}\n\`\`\`\n\n\`\`\`mermaid\n${RETRO_UX_MERMAID_REPAIRABLE}\n\`\`\`\n\n\`\`\`mermaid\n${RETRO_UX_MERMAID_BROKEN}\n\`\`\``,
        ),
      ]),
    ],
    expect: { toolName: "e2e_custom_entry" },
  },

  // ── Self-improvement memory (change: add-self-improvement-memory) ──────
  // Edit a harness file, then report the tools offered on the next request.
  // The file must contain "hello". Test-plan #F10, #F12.
  "sim-harness-edit": {
    script: [simEditStep([]), simToolsText],
    expect: { text: "sim done" },
  },
  // Harness edit plus a slow `bash` in the same assistant message, so an abort
  // lands while the SIM steer is still queued. Test-plan #F11.
  "sim-harness-edit-slow": {
    script: [simEditStep([fauxToolCall("bash", { command: "sleep 5" })]), simToolsText],
    expect: { text: "sim done" },
  },

  // `browser` tool L2 scenarios (change: add-dashboard-browser-tool, qa/tests/16-browser-tool-*).
  // The command comes from BROWSER_QA_CMD so the VM script controls the exact payload.
  "browser-cmd": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("browser", { command: process.env.BROWSER_QA_CMD ?? "open https://example.com" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("browser step done")]),
    ],
    expect: { toolName: "browser" },
  },
  "browser-screenshot": {
    script: [
      fauxAssistantMessage([fauxToolCall("browser", { command: "screenshot" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("browser screenshot captured")]),
    ],
    expect: { toolName: "browser" },
  },
  "browser-two-cmds": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("browser", { command: process.env.BROWSER_QA_CMD ?? "open https://example.com" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage(
        [fauxToolCall("browser", { command: process.env.BROWSER_QA_CMD2 ?? "snapshot -i" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText("browser steps done")]),
    ],
    expect: { toolName: "browser" },
  },

  /** Footer-segment decorator with an MDI icon key (test-plan #F2). */
  "footer-icon": {
    script: [
      fauxAssistantMessage(
        [fauxToolCall("e2e_footer_segment", { text: FOOTER_ICON_TEXT, icon: FOOTER_ICON_KEY })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxText(FOOTER_ICON_TAIL)]),
    ],
    expect: { toolName: "e2e_footer_segment" },
  },
};

export type ScenarioId = keyof typeof SCENARIOS;
