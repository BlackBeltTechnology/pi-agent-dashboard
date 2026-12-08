/**
 * UI primitive registry — public contract types.
 *
 * Defines the stable string keys plugins use to look up dashboard-provided
 * UI primitives (components + helpers) at runtime via `useUiPrimitive(key)`.
 * Each key has a typed contract in `UiPrimitiveMap`; the contract is the
 * primitive's public API — adding optional props is non-breaking, renaming
 * or removing required props is breaking.
 *
 * The dashboard's main.tsx is responsible for registering an implementation
 * for every key in `UI_PRIMITIVE_KEYS`. The registry runtime itself lives in
 * `@blackbelt-technology/dashboard-plugin-runtime`; this file is just types
 * and key constants so it can be imported safely from any layer (no React
 * runtime cost for non-renderer consumers).
 *
 * See change: add-plugin-ui-primitive-registry.
 */
import type { ComponentType, ReactNode } from "react";
import type { DashboardSession, DecoratorDescriptor, ModelInfo } from "../types.js";

/**
 * Frozen set of stable string keys identifying registered UI primitives.
 *
 * Keys are namespaced under `ui:` so they're easy to grep and so future
 * registries (e.g. server-side or extension-specific) won't collide.
 *
 * Adding a key is non-breaking. Renaming or removing a key requires a
 * deprecation cycle (register both keys for one minor release with a
 * warning, then remove).
 */
export const UI_PRIMITIVE_KEYS = {
  /** Reusable card container with status-colored border, header, optional stats line. */
  agentCard: "ui:agent-card",
  /** Markdown renderer with code highlighting, math, mermaid, tables, lightbox. */
  markdownContent: "ui:markdown-content",
  /** Modal yes/no confirmation dialog. */
  confirmDialog: "ui:confirm-dialog",
  /** Unified modal dialog shell: portal, overlay, Esc, click-outside, focus
   *  trap, ARIA, size variants, header/footer slots. See change: unify-dialog-system. */
  dialog: "ui:dialog",
  /** Base modal portal: renders children at `document.body` with body-scroll lock. */
  dialogPortal: "ui:dialog-portal",
  /** Typeahead-filtered selection dialog with keyboard navigation. */
  searchableSelectDialog: "ui:searchable-select-dialog",
  /** Zoom in/out/reset button group, paired with a zoom-pan controller. */
  zoomControls: "ui:zoom-controls",
  /** Format a token count as a human-readable string (e.g. 12000 → "12k"). */
  formatTokens: "ui:format-tokens",
  /** Format a duration in milliseconds as a human-readable string. */
  formatDuration: "ui:format-duration",
  /** Horizontal row of action buttons; used by intent-driven plugin contributions. */
  actionList: "ui:action-list",
  /** Status pill (badge) with state-tinted background + optional icon. */
  statusPill: "ui:status-pill",
  /** Model picker with provider filter, typeahead, keyboard navigation, pending-state. */
  modelSelector: "ui:model-selector",
  /** Thinking-level picker with the shell's per-model level filtering.
   *  See change: upgrade-model-selector-primitives. */
  thinkingLevelSelector: "ui:thinking-level-selector",
  /** Floating panel anchored to a DOM element; dismisses on outside-click/Esc. */
  popover: "ui:popover",
  /** Rich tool-call card matching the main chat view (per-tool renderers,
   *  collapsible output, status icon). Used by plugin timelines that want
   *  parity with the dashboard chat tool rendering. */
  toolCallStep: "ui:tool-call-step",
  /** Reasoning / thinking block with collapsible content + elapsed-time badge.
   *  Matches the main chat view's thinking rendering. */
  thinkingBlock: "ui:thinking-block",
  /** Monospace log/stderr inset panel with a labelled header, copy control
   *  (always full text), and collapse/expand or `preview` (last-N-lines) mode. */
  logBlock: "ui:log-block",
  /** Generic OAuth sign-in flow body (auth link, device code, paste field,
   *  select/text prompts, cancel) driven by an `OAuthFlowStatus`.
   *  See change: expose-plugin-credential-and-oauth-seams (D6). */
  oauthFlow: "ui:oauth-flow",
  /** Modal single-folder picker over the guarded `/api/browse`. Transient
   *  per-client input, so plugins read it with the SOFT hook
   *  (`useUiPrimitiveOrNull`) and hide the affordance when absent.
   *  See change: improve-kb-settings-sources-and-search. */
  pathPicker: "ui:path-picker",
  /** Live chat of one session (transcript + composer), host-styled. Self-providing:
   *  mounts the chat/session providers it needs, inside the app's registry.
   *  See change: decouple-plugins-from-core (D8). */
  chatView: "ui:chat-view",
  /** Small elapsed-time badge: live ticking from `startedAt`, static for `duration`.
   *  See change: decouple-plugins-from-core (D8). */
  elapsedBadge: "ui:elapsed-badge",
  /** Hook: the host's mobile-layout flag (viewport < 768px wide OR < 600px tall).
   *  See change: externalize-flows-and-subagents (D6). */
  useIsMobile: "ui:use-is-mobile",
  /** Hook: the enclosing host action-list menu state, `undefined` outside a menu.
   *  See change: externalize-flows-and-subagents (D6). */
  useActionListMenu: "ui:use-action-list-menu",
  /** Gate banner for one flow, from the session's `gate` decorators. */
  gateSlot: "ui:gate-slot",
  /** Breadcrumb step indicator, from the session's `breadcrumb` decorators. */
  breadcrumbSlot: "ui:breadcrumb-slot",
  /** Per-agent metric line, from the session's `agent-metric` decorators. */
  agentMetricSlot: "ui:agent-metric-slot",
  /** Helper: aggregate `gate` decorators for a flow (most-restrictive-wins). */
  aggregateGateState: "ui:aggregate-gate-state",
} as const;

/** Union of all valid UI primitive keys (literal-string narrowed). */
export type UiPrimitiveKey = (typeof UI_PRIMITIVE_KEYS)[keyof typeof UI_PRIMITIVE_KEYS];

// ── Public contract types ──────────────────────────────────────────────────

/**
 * Public prop signature for the agent-card primitive.
 *
 * Mirrors `AgentCardShell` in client-utils. Optional fields stay optional;
 * required fields stay required. Adding a new optional prop is non-breaking;
 * renaming `name` to `title` would be breaking.
 */
export interface UiAgentCardProps {
  name: string;
  status: string;
  headerRight?: ReactNode;
  stats?: ReactNode;
  onClick?: () => void;
  selected?: boolean;
  /** Border accent replacing the status accent (`question`: an open flow
   *  question). Selection still wins. See change: adopt-flow-parent-mailbox. */
  accent?: "question";
  children?: ReactNode;
}

/** Public prop signature for the markdown-content primitive. */
export interface UiMarkdownContentProps {
  content: string;
}

/** Public prop signature for the confirm-dialog primitive. */
export interface UiConfirmDialogProps {
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Public prop signature for the dialog-portal primitive. */
export interface UiDialogPortalProps {
  children: ReactNode;
}

/**
 * Public prop signature for the unified dialog primitive. Mirrors `Dialog`
 * in client-utils. The registered implementation carries static
 * `Footer` / `Cancel` / `Action` subcomponents for footer composition; the
 * contract types the base props only. See change: unify-dialog-system.
 */
export interface UiDialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** Optional leading icon (mdi path string). */
  icon?: string;
  /** `full` = near-fullscreen wide stage (max-w-[95vw]/max-h-[92vh]). See change: improve-flow-graph-dialog-and-card-interaction. */
  size?: "sm" | "md" | "lg" | "full";
  /**
   * Edge-to-edge body for a self-framed child: no padding, clipped overflow,
   * and a flex COLUMN context. The panel carries only a `max-h` cap and no
   * definite height, so a flush child MUST size itself `flex-1 min-h-0` — an
   * `h-full` child resolves against an indefinite parent, grows to its content,
   * and its own `overflow-y-auto` never becomes a scroller while the panel
   * clips the surplus away unreachably.
   *
   * The built-in ✕ is NOT rendered in this mode: a self-framed child owns its
   * header and its own dismissal affordance, and the panel reserves no corner
   * for the control. Use `showClose` if your child renders no header.
   * See change: improve-flow-graph-dialog-and-card-interaction,
   * fix-flush-dialog-scroll-and-close-collision.
   */
  flush?: boolean;
  /**
   * Restore the built-in ✕ under `flush`. A flush child that renders NO
   * focusable element of its own MUST set this: without it the focus trap
   * falls back to the dialog container, leaving keyboard users no target and
   * no visible way out. Ignored when `flush` is false (the ✕ always renders).
   * See change: fix-flush-dialog-scroll-and-close-collision.
   */
  showClose?: boolean;
  testId?: string;
  /** aria-label fallback when no `title` is supplied. */
  ariaLabel?: string;
  children: ReactNode;
}

/** Action-button intent for `Dialog.Action`. */
export type UiDialogIntent = "primary" | "danger" | "neutral";

/** Props for the `Dialog.Footer` slot. */
export interface UiDialogFooterProps {
  children: ReactNode;
}

/** Props for the `Dialog.Cancel` button. */
export interface UiDialogCancelProps {
  onClick: () => void;
  children?: ReactNode;
  testId?: string;
  /** Focus Cancel when the dialog opens (the safe default for a confirm). See change: redesign-kb-folder-page-and-stale-resolver. */
  autoFocus?: boolean;
}

/** Props for the `Dialog.Action` button. */
export interface UiDialogActionProps {
  onClick: () => void;
  intent?: UiDialogIntent;
  disabled?: boolean;
  children: ReactNode;
  testId?: string;
}

/**
 * The registered `ui:dialog` implementation: the `Dialog` component plus its
 * static `Footer` / `Cancel` / `Action` subcomponents for footer composition.
 */
export type UiDialogComponent = ComponentType<UiDialogProps> & {
  Footer: ComponentType<UiDialogFooterProps>;
  Cancel: ComponentType<UiDialogCancelProps>;
  Action: ComponentType<UiDialogActionProps>;
};

/**
 * One option in a searchable-select-dialog. Mirrors `SelectOption` in
 * client-utils so the existing component implementation is contract-compatible
 * without adapter shims.
 */
export interface UiSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  badgeColor?: string;
}

/** Public prop signature for the searchable-select-dialog primitive. */
export interface UiSearchableSelectDialogProps {
  title: string;
  options: UiSelectOption[];
  onSelect: (value: string) => void;
  onCancel: () => void;
  placeholder?: string;
  emptyMessage?: string;
}

/** Public prop signature for the zoom-controls primitive. */
export interface UiZoomControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  scale: number;
  /** Scale the surface starts/resets at (default 1); % readout hidden at this scale. */
  initialScale?: number;
}

/** Semantic action tone. Host owns the palette. See change: colorize-actions-menus. */
export const UI_TONES = ["go", "create", "caution", "danger"] as const;
export type UiTone = (typeof UI_TONES)[number];

/** Strict membership guard; non-strings and prototype keys are false. */
export function isUiTone(v: unknown): v is UiTone {
  return typeof v === "string" && (UI_TONES as readonly string[]).includes(v);
}

/** A single entry in an action-list primitive. */
export interface UiActionListItem {
  /** Display label for the action button. */
  label: string;
  /** Optional MDI icon key from `@mdi/js` (e.g. `mdiPlay`). */
  icon?: string;
  /** Optional tooltip on hover. */
  tooltip?: string;
  /** Optional click handler (wired by IntentRenderer from action descriptor). */
  onClick?: () => void;
  /** Optional disabled flag. */
  disabled?: boolean;
  /** Optional semantic tone (go | create | caution | danger); invalid values render neutral. */
  tone?: UiTone;
}

/** Public prop signature for the action-list primitive. */
export interface UiActionListProps {
  actions: UiActionListItem[];
}

/** Stable state tokens for the status-pill primitive. */
export type UiStatusPillState =
  | "running"
  | "success"
  | "error"
  | "info"
  | "warn"
  | "muted";

/** Public prop signature for the status-pill primitive. */
export interface UiStatusPillProps {
  state: UiStatusPillState;
  text: string;
  /** Optional MDI icon key from `@mdi/js`. */
  icon?: string;
  /** Optional tooltip on hover. */
  tooltip?: string;
}

/**
 * Public prop signature for the model-selector primitive.
 *
 * Mirrors the existing `ModelSelector` component (`packages/client/src/
 * components/ModelSelector.tsx`) used by `StatusBar`. The primitive exposes
 * the same model-picker UX (provider filter, typeahead, keyboard navigation,
 * pending-state with 10 s timeout) to plugins without forcing them to depend
 * on the client package.
 *
 * Role MANAGEMENT props (preset load/save, role assignment) are NOT part of
 * this contract — that stays a host concern (see `BuiltInRolesSettings` in
 * roles-plugin). The opt-in `allowRoles` prop only lets a caller PICK an
 * `@role` ref (Role tab); absent, behavior is unchanged.
 * See change: add-role-aware-model-refs.
 */
export interface UiModelSelectorProps {
  /** Currently-selected model label in `"<provider>/<id>"` form, or undefined. */
  current?: string;
  /** Available models. When undefined, the primitive renders non-interactive text. */
  models?: ModelInfo[];
  /** Invoked with the full `"<provider>/<id>"` string of the chosen model. */
  onSelect: (modelLabel: string) => void;
  /** Trigger text when `current` is absent; the primitive's default is used when omitted. */
  placeholder?: string;
  /**
   * Opt-in Model | Role switch. When true AND the roles plugin is installed,
   * a Role tab lists roles and `onSelect` receives `"@<role>"` instead of a
   * `"<provider>/<id>"` label. Ignored when the roles plugin is absent.
   */
  allowRoles?: boolean;
  /**
   * Merged model · thinking chip (the main session's chip). When `onSelectLevel` is set the
   * trigger shows `<model> · <level>` and the picker adds the level choices, filtered by
   * `supportedLevels`. Absent → the plain model picker. Additive; see change:
   * settings-plugin-page-placement-seam.
   */
  level?: string;
  supportedLevels?: string[];
  onSelectLevel?: (level: string) => void;
  /**
   * An entry at the top of the picker that clears the choice (e.g. "Use default model");
   * `onClear` fires when it is picked. Absent → no such entry.
   */
  clearLabel?: string;
  onClear?: () => void;
}

/**
 * Public prop signature for the thinking-level-selector primitive.
 *
 * Backed by the shell's own `ThinkingLevelSelector`, so the per-model level
 * filtering (the opt-in top level, the fallback set) is shared by construction
 * rather than copied. `supportedLevels` is caller-supplied: only the caller
 * knows which model the row it is editing refers to.
 *
 * See change: upgrade-model-selector-primitives (design D3).
 */
export interface UiThinkingLevelSelectorProps {
  /** Currently-selected level, or undefined (rendered as the off/default level). */
  current?: string;
  /** Invoked with the chosen level string. */
  onSelect: (level: string) => void;
  /** Levels the target model supports. Absent/empty → the shell's fallback set. */
  supportedLevels?: string[];
}

/**
 * Public prop signature for the popover primitive.
 *
 * A floating panel positioned relative to `anchorEl`. Dismisses on Esc or
 * clicks outside the popover (and outside the anchor). The host owns the
 * open/closed state; rendering the primitive at all is the "open" signal.
 *
 * Differs from `dialogPortal`: no scroll lock, no modal backdrop, position
 * is computed from the anchor's viewport rect (not centered).
 */
export interface UiPopoverProps {
  /** DOM element the popover is anchored to. */
  anchorEl: HTMLElement;
  /** Invoked when the user clicks outside or presses Esc. */
  onDismiss: () => void;
  /** Popover content (any React tree). */
  children: ReactNode;
  /** Optional gap (px) between anchor and popover edge. Default 6. */
  offset?: number;
}

// ── The map ────────────────────────────────────────────────────────────────

/**
 * Type-level mapping from each `UI_PRIMITIVE_KEYS` value to its public
 * implementation contract.
 *
 * Component contracts use `ComponentType<P>` (React functional or class
 * component); helper contracts use plain function signatures. The runtime
 * registry uses this map to type-check both registration and lookup.
 *
 * Adding a key: extend `UI_PRIMITIVE_KEYS` AND add the corresponding entry
 * here. TypeScript will fail builds that reference the new key without
 * matching registration in main.tsx.
 */
/**
 * Public prop signature for the log-block primitive. Mirrors `LogBlock` in
 * the client primitives dir. Adding optional props is non-breaking.
 */
export interface UiLogBlockProps {
  label: string;
  text: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  preview?: boolean;
  previewLines?: number;
  maxHeightClass?: string;
  copyIcon?: string;
}

/**
 * Public prop signature for the OAuth flow view. `flow.status` is the latest
 * `GET /api/provider-auth/flow/:flowId` body. The view renders while `phase` is
 * `starting`/`waiting`; the host owns polling and the terminal outcome.
 * See change: expose-plugin-credential-and-oauth-seams (D6).
 */
export interface UiOAuthFlowViewProps {
  flow: {
    phase: "starting" | "waiting" | "error";
    // Inline type import: rest-api reaches node-only modules, and this file is
    // value-imported by the browser bundle (no-node-only-shared-imports).
    status?: import("../rest-api.js").OAuthFlowStatus;
    error?: string;
  };
  onSendInput: (flowId: string, value: string) => Promise<void>;
  onCancel: (flowId: string) => void;
}

/**
 * Public prop signature for the path-picker primitive: a modal that confirms ONE
 * existing path. `onSelect` receives an absolute path that the host has verified:
 * a verified directory, or in file mode a verified file; anything else shows an
 * inline error and never reaches `onSelect`.
 * See change: improve-kb-settings-sources-and-search, add-provider-env-config.
 */
export interface UiPathPickerDialogProps {
  open: boolean;
  initialPath?: string;
  title?: string;
  /** `"file"` confirms a file instead of a directory. Default `"directory"`. */
  mode?: "directory" | "file";
  /** File mode: extensions offered behind the picker's filter toggle (e.g. `[".json"]`). */
  accept?: string[];
  onSelect: (absPath: string) => void;
  onCancel: () => void;
}

/**
 * Public prop signature for the chat-view primitive: the live chat of session
 * `sessionId`. `readOnly` hides the prompt composer; `compact` asks for a dense
 * layout. See change: decouple-plugins-from-core (D8).
 */
export interface UiChatViewProps {
  sessionId: string;
  readOnly?: boolean;
  compact?: boolean;
}

/** Public prop signature for the elapsed-badge primitive (the host `ElapsedBadge` props). */
export interface UiElapsedBadgeProps {
  /** Epoch ms when the operation started (live counter). */
  startedAt?: number;
  /** Duration in ms (static display; wins over the live counter). */
  duration?: number;
}

/**
 * State of the host action-list menu enclosing a claim (`ui:use-action-list-menu`).
 * See change: externalize-flows-and-subagents (D6).
 */
export interface UiActionListMenuState {
  /** Called after an enabled item was activated (handler already ran); the host closes its menu. */
  onActivate?: () => void;
  /** True while the hosting menu is open (undefined when the host does not report it). */
  open?: boolean;
}

/** Session slice the extension-UI slot primitives read. */
export type UiDecoratedSession = Pick<DashboardSession, "uiDecorators"> | undefined;

/** Props of `ui:gate-slot`. */
export interface UiGateSlotProps {
  session: UiDecoratedSession;
  flowId: string;
}

/** Props of `ui:breadcrumb-slot`. */
export interface UiBreadcrumbSlotProps {
  session: UiDecoratedSession;
}

/** Props of `ui:agent-metric-slot`. */
export interface UiAgentMetricSlotProps {
  session: UiDecoratedSession;
  agentId: string;
}

/** Result of `ui:aggregate-gate-state`: `available:false` when any gate blocks; reasons newline-joined. */
export interface UiGateState {
  available: boolean;
  reason?: string;
}

export interface UiPrimitiveMap {
  "ui:agent-card": ComponentType<UiAgentCardProps>;
  "ui:markdown-content": ComponentType<UiMarkdownContentProps>;
  "ui:confirm-dialog": ComponentType<UiConfirmDialogProps>;
  "ui:dialog": UiDialogComponent;
  "ui:dialog-portal": ComponentType<UiDialogPortalProps>;
  "ui:searchable-select-dialog": ComponentType<UiSearchableSelectDialogProps>;
  "ui:zoom-controls": ComponentType<UiZoomControlsProps>;
  "ui:format-tokens": (n: number) => string;
  "ui:format-duration": (ms: number) => string;
  "ui:action-list": ComponentType<UiActionListProps>;
  "ui:status-pill": ComponentType<UiStatusPillProps>;
  "ui:model-selector": ComponentType<UiModelSelectorProps>;
  "ui:thinking-level-selector": ComponentType<UiThinkingLevelSelectorProps>;
  "ui:popover": ComponentType<UiPopoverProps>;
  "ui:tool-call-step": ComponentType<UiToolCallStepProps>;
  "ui:thinking-block": ComponentType<UiThinkingBlockProps>;
  "ui:log-block": ComponentType<UiLogBlockProps>;
  "ui:oauth-flow": ComponentType<UiOAuthFlowViewProps>;
  "ui:path-picker": ComponentType<UiPathPickerDialogProps>;
  "ui:chat-view": ComponentType<UiChatViewProps>;
  "ui:elapsed-badge": ComponentType<UiElapsedBadgeProps>;
  "ui:use-is-mobile": () => boolean;
  "ui:use-action-list-menu": () => UiActionListMenuState | undefined;
  "ui:gate-slot": ComponentType<UiGateSlotProps>;
  "ui:breadcrumb-slot": ComponentType<UiBreadcrumbSlotProps>;
  "ui:agent-metric-slot": ComponentType<UiAgentMetricSlotProps>;
  "ui:aggregate-gate-state": (decorators: Record<string, DecoratorDescriptor> | undefined, flowId: string) => UiGateState;
}

/**
 * Image attachment shape carried by tool-call rendering. Structurally
 * compatible with the shell's `ChatImage` and the shared
 * `ImageContent` (the `type: "image"` field is optional here so plugins
 * don't need to manufacture it).
 */
export interface UiToolCallImage {
  data: string;
  mimeType: string;
}

/**
 * Public prop signature for the rich tool-call card. The shell registers
 * an implementation backed by its `ToolCallStep` component (which fans
 * out to per-tool renderers — Bash, Read, Edit, Write, Agent, AskUser,
 * Generic). Optional fields stay optional; required fields stay required.
 */
export interface UiToolCallStepProps {
  toolName: string;
  /** Identifier used by per-tool renderers to scope click handlers; synthetic ids are fine. */
  toolCallId: string;
  args?: Record<string, unknown>;
  status: "running" | "complete" | "error";
  result?: string;
  images?: UiToolCallImage[];
  toolDetails?: Record<string, unknown>;
  startedAt?: number;
  duration?: number;
  /** Session id passed through to per-tool renderers that need session scope. */
  sessionId?: string;
  /** When true, omit the leading status glyph on the tool-call header row.
   *  Default false (icon shown). See change: improve-flow-ui. */
  hideStatusIcon?: boolean;
}

/** Public prop signature for the thinking-block primitive. */
export interface UiThinkingBlockProps {
  content: string;
  isStreaming?: boolean;
  defaultExpanded?: boolean;
  startedAt?: number;
  duration?: number;
}
