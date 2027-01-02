import { type ComposerKeyDispatch, ComposerPanelSlot, ComposerToolbarActionSlot } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { LayerPortal } from "@blackbelt-technology/pi-dashboard-client-utils/LayerPortal";
import { useMediaQuery } from "@blackbelt-technology/pi-dashboard-client-utils/useMediaQuery";
import { parseBtwCommand } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import type { ProviderRefreshError } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import type { CommandInfo, FileEntry, ImageContent, ModelInfo, ViewTarget } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiAlertOctagon, mdiClipboardText, mdiConsole, mdiEyeOutline, mdiFile, mdiFileDocumentOutline, mdiFlash, mdiFolder, mdiImageOutline, mdiLoading, mdiPlus, mdiSendVariant, mdiStop, mdiStopCircleOutline, mdiWeb, mdiWrench } from "@mdi/js";
import { Icon } from "@mdi/react";
import React, { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useImagePaste } from "../../hooks/useImagePaste.js";
import { LIST_POPOVER_MIN_HEIGHT, usePopoverFlip } from "../../hooks/usePopoverFlip.js";
import { isComposerWorking } from "../../lib/chat/composer-liveness.js";
import { resolveReturn } from "../../lib/chat/enter-key.js";
import type { ChatMessage, PendingPrompt } from "../../lib/chat/event-reducer.js";
import { useLineBreakInput } from "../../lib/chat/use-line-break-input.js";
import { workingStatusLabel } from "../../lib/chat/working-status.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import {
  CHAT_COMPOSER_BOUND,
} from "../../lib/layout/chat-pane-row-class.js";
import { extractRecentUrls } from "../../lib/preview/extract-urls.js";
import { useRolePick } from "../../lib/roles/useRolePick.js";
import { usePopoverBoundary } from "../../lib/state/PopoverBoundaryContext.js";
import { ImagePreviewStrip } from "../preview/ImagePreviewStrip.js";
import { ModelSelector } from "../settings/ModelSelector.js";
import { RolePickNoticeCallout } from "../settings/RolePickNotice.js";
import { DELIVERY_ITEM_CLASS, DeliveryChip, type DeliveryMode, DeliveryRadioItems, useMenuKeys } from "./ComposerDeliveryMenu.js";
import type { BtwComposerProps } from "./useBtwSurface.js";
import { toComposerKeyEvent, useComposerHost } from "./useComposerHost.js";

/** Built-in pi commands available from the dashboard */
const BUILTIN_COMMANDS: CommandInfo[] = [
  { name: "compact", description: "Compact session context", source: "builtin" },
  { name: "reload", description: "Reload extensions, skills, prompts, and themes", source: "builtin" },
  { name: "new", description: "Start a new session", source: "builtin" },
];

/**
 * Dashboard-local slash commands. Intercepted by the composer before the
 * send pipeline — NEVER round-trip through the bridge or reach pi. Merged
 * into the `/`-autocomplete dropdown alongside `BUILTIN_COMMANDS`.
 * See change: render-file-previews.
 */
export const DASHBOARD_LOCAL_COMMANDS: CommandInfo[] = [
  { name: "view", description: "Preview a file or URL inline", source: "builtin" },
];

/**
 * Parse `/view <arg>` text into a `ViewTarget`. Returns null if the text
 * is not a well-formed view command (no arg, multi-token arg, or bare
 * non-URL/non-@ token). Pure for testing.
 * See change: render-file-previews.
 */
export function parseViewCommand(
  text: string,
  currentCwd: string | undefined,
): ViewTarget | null {
  const trimmed = text.trim();
  if (trimmed !== "/view" && !trimmed.startsWith("/view ")) return null;
  const rest = trimmed === "/view" ? "" : trimmed.slice("/view ".length).trim();
  if (rest === "") return null;
  // Reject multi-token args.
  if (/\s/.test(rest)) return null;
  if (rest.startsWith("@")) {
    if (!currentCwd) return null;
    const p = rest.slice(1);
    if (!p) return null;
    return { kind: "file", cwd: currentCwd, path: p };
  }
  if (/^https?:\/\//.test(rest)) {
    return { kind: "url", url: rest };
  }
  return null;
}

/**
 * Side-thread slash commands (`/btw`). Intercepted by the composer (typed `btw_command`, never
 * `send_prompt`); offered only when the session reports the `btw` capability.
 * See change: add-btw-side-thread.
 */
const BTW_COMMANDS: CommandInfo[] = [
  { name: "btw", description: "Ask the side thread a question", source: "builtin" },
  { name: "btw:new", description: "Start a new side thread", source: "builtin" },
  { name: "btw:clear", description: "Clear the side thread", source: "builtin" },
  { name: "btw:inject", description: "Send the side thread's exchanges to the main agent", source: "builtin" },
  { name: "btw:summarize", description: "Send a summary of the side thread to the main agent", source: "builtin" },
];

/** Route a parsed `/btw…` command to the side thread (typed `btw_command`, never `send_prompt`). */
function runBtwCommand(btw: BtwComposerProps, cmd: Exclude<NonNullable<ReturnType<typeof parseBtwCommand>>, { kind: "unknown" }>): void {
  switch (cmd.kind) {
    case "ask":
      btw.onCommand({ op: "ask", text: cmd.question });
      btw.onOpen();
      break;
    case "open":
      btw.onOpen({ focusSide: true });
      break;
    case "new":
      btw.onCommand(cmd.question ? { op: "new", text: cmd.question } : { op: "new" });
      btw.onOpen();
      break;
    case "clear":
      btw.onRelease();
      btw.onCommand({ op: "clear" });
      break;
    case "handoff":
      btw.onCommand({
        op: "handoff_prepare",
        mode: cmd.mode,
        ...(cmd.instructions ? { instructions: cmd.instructions } : {}),
      });
      btw.onOpen();
      break;
  }
}

/** How long the composer's side-thread confirmation / refusal line stays. */
const BTW_NOTICE_MS = 4000;

interface Props {
  commands: CommandInfo[];
  /**
   * Allow sending with pasted images and no text (default true). The
   * directory-home composer passes false: spawning a session takes text only.
   * See change: fix-input-state-consistency.
   */
  allowImageOnlySend?: boolean;
  onSend: (text: string, images?: ImageContent[], delivery?: "steer" | "followUp") => void;
  onListFiles?: (query: string) => void;
  fileResults?: { query: string; files: FileEntry[] } | null;
  disabled?: boolean;
  /**
   * RECONCILED composer liveness (not the raw reducer status): the server
   * `DashboardSession.status` is authoritative when known, the event-derived chat
   * status is the fallback (`composerLiveness`). `"ended"` is terminal and suppresses
   * the `retrying` Stop leg via `isComposerWorking`; the pending-prompt cancel stays.
   * See change: fix-composer-liveness-on-reload.
   */
  sessionStatus?: "idle" | "streaming" | "ended";
  /**
   * True iff an LLM-provider auto-retry is in flight (pi-coding-agent
   * sleeping between attempts). Treated as "still working" for Stop/
   * Force-Stop visibility, since `sessionStatus` may briefly read `idle`
   * between retries.
   * See change: fix-provider-retry-infinite-loop.
   */
  retrying?: boolean;
  onAbort?: () => void;
  onForceKill?: () => void;
  /** Graceful stop: finish the current turn, then end the session cleanly. */
  onStopAfterTurn?: () => void;
  /**
   * Status of the optimistic pending prompt, or undefined when none.
   * Only `"sending"` gates the composer — `"sent"`/`"failed"` are settled and
   * must re-enable it. See change: fix-optimistic-prompt-stuck-sending.
   */
  pendingPrompt?: PendingPrompt["status"];
  onCancelPending?: () => void;
  /** Current session id — used to reset history-navigation state on switch. */
  sessionId?: string;
  /** Controlled draft text. When provided, the textarea is controlled by the parent. */
  draft?: string;
  /** Parent callback for every text change (controlled mode). */
  onDraftChange?: (text: string) => void;
  /**
   * Marks the field invalid (aria-invalid + error border) — e.g. a team-app
   * composer pre-check refusing an unavailable `/skill:`. See change: add-team-skill-access.
   */
  invalid?: boolean;
  /** Previously sent user prompts for this session, newest-first, pre-deduped. */
  history?: string[];
  /**
   * Controlled pending pasted images. When provided, the parent owns the
   * array (typically lifted to App keyed by sessionId so it survives route
   * changes and doesn't leak across sessions). When omitted, the hook falls
   * back to local state — used by tests and any caller that doesn't need
   * cross-route persistence.
   */
  images?: ImageContent[];
  /** Parent callback for every images-array change (controlled mode). */
  onImagesChange?: (next: ImageContent[]) => void;
  /**
   * Current session's cwd. Used to construct `{ kind: "file", cwd, path }`
   * ViewTargets when the user submits `/view @<path>`. When undefined the
   * `/view @<path>` form is a no-op (URL form still works).
   * See change: render-file-previews.
   */
  currentCwd?: string;
  /**
   * Dashboard-local `/view` handler. When the user submits `/view <arg>`,
   * the composer parses the arg and calls `onViewLocal(target)` instead of
   * `onSend`. Never reaches the bridge.
   * See change: render-file-previews.
   */
  onViewLocal?: (target: ViewTarget) => void;
  /**
   * Open an inline interactive terminal card in the chat stream (same path as
   * bare `!!`). When omitted, the terminal button is not rendered.
   * See change: add-inline-terminal-card.
   */
  onOpenInlineTerminal?: () => void;
  /**
   * Current session's messages — source for the `@`-autocomplete URL pool
   * (via `extractRecentUrls`). Omit to disable URL surfacing.
   * See change: render-file-previews.
   */
  sessionMessages?: ChatMessage[];

  // --- Toolbar model/thinking chips (relocated from StatusBar) ---
  // See change: redesign-prompt-input.
  /** Selected model label (`"provider/id"`). */
  model?: string;
  /** Available models for the selected session. */
  models?: ModelInfo[];
  /** Favorite model labels, forwarded to ModelSelector. */
  favorites?: string[];
  /** Toggle a model favorite; forwarded to ModelSelector. */
  onToggleFavorite?: (label: string, makeFavorite: boolean) => void;
  /** Current thinking level. */
  thinkingLevel?: string;
  /** Select a model (`"provider/id"`). When omitted the merged model chip is hidden. */
  onSelectModel?: (model: string) => void;
  /** Select a thinking level (from the merged model chip's popover). */
  onSelectThinkingLevel?: (level: string) => void;
  /** Re-request the model list; fired on the model dropdown's open transition. */
  onRefreshModels?: () => void;
  /** Navigate to Settings → Providers; forwarded to ModelSelector's empty-state link. */
  onOpenProviderSettings?: () => void;
  /**
   * Provider refresh failures for the selected session, rendered in the model
   * dropdown footer. See change: upgrade-model-selector-primitives.
   */
  modelRefreshErrors?: ProviderRefreshError[];
  /**
   * Working-status word inputs (moved from the deleted `StatusBar`): the running
   * tool name and whether assistant text is streaming. Shown in the toolbar
   * while `sessionStatus === "streaming"`. See change: add-composer-dock (D7).
   */
  currentTool?: string;
  streamingText?: string;
  /**
   * Context-window usage for the focus-revealed footer indicator. Rendered
   * only when `contextWindow > 0` and `tokens` is available client-side.
   * See change: redesign-prompt-input.
   */
  contextUsage?: { tokens: number | null; contextWindow?: number };

  // --- Sessionless / spawn-mode extras (folder home, ended sessions) ---
  // See change: redesign-directory-home-split.
  /** Where `commands` came from; `scan` shows a "from disk" hint in the `/` popover. */
  commandsOrigin?: "live" | "scan" | "none";
  /** Replaces the send control's label/title (e.g. "Start session"). */
  sendLabel?: string;
  /** Badge on the model chip (e.g. `default`). */
  modelTag?: string;
  /** Badge beside the level on the merged model chip (e.g. `default`). */
  thinkingTag?: string;
  /** Chip text when the model / thinking level is unset (e.g. `pi default`). */
  unsetLabel?: string;
  /** Extra chips rendered in the toolbar after the delivery chip (e.g. run location). */
  toolbarExtra?: ReactNode;
  /**
   * Stable identity of this composer (session id, or `folder:<cwd>`). When set, the
   * `composer-toolbar-action` slot renders; embedders with their own draft for the same
   * session omit it. See change: add-dictation-plugin (D3a).
   */
  composerKey?: string;
  /** In-flow region on top of the composer stack, handed to `composer-toolbar-action` claims. */
  aboveComposer?: HTMLElement | null;
  /**
   * Side thread (`/btw`) wiring (`useBtwSurface().composer`). When absent (folder home), `/btw…`
   * is refused locally. See change: add-btw-side-thread.
   */
  btw?: BtwComposerProps;
}

const sourceIcons: Record<string, ReactNode> = {
  extension: <Icon path={mdiFlash} size={0.6} />,
  prompt: <Icon path={mdiClipboardText} size={0.6} />,
  skill: <Icon path={mdiWrench} size={0.6} />,
  builtin: <Icon path={mdiConsole} size={0.6} />,
};

/** Human-readable group headers for the grouped `/` menu (by command source). */
const SOURCE_GROUP_LABEL: Record<string, string> = {
  builtin: "Built-in",
  extension: "Extensions",
  skill: "Skills",
  prompt: "Prompts",
};

/** Argument hints for commands the dashboard controls; shown in the `/` menu. */
const COMMAND_ARG_HINT: Record<string, string> = {
  view: "<@file | url>",
  btw: "<question>",
  "btw:new": "[question]",
  "btw:inject": "[instructions]",
  "btw:summarize": "[instructions]",
};

type DropdownMode = "command" | "file" | null;

/** Characters that end an `@` token. */
const AT_TOKEN_DELIMITERS = new Set([" ", "\t", '"', "'"]);

/**
 * The query of the `@` token at the end of `text` (the text before the cursor), null when that token
 * does not start with `@`. Judged from the token's START, so a folder name that itself holds an `@`
 * (`@@types/glo`) stays one query. See change: update-pi-core-1-11-adopt-apis (D9).
 */
function extractAtQuery(text: string): string | null {
  let start = text.length;
  while (start > 0 && !AT_TOKEN_DELIMITERS.has(text[start - 1]!)) start--;
  return text[start] === "@" ? text.slice(start + 1) : null;
}

/**
 * What replaces the `@query` token when `file` is chosen. pi 1.11.0 reads a leading `@` as part of a
 * file name, so a file is inserted as its plain path; `./` keeps a leading `!` from reading as a shell
 * command and a leading `@` from being stripped by an older pi. A directory keeps its `@`, so completion
 * continues inside it, and `/view` requires the `@`.
 * See change: update-pi-core-1-11-adopt-apis (D9).
 */
function fileInsertion(file: FileEntry, isViewCommand: boolean): string {
  if (file.isDirectory) return `@${file.path}`;
  if (isViewCommand) return `@${file.path} `;
  return `${/^[!@]/.test(file.path) ? "./" : ""}${file.path} `;
}

/** Minimum bare-leaf length before a walk-backed `list_files` request fires. */
const MIN_FILE_QUERY_LEN = 3;

// Gap between a portaled popover and its trigger, replacing the mt-1/mb-1 a
// flow sibling would get (a portaled panel has none). Matches ModelSelector.
// See change: portal-composer-action-popovers.
const POPOVER_GAP = 4;

/**
 * Whether an `@`-mention query should issue a walk-backed `list_files` request.
 * A bare `@` (empty query) lists top-level entries; a slashed query is scoped
 * cheaply by its prefix; a bare leaf must reach the minimum length before the
 * walk fires (short 1–2 char leaves flood the walk for little signal).
 * See change: split-editor-workspace (spec: file-autocomplete).
 */
export function shouldWalkFileQuery(query: string): boolean {
  if (query.length === 0) return true; // bare @ → top-level listing
  if (query.includes("/")) return true; // scoped by prefix → cheap walk
  return query.length >= MIN_FILE_QUERY_LEN;
}

type StopState = "idle" | "aborting" | "killing";

/** Delivery states move from the toolbar chip into `＋` below this composer width (26.25rem = 420 px at the default root). */
const DELIVERY_FOLD_REM = 26.25;

/**
 * Whether the composer card's content box is narrower than the delivery fold
 * threshold. The `＋` menu is portaled out of the card's `@container`, so it
 * cannot use a container query; this reads the same rem-based width once, at
 * open time. An unmeasured card (0 wide) is treated as wide, like the dock.
 */
function isBelowDeliveryFold(card: HTMLElement | null): boolean {
  if (!card) return false;
  const style = getComputedStyle(card);
  const padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
  const width = card.clientWidth - padding;
  const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return width > 0 && width < DELIVERY_FOLD_REM * (Number.isFinite(root) && root > 0 ? root : 16);
}

export function CommandInput({ commands: externalCommands, allowImageOnlySend = true, onSend, onListFiles, fileResults, disabled, sessionStatus, retrying, onAbort, onForceKill, onStopAfterTurn, pendingPrompt, onCancelPending, sessionId, draft, onDraftChange, invalid, history, images, onImagesChange, currentCwd, onViewLocal, onOpenInlineTerminal, sessionMessages, model, models, favorites, onToggleFavorite, thinkingLevel, onSelectModel, onSelectThinkingLevel, onRefreshModels, onOpenProviderSettings, modelRefreshErrors, currentTool, streamingText, contextUsage, commandsOrigin, sendLabel, modelTag, thinkingTag, unsetLabel, toolbarExtra, composerKey, aboveComposer, btw }: Props) {
  const { t } = useI18n();
  // One-shot `@role` pick for the model chip (resolves once; never follows later
  // role changes). See change: add-role-aware-model-refs.
  const rolePick = useRolePick({
    currentModel: model,
    models,
    selectModel: onSelectModel ?? (() => {}),
    selectLevel: onSelectThinkingLevel,
  });
  // Treat retry-sleep as "still working" for Stop/Force-Stop visibility — unless the
  // reconciled status is terminal ("ended"): a force-killed session keeps `retryState`.
  // See change: fix-composer-liveness-on-reload (D6/D7).
  const isWorking = isComposerWorking(sessionStatus ?? "idle", retrying === true);
  const pendingIdle = pendingPrompt === "sending" && !isWorking;
  // Merge server commands with built-in + dashboard-local commands, avoiding duplicates.
  const commands = useMemo(() => {
    const names = new Set(externalCommands.map((c) => c.name));
    const builtins = BUILTIN_COMMANDS.filter((c) => !names.has(c.name));
    const dashLocal = DASHBOARD_LOCAL_COMMANDS.filter((c) => !names.has(c.name) && !builtins.some((b) => b.name === c.name));
    const btwCommands = btw?.available ? BTW_COMMANDS.filter((c) => !names.has(c.name)) : [];
    return [...builtins, ...dashLocal, ...btwCommands, ...externalCommands];
  }, [externalCommands, btw?.available]);
  // Controlled when `draft` prop is provided, otherwise fall back to local state
  // (preserves backward-compat for callers/tests that don't pass `draft`).
  const isControlled = draft !== undefined;
  const [localText, setLocalText] = useState("");
  const text = isControlled ? (draft as string) : localText;
  const setText = useCallback((v: string) => {
    if (!isControlled) setLocalText(v);
    onDraftChange?.(v);
  }, [isControlled, onDraftChange]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [stopState, setStopState] = useState<StopState>("idle");

  // --- v2 composer state (see change: redesign-prompt-input) ---
  // Delivery mode surfaces the hidden Enter(steer)/Alt+Enter(followUp)
  // contract as a visible Steer|Queue control. Default "steer".
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("steer");
  // One-line status for `/btw…` sends: confirmation ("→ sent to side thread") or a refusal.
  const [btwNotice, setBtwNotice] = useState<{ kind: "sent" | "refused"; text: string } | null>(null);
  useEffect(() => {
    if (!btwNotice) return;
    const id = setTimeout(() => setBtwNotice(null), BTW_NOTICE_MS);
    return () => clearTimeout(id);
  }, [btwNotice]);
  // Footer hint line is revealed on focus / first keystroke so the resting
  // footprint stays lean (design D4).
  const [focused, setFocused] = useState(false);
  // ＋ menu: the toolbar's only fold host (no ⋯). `attachNarrow` records, at open
  // time, whether the composer is below the delivery fold so the portaled menu
  // can offer Steer/Queue.
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachNarrow, setAttachNarrow] = useState(false);
  const attachRef = useRef<HTMLDivElement>(null);
  const attachBtnRef = useRef<HTMLButtonElement>(null);
  const attachPanelRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- History recall (bash-style) ---
  const historyList = history ?? [];
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const savedDraftRef = useRef<string>("");
  // Ref to the *current* historyIndex for use inside handlers that shouldn't
  // trigger the state-reset effect when they themselves clear it.
  const historyIndexRef = useRef<number | null>(null);
  historyIndexRef.current = historyIndex;

  // Reset stop state when session stops streaming
  useEffect(() => {
    if (!isWorking) setStopState("idle");
  }, [isWorking]);

  // Return rule by primary pointer: desktop Return sends, touch Return inserts a newline.
  // `abortRequested` hides the mid-turn Send once Stop was clicked, also when no
  // `onForceKill` moves `stopState` to `aborting`. See change: mobile-enter-newline (D2, D4).
  const touch = useMediaQuery("(pointer: coarse)");
  const [abortRequested, setAbortRequested] = useState(false);
  useEffect(() => {
    if (!isWorking) setAbortRequested(false);
  }, [isWorking]);

  // Graceful stop-after-turn optimistic pill. Cleared once the session is no
  // longer streaming (next agent_end / session_removed flips status).
  // See change: adopt-pi-071-072-073-features.
  const [stopAfterTurnRequested, setStopAfterTurnRequested] = useState(false);
  useEffect(() => {
    if (sessionStatus !== "streaming") setStopAfterTurnRequested(false);
  }, [sessionStatus]);
  // Reset across session switches — CommandInput is reused, so a new session
  // must not inherit the previous session's optimistic pill state.
  useEffect(() => {
    setStopAfterTurnRequested(false);
    setAbortRequested(false);
    setStopState("idle");
  }, [sessionId]);

  // Reset history-navigation state whenever the session changes.
  useEffect(() => {
    setHistoryIndex(null);
    savedDraftRef.current = "";
  }, [sessionId]);
  // Controlled when caller passes `images` (App lifts state per-session);
  // uncontrolled otherwise (legacy / tests).
  const { pendingImages, imageError, handlePaste, removeImage, clearImages, addFiles } = useImagePaste(
    images !== undefined ? { images, onImagesChange } : undefined,
  );
  const [dismissed, setDismissed] = useState<string | null>(null); // text value when Escape was pressed
  const prevDropdownKeyRef = useRef<string>(""); // tracks mode+filter to reset selectedIndex
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // The side-thread lane hands focus back here (`Alt+/`).
  const btwMainInputRef = btw?.mainInputRef;
  useEffect(() => {
    if (!btwMainInputRef) return;
    btwMainInputRef.current = inputRef.current;
    return () => {
      btwMainInputRef.current = null;
    };
  }, [btwMainInputRef]);
  const composerRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFileQueryRef = useRef<string | null>(null);

  // --- Command autocomplete ---
  const isCommand = text.startsWith("/") && !text.includes("\n");
  const commandFilter = isCommand ? text.slice(1).toLowerCase() : "";

  const filteredCommands = isCommand
    ? commands.filter(
        (cmd) =>
          cmd.name.toLowerCase().includes(commandFilter) ||
          (cmd.description?.toLowerCase().includes(commandFilter) ?? false)
      )
    : [];

  // --- @ file autocomplete ---
  const cursorPos = inputRef.current?.selectionStart ?? text.length;
  const textBeforeCursor = text.slice(0, cursorPos);
  const atQuery = extractAtQuery(textBeforeCursor);
  const isAtMode = atQuery !== null;

  // Debounced file search
  useEffect(() => {
    if (!isAtMode || !onListFiles) {
      lastFileQueryRef.current = null;
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    // Min-length guard: a 1–2 char bare leaf issues no walk; the dropdown keeps
    // the last valid result or nothing. See change: split-editor-workspace.
    if (!shouldWalkFileQuery(atQuery)) return;
    debounceRef.current = setTimeout(() => {
      lastFileQueryRef.current = atQuery;
      onListFiles(atQuery);
    }, 150);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [atQuery, isAtMode, onListFiles]);

  // Determine dropdown items
  const fileItems = (isAtMode && fileResults && fileResults.query === lastFileQueryRef.current)
    ? fileResults.files
    : [];

  // URL pool from the current session's chat history (memoized over message
  // list reference). Filtered by `atQuery` substring (URL or host).
  // See change: render-file-previews.
  const allUrls = useMemo(
    () => (sessionMessages ? extractRecentUrls(sessionMessages) : []),
    [sessionMessages],
  );
  const urlItems = useMemo(() => {
    if (!isAtMode) return [];
    const q = (atQuery ?? "").toLowerCase();
    if (allUrls.length === 0) return [];
    if (q === "") return allUrls;
    return allUrls.filter((u) => {
      if (u.toLowerCase().includes(q)) return true;
      try {
        return new URL(u).hostname.toLowerCase().includes(q);
      } catch {
        return false;
      }
    });
  }, [isAtMode, atQuery, allUrls]);

  // Derive dropdown mode directly (no useEffect needed)
  // If user pressed Escape at the current text value, stay dismissed
  const isDismissed = dismissed === text;
  const dropdownMode: DropdownMode =
    isDismissed ? null
    : isCommand && filteredCommands.length > 0 ? "command"
    : isAtMode && (fileItems.length > 0 || urlItems.length > 0) ? "file"
    : null;

  const dropdownLength = dropdownMode === "command" ? filteredCommands.length
    : dropdownMode === "file" ? (fileItems.length + urlItems.length)
    : 0;

  // Chat/composer/directory-home pane when a provider supplies it (else
  // viewport). See change: fix-popover-container-clip.
  const boundaryRef = usePopoverBoundary();

  // Flip the autocomplete dropdown above/below the composer based on available
  // space; clamp height so it never runs off-screen. See change:
  // fix-popover-viewport-flip.
  //
  // `left-3 right-3` pins both composer edges, so this dropdown stays immune on
  // the HORIZONTAL axis — but it applies a height bound, and an offset pane's
  // bottom edge sits above the viewport's, so the vertical axis must measure
  // against the pane or the dropdown overruns it. See change:
  // fix-popover-pane-bounded-height (task 5.6).
  const {
    flipUp: ddFlipUp,
    maxHeight: ddMaxHeight,
    minHeight: ddMinHeight,
    triggerRect: ddRect,
  } = usePopoverFlip(composerRef, {
    open: dropdownMode !== null,
    boundaryRef,
    // Filterable list (commands / files narrow as you type) — generous floor.
    minPopoverHeight: LIST_POPOVER_MIN_HEIGHT,
  });

  // Attach (＋) menu boundary-awareness (fix-popover-container-clip): the
  // `left-0 w-56` menu overflows the composer pane's right edge once the split
  // pane narrows to its 25% floor (~222px < 224px menu). Measure both axes
  // against the chat pane. The menu now hosts the terminal item and (below
  // 26.25rem) the delivery states, so it can outgrow a short pane: it applies
  // BOTH height bounds and scrolls its own list. Floor = the 120px default.
  // See change: add-composer-dock (popover-viewport-positioning, surface 6).
  const {
    flipUp: attachFlipUp,
    maxHeight: attachMaxHeight,
    minHeight: attachMinHeight,
    anchorRight: attachAnchorRight,
    maxWidth: attachMaxWidth,
    triggerRect: attachRect,
  } = usePopoverFlip(attachBtnRef, {
    open: attachOpen,
    estimatedWidth: 224, // w-56
    preferredAnchor: "left",
    boundaryRef,
  });

  // Fixed placement for the portaled autocomplete list: it spanned the composer
  // edges (`left-3 right-3`) and flipped above/below the composer root; reproduce
  // that from the composer rect now that it lives in a portal. 12px == `-3`.
  const ddPanelStyle: React.CSSProperties = ddRect
    ? {
        position: "fixed",
        left: Math.round(ddRect.left + 12),
        width: Math.max(0, Math.round(ddRect.width - 24)),
        maxHeight: ddMaxHeight,
        minHeight: ddMinHeight,
        ...(ddFlipUp
          ? { bottom: Math.round(window.innerHeight - ddRect.top + POPOVER_GAP) }
          : { top: Math.round(ddRect.bottom + POPOVER_GAP) }),
      }
    : { position: "fixed", visibility: "hidden" };

  // Reset selectedIndex when dropdown mode or filter changes
  const dropdownKey = dropdownMode ? `${dropdownMode}:${commandFilter}` : "";
  if (dropdownKey !== prevDropdownKeyRef.current) {
    prevDropdownKeyRef.current = dropdownKey;
    if (selectedIndex !== 0) {
      setSelectedIndex(0);
    }
  }

  // --- Handlers ---

  // NOTE: `selectCommand` and `selectFile` are intentionally plain inner
  // functions (no `useCallback`). They call `setText`, which in controlled
  // mode wraps the parent's `onDraftChange` prop — a prop whose reference
  // changes on every session switch in App.tsx. A `useCallback` here would
  // freeze the first-render `setText` (and thus the first-render
  // `onDraftChange`), causing Tab/Enter/click selection to silently invoke
  // a stale handler after the user switches sessions. Keeping these as plain
  // closures reads the current render's `setText` every time, which is
  // correct and has no measurable render-perf cost (the dropdown items are
  // not memoized children). See change: fix-autocomplete-stale-closure.

  const selectCommand = (cmd: CommandInfo) => {
    const newText = `/${cmd.name} `;
    setText(newText);
    setDismissed(newText); // prevent dropdown from reopening for selected text
    inputRef.current?.focus();
  };

  const selectFile = (file: FileEntry) => {
    const query = atQuery ?? "";
    const beforeAt = textBeforeCursor.slice(0, textBeforeCursor.length - query.length - 1); // remove @query
    const afterCursor = text.slice(cursorPos);
    const inserted = fileInsertion(file, text.trimStart().startsWith("/view "));
    const newText = `${beforeAt}${inserted}${afterCursor}`;
    setText(newText);
    setDismissed(newText); // prevent dropdown from reopening for selected text
    // Set cursor after the inserted path
    const newCursorPos = beforeAt.length + inserted.length;
    requestAnimationFrame(() => {
      inputRef.current?.setSelectionRange(newCursorPos, newCursorPos);
      inputRef.current?.focus();
    });
  };

  // Insert a URL entry from the `@` dropdown. Replaces `@<query>` with the
  // URL verbatim — no leading `@`. See change: render-file-previews.
  const selectUrl = (url: string) => {
    const query = atQuery ?? "";
    const beforeAt = textBeforeCursor.slice(0, textBeforeCursor.length - query.length - 1); // remove `@<query>`
    const afterCursor = text.slice(cursorPos);
    const newText = `${beforeAt}${url} ${afterCursor}`;
    setText(newText);
    setDismissed(newText);
    const newCursorPos = beforeAt.length + url.length + 1;
    requestAnimationFrame(() => {
      inputRef.current?.setSelectionRange(newCursorPos, newCursorPos);
      inputRef.current?.focus();
    });
  };

  // A Return that arrives only as a line-break input (229 / dictation): picks with the list open;
  // sends on desktop only after an unidentified keydown, never for a keydown-less one (D3).
  const noteKey = useLineBreakInput(inputRef, (source, shift) => {
    const action = resolveReturn({ shift, alt: false, mod: false, composing: false, touch, listOpen: !!dropdownMode && !btwCommandComplete });
    if (action === "pick") pickSelected();
    else if (action === "send" && source === "unidentified") handleSend(deliveryMode === "queue" ? "followUp" : "steer");
    else return false;
    return true;
  });

  // Pick the highlighted dropdown item (Tab, Return, or a line-break input with the list open).
  const pickSelected = () => {
    if (dropdownMode === "command") {
      const cmd = filteredCommands[selectedIndex];
      if (cmd) selectCommand(cmd);
      return;
    }
    if (dropdownMode !== "file") return;
    // Combined index: files first, URLs after.
    const file = selectedIndex < fileItems.length ? fileItems[selectedIndex] : undefined;
    if (file) return selectFile(file);
    const url = urlItems[selectedIndex - fileItems.length];
    if (url) selectUrl(url);
  };

  // A complete side-thread command (`/btw`, `/btw:new`, …) takes no required argument: Return
  // sends it instead of completing it again. Tab still completes. See change: add-btw-side-thread.
  const btwCommandComplete =
    dropdownMode === "command" &&
    btw?.available === true &&
    parseBtwCommand(text.trim()) !== null &&
    filteredCommands.some((c) => text.trim() === `/${c.name}`);

  const localizedCommandDescription = (cmd: CommandInfo) => {
    if (cmd.source !== "builtin") return cmd.description;
    switch (cmd.name) {
      case "compact":
        return t("command.compactDescription", undefined, cmd.description);
      case "reload":
        return t("command.reloadDescription", undefined, cmd.description);
      case "new":
        return t("command.newDescription", undefined, cmd.description);
      case "view":
        return t("command.previewDescription", undefined, cmd.description);
      case "btw":
        return t("command.btwDescription", undefined, cmd.description);
      case "btw:new":
        return t("command.btwNewDescription", undefined, cmd.description);
      case "btw:clear":
        return t("command.btwClearDescription", undefined, cmd.description);
      case "btw:inject":
        return t("command.btwInjectDescription", undefined, cmd.description);
      case "btw:summarize":
        return t("command.btwSummarizeDescription", undefined, cmd.description);
      default:
        return cmd.description;
    }
  };

  const handleSend = useCallback((delivery?: "steer" | "followUp", source: string = text) => {
    const trimmed = source.trim();
    if (!trimmed && !(allowImageOnlySend && pendingImages.length > 0)) return;
    // Dashboard-local `/view` interception. Parse the arg and dispatch to
    // `onViewLocal`; NEVER call `onSend`. Empty/malformed `/view` is a no-op
    // (draft preserved). See change: render-file-previews.
    if (trimmed === "/view" || trimmed.startsWith("/view ")) {
      const target = parseViewCommand(trimmed, currentCwd);
      if (target && onViewLocal) {
        onViewLocal(target);
        clearImages();
        setText("");
        if (inputRef.current) inputRef.current.style.height = "38px";
      }
      // No target → silent no-op (preserve draft).
      return;
    }
    // Side thread: `/btw…` becomes a typed `btw_command`, NEVER `send_prompt`, and never touches the
    // main draft's delivery mode. Refusals keep the text and any attached image.
    // See change: add-btw-side-thread (design D2).
    const btwCommand = parseBtwCommand(trimmed);
    if (btwCommand) {
      const refuse = (text: string) => setBtwNotice({ kind: "refused", text });
      if (!btw?.available) {
        refuse(t("btw.unavailable", undefined, "Side thread unavailable for this session"));
        return;
      }
      if (pendingImages.length > 0) {
        refuse(t("btw.imageRefused", undefined, "The side thread is text-only: remove the image or send without /btw"));
        return;
      }
      if (btwCommand.kind === "unknown") {
        refuse(t("btw.unknownCommand", { sub: btwCommand.sub }, "Unknown side-thread command: /btw:{sub}"));
        return;
      }
      runBtwCommand(btw, btwCommand);
      if (btwCommand.kind !== "open") setBtwNotice({ kind: "sent", text: t("btw.sentToSideThread", undefined, "→ sent to side thread") });
      setText("");
      if (inputRef.current) inputRef.current.style.height = "38px";
      return;
    }
    onSend(trimmed, pendingImages.length > 0 ? pendingImages : undefined, delivery);
    clearImages();
    setText("");
    if (inputRef.current) {
      inputRef.current.style.height = "38px";
    }
  }, [text, pendingImages, allowImageOnlySend, onSend, clearImages, currentCwd, onViewLocal, setText, btw, t]);

  // Bounded draft handle for `composer-toolbar-action` claims, and their first look at each key.
  // See change: add-dictation-plugin.
  const keyDispatch = useRef<ComposerKeyDispatch | null>(null);
  const composerHost = useComposerHost({
    composerKey,
    text,
    inputRef,
    setText: (next) => {
      if (historyIndexRef.current !== null) setHistoryIndex(null);
      setText(next);
    },
    submit: (current) => {
      // Same gate as the send button: nothing goes out while an idle send is pending.
      if (!disabled && !pendingIdle) handleSend(deliveryMode === "queue" ? "followUp" : "steer", current);
    },
  });

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (keyDispatch.current?.(toComposerKeyEvent(e))) {
        // `stopPropagation`: a consumed Esc must not reach another Esc handler up the page.
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // Return during an IME composition (isComposing / key code 229) never sends or picks;
      // the resulting input decides (D3). See change: mobile-enter-newline.
      const imeKey = noteKey(e);
      if (e.key === "Enter" && (imeKey || e.nativeEvent.isComposing)) return;
      // `Alt+/`: toggle focus to the side-thread composer (opens the lane when needed).
      // `e.code` because Option+/ types "÷" on macOS. See change: add-btw-side-thread (D7).
      if (btw?.available && e.altKey && !e.ctrlKey && !e.metaKey && (e.code === "Slash" || e.key === "/")) {
        e.preventDefault();
        btw.onOpen({ focusSide: true });
        return;
      }
      if (dropdownMode) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setSelectedIndex((i) => {
            const next = Math.min(i + 1, dropdownLength - 1);
            requestAnimationFrame(() => {
              // scrollIntoView is not implemented in jsdom — optional-call.
              (document.querySelector(`[data-dropdown-index="${next}"]`) as HTMLElement | null)?.scrollIntoView?.({ block: "nearest" });
            });
            return next;
          });
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setSelectedIndex((i) => {
            const next = Math.max(i - 1, 0);
            requestAnimationFrame(() => {
              (document.querySelector(`[data-dropdown-index="${next}"]`) as HTMLElement | null)?.scrollIntoView?.({ block: "nearest" });
            });
            return next;
          });
          return;
        }
        const sendsBtwCommand = e.key === "Enter" && btwCommandComplete;
        if (!sendsBtwCommand && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
          e.preventDefault();
          pickSelected();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          setDismissed(text);
          return;
        }
      }

      // Cancel pending prompt on Escape
      if (e.key === "Escape" && pendingPrompt === "sending" && onCancelPending) {
        e.preventDefault();
        onCancelPending();
        return;
      }

      // --- History recall (ArrowUp / ArrowDown / Escape in history mode) ---
      // Only activates when no dropdown is open and no prompt is pending.
      if (pendingPrompt !== "sending" && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "Escape")) {
        const ta = inputRef.current;
        // Escape while in history mode: restore the in-progress draft and exit.
        if (e.key === "Escape" && historyIndex !== null) {
          e.preventDefault();
          const restored = savedDraftRef.current;
          setText(restored);
          setHistoryIndex(null);
          if (ta) {
            requestAnimationFrame(() => {
              ta.setSelectionRange(restored.length, restored.length);
              // Re-run the auto-resize logic to match restored content.
              ta.style.height = "38px";
              ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
            });
          }
          return;
        }
        if (ta && historyList.length > 0 && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          // Entry gate: bare arrows activate history only when the input is
          // completely empty (no text, no pending images). Ctrl/Meta force
          // activation regardless of content. Once in history mode
          // (`historyIndex !== null`), bare arrows continue walking.
          // See change: history-nav-only-when-empty.
          const isForceHistory = e.ctrlKey || e.metaKey;
          const inHistoryMode = historyIndex !== null;
          const isEmpty = text === "" && pendingImages.length === 0;
          const historyEnabled = isForceHistory || inHistoryMode || isEmpty;
          if (e.key === "ArrowUp" && historyEnabled) {
            e.preventDefault();
            const nextIdx = historyIndex === null ? 0 : Math.min(historyIndex + 1, historyList.length - 1);
            if (historyIndex === null) {
              savedDraftRef.current = text;
            }
            const nextText = historyList[nextIdx] ?? "";
            setHistoryIndex(nextIdx);
            setText(nextText);
            requestAnimationFrame(() => {
              ta.setSelectionRange(nextText.length, nextText.length);
              ta.style.height = "38px";
              ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
            });
            return;
          }
          if (e.key === "ArrowDown" && historyIndex !== null) {
            e.preventDefault();
            if (historyIndex === 0) {
              const restored = savedDraftRef.current;
              setHistoryIndex(null);
              setText(restored);
              requestAnimationFrame(() => {
                ta.setSelectionRange(restored.length, restored.length);
                ta.style.height = "38px";
                ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
              });
            } else {
              const nextIdx = historyIndex - 1;
              const nextText = historyList[nextIdx] ?? "";
              setHistoryIndex(nextIdx);
              setText(nextText);
              requestAnimationFrame(() => {
                ta.setSelectionRange(nextText.length, nextText.length);
                ta.style.height = "38px";
                ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
              });
            }
            return;
          }
        }
      }

      if (e.key === "Enter") {
        // Alt+Enter / Option+Enter = followUp always. The send gesture (plain Enter on
        // desktop, Cmd/Ctrl+Enter everywhere) follows the visible Steer|Queue control.
        // On touch a plain Enter inserts a newline. Mirrors pi's TUI keyboard contract.
        // See change: add-steering-message, redesign-prompt-input, mobile-enter-newline.
        const action = resolveReturn({ shift: e.shiftKey, alt: e.altKey, mod: e.ctrlKey || e.metaKey, composing: false, touch, listOpen: false });
        if (action === "send" || action === "followUp") {
          e.preventDefault();
          handleSend(action === "followUp" || deliveryMode === "queue" ? "followUp" : "steer");
        }
      }
    },
    // Note: `selectCommand` / `selectFile` are intentionally omitted — they
    // are plain closures (see comment at their definition) and recomputed
    // every render anyway, so listing them would only cause unnecessary
    // handler-identity churn without affecting correctness.
    [dropdownMode, dropdownLength, filteredCommands, fileItems, urlItems, selectedIndex, handleSend, setText, text, pendingPrompt, onCancelPending, historyIndex, historyList, pendingImages, deliveryMode, btw, touch, btwCommandComplete, noteKey]
  );

  // Close the ＋ popover on outside click.
  useEffect(() => {
    if (!attachOpen) return;
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
      // Panel FIRST: portaled panels are no longer DOM descendants of the
      // trigger container, so a click inside the menu would otherwise read as
      // "outside" and close it before the item's handler runs.
      if (!attachPanelRef.current?.contains(target) && !attachRef.current?.contains(target)) setAttachOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [attachOpen]);

  const closeAttach = useCallback(() => setAttachOpen(false), []);
  const onAttachKeyDown = useMenuKeys(attachOpen, attachPanelRef, attachBtnRef, closeAttach);
  const toggleAttach = () => {
    if (!attachOpen) setAttachNarrow(isBelowDeliveryFold(cardRef.current));
    setAttachOpen((v) => !v);
  };

  // ＋ menu actions, each wired to an EXISTING composer path.
  const handleAttachImage = useCallback(() => {
    setAttachOpen(false);
    fileInputRef.current?.click();
  }, []);
  const handleAttachFile = useCallback(() => {
    setAttachOpen(false);
    // Reuse the `@` file-mention flow: seed `@` at a token boundary so the
    // existing autocomplete (which only matches `@` after whitespace/start)
    // opens reliably even when the draft is non-empty.
    const needsSep = text.length > 0 && !/\s$/.test(text);
    setText(`${text}${needsSep ? " " : ""}@`);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [text, setText]);
  const handlePreviewInline = useCallback(() => {
    setAttachOpen(false);
    // Reuse the `/view` local-interception path. `/view` must be the whole
    // line, so only auto-seed when the draft is empty — never clobber an
    // in-progress draft (data-loss guard).
    if (text.trim().length === 0) setText("/view ");
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [text, setText]);

  const handleOpenTerminal = useCallback(() => {
    setAttachOpen(false);
    onOpenInlineTerminal?.();
  }, [onOpenInlineTerminal]);

  // Clipboard paste + preview-strip are delegated to the shared hook +
  // component (useImagePaste / ImagePreviewStrip) so the OpenSpec
  // Explore dialog can reuse the exact same behavior.

  // --- Morphing action button (send → stop → force-stop) ---
  // One button whose glyph/behaviour derive from state, replacing the old
  // four-button cluster. See change: redesign-prompt-input.
  const canStop = !!(onAbort || onCancelPending);
  let actionButton: ReactNode;
  if (isWorking && stopState === "aborting" && onForceKill) {
    actionButton = (
      <button
        onClick={() => { onForceKill(); setStopState("killing"); }}
        className="focus-ring flex-none flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg border bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)] border-[var(--severity-warning-border)] animate-pulse motion-reduce:animate-none"
        title={t("command.forceStop", undefined, "Force Stop - kill the process")}
        aria-label={t("command.forceStop", undefined, "Force Stop - kill the process")}
        data-testid="force-stop-button"
      >
        <Icon path={mdiAlertOctagon} size={0.8} />
      </button>
    );
  } else if (isWorking && stopState === "killing") {
    actionButton = (
      <button
        disabled
        className="flex-none flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg border bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)] border-[var(--severity-warning-border)] opacity-60 cursor-not-allowed"
        title={t("command.killing", undefined, "Killing process...")}
        aria-label={t("command.killing", undefined, "Killing process...")}
        data-testid="killing-button"
      >
        <Icon path={mdiStop} size={0.8} />
      </button>
    );
  } else if ((isWorking || pendingIdle) && canStop) {
    actionButton = (
      <button
        // Keep focus in the textarea on a pointer press: blurring it collapses the
        // focus-revealed footer, the card shifts down between mousedown and mouseup and
        // the click misses Stop (e.g. right after an Enter-submitted `/btw`).
        // See change: add-btw-side-thread.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (pendingPrompt === "sending") {
            onCancelPending?.();
          } else {
            onAbort?.();
            setAbortRequested(true);
            if (onForceKill) setStopState("aborting");
          }
        }}
        className="focus-ring flex-none flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg bg-[var(--text-primary)] text-[var(--bg-primary)] hover:opacity-90"
        title={pendingIdle ? t("command.cancelPending", undefined, "Cancel") : t("command.stop", undefined, "Stop")}
        aria-label={pendingIdle ? t("command.cancelPending", undefined, "Cancel") : t("command.stop", undefined, "Stop")}
        data-testid="stop-button"
      >
        <Icon path={mdiStop} size={0.8} />
      </button>
    );
  } else {
    actionButton = (
      <button
        onClick={() => handleSend(deliveryMode === "queue" ? "followUp" : "steer")}
        disabled={disabled || pendingIdle || (!text.trim() && !(allowImageOnlySend && pendingImages.length > 0))}
        className="focus-ring flex-none flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg bg-[var(--text-primary)] text-[var(--bg-primary)] hover:opacity-90 disabled:bg-[var(--bg-surface)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
        title={sendLabel ?? t("command.send", undefined, "Send")}
        aria-label={sendLabel ?? t("command.send", undefined, "Send")}
        data-testid="send-button"
      >
        <Icon path={mdiSendVariant} size={0.8} />
      </button>
    );
  }

  // Stop-after-turn + Stop form ONE split control `[◎ after turn | ■]` while
  // working; once requested, the pill replaces the left half. The label
  // collapses to `◎` below `@[55rem]` (aria-label kept). Action button stays
  // 44 px and renders at the toolbar row's trailing end. See changes:
  // adopt-pi-071-072-073-features, redesign-composer-session-strip (D7),
  // add-composer-dock (D7, D9).
  const showStopAfterTurn = isWorking && onStopAfterTurn && stopState === "idle" && pendingPrompt !== "sending";
  const actionCluster =
    showStopAfterTurn && !stopAfterTurnRequested ? (
      <div
        data-testid="stop-split"
        role="group"
        aria-label={t("command.stopOptions", undefined, "Stop options")}
        className="flex-none inline-flex items-stretch rounded-lg [&>button:last-child]:rounded-l-none"
      >
        <button
          type="button"
          onClick={() => { onStopAfterTurn?.(); setStopAfterTurnRequested(true); }}
          className="focus-ring flex items-center gap-1 px-2 min-h-[44px] rounded-l-lg text-xs text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border-r border-[var(--border-secondary)]"
          title={t("command.stopAfterTurn", undefined, "Stop after turn — finish this turn, then end cleanly")}
          aria-label={t("command.stopAfterTurn", undefined, "Stop after turn")}
          data-testid="stop-after-turn-button"
        >
          <Icon path={mdiStopCircleOutline} size={0.6} />
          <span className="hidden @[55rem]:inline">{t("command.afterTurn", undefined, "after turn")}</span>
        </button>
        {actionButton}
      </div>
    ) : (
      <>
        {showStopAfterTurn && stopAfterTurnRequested && (
          <span
            className="flex-none flex items-center gap-1 px-2 min-h-[44px] text-xs text-[var(--text-muted)]"
            data-testid="stop-after-turn-pill"
          >
            <Icon path={mdiStopCircleOutline} size={0.6} />
            {t("command.stoppingAfterTurn", undefined, "stopping after this turn…")}
          </span>
        )}
        {actionButton}
      </>
    );

  // Mid-turn Send: a visible, clickable backup to Return beside Stop, on every device, while
  // working with a sendable draft. Hidden once Stop escalates or was clicked. See change:
  // mobile-enter-newline (D4).
  const draftSendable = !!text.trim() || (allowImageOnlySend && pendingImages.length > 0);
  const showMidTurnSend = isWorking && canStop && !pendingIdle && stopState === "idle" && !abortRequested && draftSendable;
  const midTurnSendLabel = deliveryMode === "queue" ? t("command.sendQueue", undefined, "Send (queue)") : t("command.sendSteer", undefined, "Send (steer)");
  const midTurnSend = showMidTurnSend ? (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => handleSend(deliveryMode === "queue" ? "followUp" : "steer")}
      disabled={disabled}
      className="focus-ring flex-none ml-1.5 flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg bg-[var(--text-primary)] text-[var(--bg-primary)] hover:opacity-90"
      title={midTurnSendLabel}
      aria-label={midTurnSendLabel}
      data-testid="send-while-working"
    >
      <Icon path={mdiSendVariant} size={0.8} />
    </button>
  ) : null;

  // Working-status word (moved from StatusBar): visible from 40rem, visually
  // hidden (sr-only, still in the a11y tree) below; the shape stays visible.
  const workingStatus = workingStatusLabel(sessionStatus ?? "idle", currentTool, streamingText);

  const footerVisible = focused || text.trim().length > 0 || pendingImages.length > 0;
  const ctxWindow = contextUsage?.contextWindow ?? 0;
  const ctxTokens = contextUsage?.tokens ?? null;
  const ctxLeftPct = ctxWindow > 0 && ctxTokens != null
    ? Math.max(0, Math.min(100, Math.round(100 - (ctxTokens / ctxWindow) * 100)))
    : null;

  return (
    <div
      ref={composerRef}
      data-testid="composer-root"
      data-tour="L-composer"
      style={{ minHeight: `${CHAT_COMPOSER_BOUND}px` }}
      /* Height budget (fix-quota-widget-clipping, define-chat-pane-below-floor-allocation):
         the chat pane is `flex-col overflow-hidden`. Below the floor sum, height deficit is shared
         between ChatView and the composer. Because composer-root has overflow: visible (for autocomplete
         dropdowns), its min-height: auto would freeze it from shrinking in flexbox.
         An explicit min-height: 72px (CHAT_COMPOSER_BOUND) and shrink allow it to participate in
         below-floor allocation down to its bound.
         The scrolling is delegated to `composer-card` instead — flex-column + `min-h-0` there. */
      className="border-t border-[var(--border-primary)] p-3 relative flex flex-col shrink min-h-0 max-h-[40%]"
    >
      {/* Autocomplete dropdown — grouped by source with badges + arg hints.
          `left-3 right-3` pins BOTH composer edges, so it stays immune to the
          container-clip class HORIZONTALLY (fix-popover-container-clip). Its
          height bound is boundary-measured though — see the hook call above
          (fix-popover-pane-bounded-height). */}
      {dropdownMode === "command" && (
        <LayerPortal>
        <div
          style={ddPanelStyle}
          className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-xl overflow-y-auto shadow-lg z-popover"
          data-testid="command-dropdown"
        >
          {filteredCommands.map((cmd, i) => {
            const prevSource = i > 0 ? filteredCommands[i - 1]?.source : undefined;
            const showHeader = cmd.source !== prevSource;
            return (
              <React.Fragment key={cmd.name}>
                {showHeader && (
                  <div className="px-3 pt-2 pb-1 text-[9px] uppercase tracking-wider text-[var(--text-muted)] bg-[var(--bg-code)]">
                    {SOURCE_GROUP_LABEL[cmd.source] ?? cmd.source}
                  </div>
                )}
                <button
                  data-dropdown-index={i}
                  onClick={() => selectCommand(cmd)}
                  className={`w-full px-3 py-2 min-h-[44px] md:min-h-0 text-left text-sm flex items-center gap-2 ${
                    i === selectedIndex ? "bg-[var(--bg-tertiary)]" : "hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <span className="inline-flex">{sourceIcons[cmd.source] ?? <Icon path={mdiFlash} size={0.6} />}</span>
                  <span className="font-mono text-blue-400">/{cmd.name}</span>
                  {COMMAND_ARG_HINT[cmd.name] && (
                    <span className="font-mono text-[var(--text-muted)] text-xs">{COMMAND_ARG_HINT[cmd.name]}</span>
                  )}
                  <span className="ml-auto flex items-center gap-2 min-w-0">
                    {cmd.description && (
                      <span className="text-[var(--text-tertiary)] truncate">{localizedCommandDescription(cmd)}</span>
                    )}
                    <span className="text-[9px] px-1.5 py-0.5 rounded border border-[var(--border-secondary)] text-[var(--text-tertiary)] uppercase flex-shrink-0">{cmd.source}</span>
                  </span>
                </button>
              </React.Fragment>
            );
          })}
          {commandsOrigin === "scan" && (
            <div
              data-testid="command-dropdown-origin"
              className="px-3 py-1.5 text-[10px] text-[var(--text-muted)] border-t border-[var(--border-subtle)] bg-[var(--bg-code)]"
            >
              {t("command.fromDisk", undefined, "from disk — extension commands appear once a session is running")}
            </div>
          )}
        </div>
        </LayerPortal>
      )}

      {/* File/mention dropdown — same composer-edge span + flip as the command
          dropdown, now portaled to escape the chat column's overflow clip. */}
      {dropdownMode === "file" && (
        <LayerPortal>
        <div
          style={ddPanelStyle}
          className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-xl overflow-y-auto shadow-lg z-popover"
        >
          {fileItems.map((file, i) => {
            const name = file.path.split("/").pop() ?? file.path;
            return (
              <button
                key={file.path}
                data-dropdown-index={i}
                onClick={() => selectFile(file)}
                className={`w-full px-3 py-2 min-h-[44px] md:min-h-0 text-left text-sm flex items-center gap-2 ${
                  i === selectedIndex ? "bg-[var(--bg-tertiary)]" : "hover:bg-[var(--bg-hover)]"
                }`}
              >
                <span className="inline-flex"><Icon path={file.isDirectory ? mdiFolder : mdiFile} size={0.6} /></span>
                <span className="font-mono text-green-400">
                  {name}{file.isDirectory ? "/" : ""}
                </span>
                <span className="text-[var(--text-tertiary)] truncate">{file.path}</span>
              </button>
            );
          })}
          {urlItems.map((url, i) => {
            const idx = fileItems.length + i;
            let host = url;
            try { host = new URL(url).hostname; } catch { /* keep raw */ }
            return (
              <button
                key={`url:${url}`}
                data-dropdown-index={idx}
                onClick={() => selectUrl(url)}
                className={`w-full px-3 py-2 min-h-[44px] md:min-h-0 text-left text-sm flex items-center gap-2 ${
                  idx === selectedIndex ? "bg-[var(--bg-tertiary)]" : "hover:bg-[var(--bg-hover)]"
                }`}
              >
                <span className="inline-flex"><Icon path={mdiWeb} size={0.6} /></span>
                <span className="font-mono text-cyan-400">{host}</span>
                <span className="text-[var(--text-tertiary)] truncate">{url}</span>
              </button>
            );
          })}
        </div>
        </LayerPortal>
      )}

      {/* Hidden file input for the ＋ attach-image entry (same path as paste). */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        data-testid="attach-file-input"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* One unified bordered card: attachments → textarea → inner toolbar. */}
      <div
        ref={cardRef}
        data-testid="composer-card"
        /* `min-h-0 overflow-y-auto`: absorbs the pane's height deficit by scrolling
           its own content, so the composer honours its `max-h-[40%]` bound without
           clipping the rows below it. See change: fix-quota-widget-clipping. */
        /* ONE focus indicator: the card border at full `--accent` (3:1 non-text
           contract); the textarea draws no ring of its own.
           See change: redesign-composer-session-strip (D7). */
        className={`@container min-h-0 overflow-y-auto bg-[var(--bg-tertiary)] border rounded-xl px-2.5 pt-2 pb-1.5 transition-colors ${
          invalid ? "border-[var(--severity-error-border)]" : focused ? "border-[var(--accent)]" : "border-[var(--border-secondary)]"
        }`}
      >
        {/* Pasted-image error banner + thumbnail strip (attachments row). */}
        <ImagePreviewStrip images={pendingImages} error={imageError} onRemove={removeImage} />

        {/* `/btw…` status: confirmation or refusal; the draft and any image stay on refusal. */}
        {btwNotice && (
          <div
            role="status"
            data-testid="btw-composer-notice"
            className={`px-1.5 pb-1 text-xs ${btwNotice.kind === "refused" ? "text-[var(--severity-error-fg)]" : "text-[var(--text-secondary)]"}`}
          >
            {btwNotice.text}
          </div>
        )}

        {/* Input row: the text field only. The action cluster lives at the end
            of the toolbar row below. See change: add-composer-dock (D7). */}
        <div data-testid="composer-input-row" className="flex items-end gap-1.5">
        <textarea
          ref={inputRef}
          value={text}
          aria-invalid={invalid || undefined}
          onChange={(e) => {
            if (historyIndexRef.current !== null) {
              setHistoryIndex(null);
            }
            setText(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          enterKeyHint={touch ? "enter" : "send"}
          onPaste={handlePaste}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={t("command.placeholder", undefined, "Message, /command, !shell, or @file...")}
          /* Bridge-owned mid-turn queue: keep input enabled while the agent
             is streaming so further sends queue. Disable only when a prompt
             is in flight AND the agent is NOT streaming (idle-send case). */
          disabled={disabled || pendingIdle}
          rows={1}
          className="block flex-1 min-w-0 bg-transparent px-1.5 py-1 text-sm text-[var(--text-primary)] placeholder-gray-500 resize-none outline-none"
          style={{ minHeight: "38px", maxHeight: "120px" }}
          onInput={(e) => {
            const target = e.target as HTMLTextAreaElement;
            target.style.height = "38px";
            target.style.height = Math.min(target.scrollHeight, 120) + "px";
          }}
        />
        </div>

        <div aria-hidden="true" className="h-px bg-[var(--border-subtle)] my-1" />

        {/* The single toolbar row: ＋ · Steer ▾ · [extras] ··· status · model·level · action.
            Folds by composer container width (rem): <55rem after-turn label →
            icon; <40rem status word sr-only + delivery label dropped; <26.25rem
            delivery → ＋ menu and the level leaves the chip face. `＋` is the only
            fold host (no ⋯). The model chip is the only shrinking item: its id
            truncates before anything else folds. See change: add-composer-dock. */}
        <div data-testid="composer-settings-row" className="flex items-center gap-1.5 min-w-0">
          {/* ＋ menu. */}
          <div className="relative flex-none" ref={attachRef}>
            <button
              type="button"
              onClick={toggleAttach}
              disabled={disabled}
              className="focus-ring inline-flex items-center justify-center w-[34px] h-[30px] rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
              title={t("command.attach", undefined, "Attach")}
              aria-label={t("command.attach", undefined, "Attach")}
              aria-haspopup="menu"
              aria-expanded={attachOpen}
              data-testid="attach-button"
              ref={attachBtnRef}
            >
              <Icon path={mdiPlus} size={0.85} />
            </button>
            {/* Attach menu: portaled to the layer root (escapes the composer's
                stacking context + the chat column's overflow clip) and placed
                `fixed` from the trigger rect — up from the button, anchored to
                the side `usePopoverFlip` chose, width capped by `maxWidth`.
                See change: portal-composer-action-popovers (was
                fix-popover-container-clip's inline hook consumer). */}
            {attachOpen && (
              <LayerPortal>
              <div
                ref={attachPanelRef}
                onKeyDown={onAttachKeyDown}
                style={{
                  position: "fixed",
                  width: Math.min(224, attachMaxWidth), // w-56, pane-capped
                  maxHeight: attachMaxHeight,
                  minHeight: attachMinHeight,
                  visibility: attachRect ? "visible" : "hidden",
                  ...(attachRect
                    ? attachFlipUp
                      ? { bottom: Math.round(window.innerHeight - attachRect.top + POPOVER_GAP) }
                      : { top: Math.round(attachRect.bottom + POPOVER_GAP) }
                    : {}),
                  ...(attachRect
                    ? attachAnchorRight
                      ? { right: Math.max(0, Math.round(window.innerWidth - attachRect.right)) }
                      : { left: Math.round(attachRect.left) }
                    : {}),
                }}
                className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-xl overflow-y-auto shadow-lg z-popover"
                role="menu"
                aria-label={t("command.attach", undefined, "Attach")}
                data-testid="attach-menu"
              >
                <button role="menuitem" onClick={handleAttachImage} data-testid="attach-image" className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] text-left">
                  <Icon path={mdiImageOutline} size={0.7} /><span>{t("command.attachImage", undefined, "Attach image")}</span>
                  <span className="ml-auto text-[10px] text-[var(--text-muted)]">⌘V</span>
                </button>
                <button role="menuitem" onClick={handleAttachFile} data-testid="attach-file" className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] text-left">
                  <Icon path={mdiFileDocumentOutline} size={0.7} /><span>{t("command.attachFile", undefined, "Attach file")}</span>
                  <span className="ml-auto text-[10px] text-[var(--text-muted)]">@ path</span>
                </button>
                <button role="menuitem" onClick={handlePreviewInline} data-testid="attach-preview" className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] text-left">
                  <Icon path={mdiEyeOutline} size={0.7} /><span>{t("command.previewInline", undefined, "Preview inline")}</span>
                  <span className="ml-auto text-[10px] text-[var(--text-muted)]">/view</span>
                </button>
                {onOpenInlineTerminal && (
                  <>
                    <div aria-hidden="true" className="h-px bg-[var(--border-subtle)] my-1" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleOpenTerminal}
                      disabled={disabled}
                      title={t("command.inlineTerminal", undefined, "Open inline terminal")}
                      aria-label={t("command.inlineTerminal", undefined, "Open inline terminal")}
                      data-testid="open-inline-terminal-button"
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] text-left disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Icon path={mdiConsole} size={0.7} /><span>{t("command.inlineTerminal", undefined, "Open inline terminal")}</span>
                    </button>
                  </>
                )}
                {attachNarrow && (
                  <>
                    <div aria-hidden="true" className="h-px bg-[var(--border-subtle)] my-1" />
                    <p className="m-0 px-3 pt-1 text-[11px] font-semibold text-[var(--text-secondary)]">{t("command.deliveryHeading", undefined, "Delivery")}</p>
                    <DeliveryRadioItems
                      mode={deliveryMode}
                      itemClassName={DELIVERY_ITEM_CLASS}
                      onSelect={(next) => {
                        setDeliveryMode(next);
                        setAttachOpen(false);
                        requestAnimationFrame(() => attachBtnRef.current?.focus());
                      }}
                    />
                  </>
                )}
              </div>
              </LayerPortal>
            )}
          </div>

          {/* Delivery dropdown chip; below 26.25rem it lives in ＋ instead. */}
          <span className="hidden @[26.25rem]:inline-flex flex-none">
            <DeliveryChip mode={deliveryMode} onSelect={setDeliveryMode} />
          </span>

          {toolbarExtra}

          <span className="flex-1" />

          {/* Working-status word: aria-hidden shape + text; the text is sr-only below 40rem. */}
          {workingStatus && (
            <span
              data-testid="working-status"
              className="flex-none inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
            >
              <span className="inline-flex flex-none">
                <Icon
                  path={workingStatus.kind === "tool" ? mdiFlash : mdiLoading}
                  size={0.5}
                  spin={workingStatus.kind !== "tool"}
                  className="fx-progress"
                  aria-hidden
                />
              </span>
              <span className="sr-only @[40rem]:not-sr-only max-w-[12rem] truncate" title={workingStatus.label}>
                {workingStatus.label}
              </span>
            </span>
          )}

          {/* Merged model · thinking chip: the existing ModelSelector trigger with
              `· level` appended; its popover adds the level radio group. */}
          {onSelectModel && (
            <div className="min-w-0 flex">
              <ModelSelector
                current={model}
                models={models}
                allowRoles
                placeholder={unsetLabel}
                tag={modelTag}
                viaRole={rolePick.viaRole}
                onSelect={rolePick.onSelect}
                onRefresh={onRefreshModels}
                onOpenProviderSettings={onOpenProviderSettings}
                refreshErrors={modelRefreshErrors}
                favorites={favorites}
                onToggleFavorite={onToggleFavorite}
                level={thinkingLevel}
                levelPlaceholder={unsetLabel}
                levelTag={thinkingTag}
                supportedLevels={models?.find((m) => `${m.provider}/${m.id}` === model)?.supportedThinkingLevels}
                onSelectLevel={onSelectThinkingLevel}
              />
            </div>
          )}

          {rolePick.notice && <RolePickNoticeCallout notice={rolePick.notice} testId="role-pick-notice" />}

          {/* Plugin controls (e.g. the dictation mic): never folded into ＋. */}
          {composerKey !== undefined && (
            <ComposerToolbarActionSlot
              composerKey={composerKey}
              sessionId={sessionId}
              sessionStatus={sessionStatus}
              draft={text}
              host={composerHost}
              aboveComposer={aboveComposer ?? null}
              keyDispatch={keyDispatch}
            />
          )}

          {/* Action cluster: the toolbar's trailing end; mid-turn Send after Stop. */}
          {actionCluster}
          {midTurnSend}
        </div>
      </div>

      {/* Plugin composer-panel slot (e.g. grammar). Inert until a plugin
          claims it; receives the live draft + bounded apply callback. */}
      <ComposerPanelSlot
        draft={text}
        sessionId={sessionId}
        sessionStatus={sessionStatus}
        onApplyText={setText}
      />

      {/* Focus-revealed footer hint line + context-left indicator. */}
      {footerVisible && (
        <div
          className="flex items-center flex-wrap gap-x-1 gap-y-0.5 px-1 pt-2 text-[11px] text-[var(--text-muted)]"
          data-testid="composer-footer"
        >
          {touch ? (
            <>
              <span><kbd className="font-mono text-[10px] text-[var(--text-secondary)]">⏎</kbd> {t("command.hintNewline", undefined, "newline")}</span>
              <span className="opacity-50 mx-1">·</span>
              <span className="inline-flex items-center gap-0.5"><span data-testid="composer-footer-send-glyph" className="inline-flex text-[var(--text-secondary)]"><Icon path={mdiSendVariant} size={0.45} /></span> {t("command.hintSend", undefined, "send")}</span>
            </>
          ) : (
            <>
              <span><kbd className="font-mono text-[10px] text-[var(--text-secondary)]">⏎</kbd> {t("command.hintSend", undefined, "send")}</span>
              <span className="opacity-50 mx-1">·</span>
              <span><kbd className="font-mono text-[10px] text-[var(--text-secondary)]">⇧⏎</kbd> {t("command.hintNewline", undefined, "newline")}</span>
            </>
          )}
          <span className="opacity-50 mx-1">·</span>
          <span><kbd className="font-mono text-[10px] text-[var(--text-secondary)]">/</kbd> {t("command.hintCommands", undefined, "commands")}</span>
          <span className="opacity-50 mx-1">·</span>
          <span><kbd className="font-mono text-[10px] text-[var(--text-secondary)]">@</kbd> {t("command.hintFiles", undefined, "files")}</span>
          <span className="opacity-50 mx-1">·</span>
          <span><kbd className="font-mono text-[10px] text-[var(--text-secondary)]">!</kbd> {t("command.hintShell", undefined, "shell")}</span>
          {ctxLeftPct != null && (
            <span className="ml-auto flex items-center gap-1.5" data-testid="composer-context-left" title={t("command.contextLeft", undefined, "Context window remaining")}>
              <span className="inline-block w-14 h-1 rounded bg-[var(--bg-surface)] overflow-hidden">
                <span className={`block h-full rounded ${ctxLeftPct < 20 ? "bg-orange-500" : "bg-green-500"}`} style={{ width: `${ctxLeftPct}%` }} />
              </span>
              {ctxLeftPct}% {t("command.context", undefined, "context")}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
