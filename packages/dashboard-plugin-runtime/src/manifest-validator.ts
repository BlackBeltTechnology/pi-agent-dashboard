/**
 * Hand-rolled manifest validator (no Zod dependency).
 * Validates PluginManifest and PluginClaim objects.
 */

import { CARD_SECTION_IDS, isValidSectionId } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import {
  PANE_TAB_PREFIX_RE,
  RESERVED_PANE_TAB_PREFIXES,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/editor-pane-tab.js";
import { isValidEventTypePattern } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/event-type-owners.js";
import {
  FILE_HANDLER_COPY_SUFFIX_RE,
  FILE_HANDLER_EXT_RE,
  FILE_HANDLER_ID_RE,
  FILE_HANDLER_KEEPALIVE_MAX,
  FILE_HANDLER_LABEL_MAX,
  FILE_HANDLER_NOTICE_MAX,
  HANDLER_MAX_BYTES,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/file-handler.js";
import { isValidHostApiRange } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/host-api.js";
import type {
  PlatformRequirements,
  PluginCardSection,
  PluginClaim,
  PluginEventGroup,
  PluginManifest,
  PluginMcpDenylistEntry,
  PluginMcpTool,
  PluginPlatform,
  PluginRequirements,
  PluginRouteTier,
  PluginSearchEntry,
  PluginToolCallCategory,
  ProjectTypeRule,
  SettingsNavHint,
  SettingsPlacement,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/manifest-types.js";
import {
  MAX_MARKERS_PER_TYPE,
  MAX_PROJECT_TYPES,
  markerPatternError,
  PROJECT_NAME_RE,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/project-markers.js";
import { normalizeReplayEntryTypes } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/replay-entry-types.js";
import {
  isPluginSlotId,
  type SettingsTab,
  SLOT_DEFINITIONS,
  type SlotId,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-types.js";
import { isUnclaimableHandlerExt } from "@blackbelt-technology/pi-dashboard-shared/file-kind.js";
import { RESERVED_EVENT_PREFIXES } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { isUnderPluginPrefix, type RouteTierEntry } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import { isValidVersionRange } from "./version-range-syntax.js";

/**
 * The core `toolCalls` display-preference keys. A `tool-renderer` claim's
 * `displayCategory` may name one of these or a category its own plugin declares
 * in `toolCallCategories`. See change: externalize-flows-and-subagents (C3).
 */
const CORE_TOOL_CALL_CATEGORIES = ["read", "bash", "edit", "generic"] as const;
const TOOL_CALL_CATEGORY_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;

/** `folder-settings-page` claim bounds (rail label / PageHeader). See change: redesign-kb-folder-page-and-stale-resolver. */
const FOLDER_SETTINGS_PAGE_LABEL_MAX = 40;
const FOLDER_SETTINGS_PAGE_DESCRIPTION_MAX = 200;

/** Valid `resource-page-section` `resourceType` values. See change: add-skill-atlas-screen. */
const RESOURCE_PAGE_TYPES: ReadonlySet<string> = new Set(["skill", "agent", "extension", "prompt", "theme"]);

/**
 * Validate the optional `projectTypes` marker rules (fatal on any violation).
 * See change: add-project-scoped-apps.
 */
function validateProjectTypes(raw: unknown, pluginId: string): ProjectTypeRule[] {
  if (!Array.isArray(raw)) {
    throw new ManifestValidationError(pluginId, "manifest.projectTypes must be an array if provided");
  }
  if (raw.length > MAX_PROJECT_TYPES) {
    throw new ManifestValidationError(
      pluginId,
      `manifest.projectTypes has ${raw.length} entries (max ${MAX_PROJECT_TYPES})`,
    );
  }
  return raw.map((entry, i) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new ManifestValidationError(pluginId, `manifest.projectTypes[${i}] must be an object`);
    }
    const e = entry as Record<string, unknown>;
    if (typeof e.type !== "string" || !PROJECT_NAME_RE.test(e.type)) {
      throw new ManifestValidationError(
        pluginId,
        `manifest.projectTypes[${i}].type must match ${PROJECT_NAME_RE.source}`,
      );
    }
    if (!Array.isArray(e.markers) || e.markers.length < 1 || e.markers.length > MAX_MARKERS_PER_TYPE) {
      throw new ManifestValidationError(
        pluginId,
        `manifest.projectTypes[${i}].markers must hold 1 to ${MAX_MARKERS_PER_TYPE} patterns`,
      );
    }
    const markers = e.markers.map((m: unknown, j: number) => {
      const violation = markerPatternError(m);
      if (violation !== null) {
        throw new ManifestValidationError(
          pluginId,
          `manifest.projectTypes[${i}].markers[${j}] "${String(m)}" ${violation}`,
        );
      }
      return m as string;
    });
    return { type: e.type, markers };
  });
}

/**
 * Prefix that makes a custom entry type core-reserved (no plugin may declare it
 * in `replayEntryTypes`). Mirrors the shared `CORE_RESERVED_ENTRY_PREFIX`
 * (btw.ts); kept local so the native TS loader that imports this module needs
 * no extra shared file — a test pins the two together.
 * See change: add-btw-side-thread (D3).
 */
const CORE_RESERVED_ENTRY_PREFIX = "dashboard.";

export class ManifestValidationError extends Error {
  public readonly pluginId: string;
  public readonly reason: string;

  constructor(
    pluginId: string,
    reason: string,
  ) {
    super(`[plugin:${pluginId}] Manifest validation failed: ${reason}`);
    this.pluginId = pluginId;
    this.reason = reason;
    this.name = "ManifestValidationError";
  }
}

const VALID_SLOT_IDS = new Set<string>(Object.keys(SLOT_DEFINITIONS));

/** A host-owned slot id or a well-formed plugin-scoped `plugin:<owner>:<slot>` id. */
const isKnownSlotId = (id: string): boolean => VALID_SLOT_IDS.has(id) || isPluginSlotId(id);

const NAV_LABEL_MAX = 40;
const NAV_DESCRIPTION_MAX = 200;
/** Unicode control (Cc) + format (Cf): bidi overrides, LRM/RLM, ZWSP, BOM, newlines. */
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;

/**
 * Normalise one `nav` text field (NFKC + trim) and check it. Returns the
 * value (`""` when blank/absent and optional) or an error reason.
 */
function navText(
  v: unknown,
  opts: { required: boolean; max?: number },
): { value: string } | { error: string } {
  if (v === undefined && !opts.required) return { value: "" };
  if (typeof v !== "string") return { error: opts.required ? "must be a non-empty string" : "must be a string if provided" };
  const normalized = v.normalize("NFKC");
  // Checked BEFORE trimming: `trim()` strips boundary newlines/tabs/BOM, which
  // would otherwise launder a control character into a valid label.
  if (CONTROL_OR_FORMAT.test(normalized)) return { error: "contains a Unicode control/format character" };
  const value = normalized.trim();
  if (opts.required && !value) return { error: "must be a non-empty string" };
  if (opts.max !== undefined && value.length > opts.max) return { error: `exceeds ${opts.max} characters` };
  return { value };
}

/**
 * Validate a `settings-section` claim's optional `placement`. Drop-don't-throw like `nav`:
 * an invalid placement returns `undefined` after ONE warning naming plugin id, claim index
 * and field (the host then treats the plugin as `addons`). See change: settings-plugin-page-placement-seam.
 */
function validatePlacement(raw: unknown, pluginId: string, index: number): SettingsPlacement | undefined {
  const drop = (field: string, why: string): undefined => {
    console.warn(`[plugin:${pluginId}] claims[${index}].${field} ${why}; ignoring the settings-section placement`);
    return undefined;
  };
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return drop("placement", "must be a plain object");
  const p = raw as Record<string, unknown>;
  if (p.order !== undefined && (typeof p.order !== "number" || !Number.isFinite(p.order))) {
    return drop("placement.order", "must be a finite number if provided");
  }
  const order = typeof p.order === "number" ? { order: p.order } : {};
  /** A required text field, or `undefined` after its one warning. */
  const text = (field: string, max?: number): string | undefined => {
    const r = navText(p[field], { required: true, max });
    return "error" in r ? drop(`placement.${field}`, r.error) : r.value;
  };
  if (p.kind === "addons") return { kind: "addons" };
  if (p.kind === "rail") {
    const group = text("group");
    if (group === undefined) return undefined;
    const label = text("label", NAV_LABEL_MAX);
    if (label === undefined) return undefined;
    const d = navText(p.description, { required: false, max: NAV_DESCRIPTION_MAX });
    if ("error" in d) return drop("placement.description", d.error);
    return { kind: "rail", group, label, ...(d.value ? { description: d.value } : {}), ...order };
  }
  if (p.kind === "embed") {
    const page = text("page");
    if (page === undefined) return undefined;
    const title = text("title", NAV_LABEL_MAX);
    if (title === undefined) return undefined;
    return { kind: "embed", page, title, ...order };
  }
  return drop("placement.kind", 'must be "addons", "rail" or "embed"');
}

/**
 * Validate a `settings-section` claim's optional `nav` promotion hint.
 * Drop-don't-throw: an invalid hint returns `undefined` after ONE warning
 * naming plugin id, claim index and offending field; a placement hint must
 * never unload a plugin. See change: promote-model-roles-settings (D7).
 */
function validateNavHint(raw: unknown, pluginId: string, index: number): SettingsNavHint | undefined {
  const drop = (field: string, why: string): undefined => {
    console.warn(
      `[plugin:${pluginId}] claims[${index}].${field} ${why}; ignoring the settings-section nav hint`,
    );
    return undefined;
  };
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return drop("nav", "must be a plain object");
  }
  const n = raw as Record<string, unknown>;
  const fields = {
    group: navText(n.group, { required: true }),
    label: navText(n.label, { required: true, max: NAV_LABEL_MAX }),
    description: navText(n.description, { required: false, max: NAV_DESCRIPTION_MAX }),
  };
  for (const [field, r] of Object.entries(fields)) {
    if ("error" in r) return drop(`nav.${field}`, r.error);
  }
  if (n.order !== undefined && (typeof n.order !== "number" || !Number.isFinite(n.order))) {
    return drop("nav.order", "must be a finite number if provided");
  }
  const value = (r: { value: string } | { error: string }) => ("value" in r ? r.value : "");
  const description = value(fields.description);
  return {
    group: value(fields.group),
    label: value(fields.label),
    ...(description ? { description } : {}),
    ...(typeof n.order === "number" ? { order: n.order } : {}),
  };
}

/** The normalized `editor-pane-file-handler` fields of a claim. */
type FileHandlerFields = Pick<
  PluginClaim,
  "id" | "extensions" | "mode" | "label" | "keepAlive" | "maxBytes" | "firstOverwriteNotice" | "copySuffix" | "siblingExtensions" | "validator"
>;

/**
 * Validate + normalize the `editor-pane-file-handler` claim fields (fatal on
 * any violation). Text-backed or frozen-deny-listed extensions are rejected via
 * `isUnclaimableHandlerExt` (the text set stays derived from `fileKind`). See change: add-editor-pane-file-handlers (D1).
 */
function validateFileHandlerClaim(c: Record<string, unknown>, pluginId: string, index: number): FileHandlerFields {
  const at = `claims[${index}] slot "editor-pane-file-handler"`;
  const fail = (msg: string): never => {
    throw new ManifestValidationError(pluginId, `${at} ${msg}`);
  };
  if (typeof c.component !== "string" || !c.component.trim()) fail('requires a non-empty "component"');
  if (typeof c.id !== "string" || !FILE_HANDLER_ID_RE.test(c.id)) {
    fail(`.id must match ${FILE_HANDLER_ID_RE} (got ${JSON.stringify(c.id)})`);
  }
  if (!Array.isArray(c.extensions) || c.extensions.length === 0) fail('"extensions" must be a non-empty array');
  const extensions = c.extensions as unknown[];
  for (const ext of extensions) {
    if (typeof ext !== "string" || !FILE_HANDLER_EXT_RE.test(ext)) {
      fail(`extension ${JSON.stringify(ext)} must match ${FILE_HANDLER_EXT_RE} (lower-case, single segment, leading dot)`);
    }
    if (isUnclaimableHandlerExt(ext as string)) {
      fail(`extension "${ext}" is a text-backed file kind (edited through /api/file/write) or reserved (secrets, scripts, plain text) and cannot be claimed`);
    }
  }
  if (c.mode !== "preview" && c.mode !== "edit") fail('"mode" must be "preview" or "edit"');
  if (typeof c.label !== "string" || !c.label.trim() || c.label.length > FILE_HANDLER_LABEL_MAX) {
    fail(`"label" must be a non-empty string of at most ${FILE_HANDLER_LABEL_MAX} chars`);
  }
  let keepAlive: { max: number } | undefined;
  if (c.keepAlive !== undefined) {
    const k = c.keepAlive as { max?: unknown } | null;
    const max = k && typeof k === "object" ? k.max : undefined;
    if (typeof max !== "number" || !Number.isInteger(max) || max < 1 || max > FILE_HANDLER_KEEPALIVE_MAX) {
      fail(`"keepAlive" must be { max: 1..${FILE_HANDLER_KEEPALIVE_MAX} }`);
    }
    keepAlive = { max: max as number };
  }
  if (
    c.maxBytes !== undefined &&
    (typeof c.maxBytes !== "number" || !Number.isInteger(c.maxBytes) || c.maxBytes < 1 || c.maxBytes > HANDLER_MAX_BYTES)
  ) {
    fail(`"maxBytes" must be an integer in 1..${HANDLER_MAX_BYTES}`);
  }
  if (
    c.firstOverwriteNotice !== undefined &&
    (typeof c.firstOverwriteNotice !== "string" || !c.firstOverwriteNotice.trim() || c.firstOverwriteNotice.length > FILE_HANDLER_NOTICE_MAX)
  ) {
    fail(`"firstOverwriteNotice" must be a non-empty string of at most ${FILE_HANDLER_NOTICE_MAX} chars`);
  }
  if (c.validator !== undefined && typeof c.validator !== "boolean") fail('"validator" must be a boolean');
  const copySuffixGiven = c.copySuffix !== undefined;
  if (copySuffixGiven && (typeof c.copySuffix !== "string" || !FILE_HANDLER_COPY_SUFFIX_RE.test(c.copySuffix))) {
    fail(`"copySuffix" must match ${FILE_HANDLER_COPY_SUFFIX_RE}`);
  }
  if (c.mode === "edit" && !copySuffixGiven) fail('mode "edit" requires "copySuffix"');
  const siblings = validateSiblingExtensions(c, extensions as string[], fail);
  return {
    id: c.id as string,
    extensions: [...(extensions as string[])],
    mode: c.mode as "preview" | "edit",
    label: c.label as string,
    ...(keepAlive ? { keepAlive } : {}),
    ...(typeof c.maxBytes === "number" ? { maxBytes: c.maxBytes } : {}),
    ...(typeof c.firstOverwriteNotice === "string" ? { firstOverwriteNotice: c.firstOverwriteNotice } : {}),
    ...(typeof c.copySuffix === "string" ? { copySuffix: c.copySuffix } : {}),
    ...(siblings ? { siblingExtensions: siblings } : {}),
    ...(typeof c.validator === "boolean" ? { validator: c.validator } : {}),
  };
}

/**
 * `siblingExtensions` (edit claims only): non-empty array, each entry under the same per-extension rules as
 * `extensions`, none also in `extensions`, no duplicates. Messages name the claim id and the extension
 * (the caller's `fail` prefixes plugin + claim index). See change: extend-craft-web-to-all-apps (D6).
 */
function validateSiblingExtensions(c: Record<string, unknown>, extensions: string[], fail: (msg: string) => never): string[] | undefined {
  if (c.siblingExtensions === undefined) return undefined;
  const at = `claim "${String(c.id)}" "siblingExtensions"`;
  if (c.mode !== "edit") fail(`${at} is only allowed on mode "edit"`);
  if (!Array.isArray(c.siblingExtensions) || c.siblingExtensions.length === 0) fail(`${at} must be a non-empty array`);
  const out: string[] = [];
  for (const ext of c.siblingExtensions as unknown[]) {
    if (typeof ext !== "string" || !FILE_HANDLER_EXT_RE.test(ext)) {
      fail(`${at} extension ${JSON.stringify(ext)} must match ${FILE_HANDLER_EXT_RE} (lower-case, single segment, leading dot)`);
    }
    if (isUnclaimableHandlerExt(ext as string)) fail(`${at} extension "${ext}" is a text-backed or reserved file kind and cannot be claimed`);
    if (extensions.includes(ext as string)) fail(`${at} extension "${ext}" is also in "extensions"`);
    if (out.includes(ext as string)) fail(`${at} extension "${ext}" is listed twice`);
    out.push(ext as string);
  }
  return out;
}

function validateClaim(claim: unknown, pluginId: string, index: number, ownCategories: ReadonlySet<string> = new Set()): PluginClaim {
  if (!claim || typeof claim !== "object") {
    throw new ManifestValidationError(pluginId, `claims[${index}] is not an object`);
  }
  const c = claim as Record<string, unknown>;

  // slot is required and must be a known SlotId
  if (typeof c.slot !== "string") {
    throw new ManifestValidationError(pluginId, `claims[${index}].slot is required`);
  }
  if (!isKnownSlotId(c.slot)) {
    throw new ManifestValidationError(
      pluginId,
      `claims[${index}].slot "${c.slot}" is not a known slot id. Valid ids: ${[...VALID_SLOT_IDS].join(", ")}, or a plugin-scoped "plugin:<owner>:<slot>"`,
    );
  }
  const slotId = c.slot as SlotId;

  // login-provider (identity plane, D16): component-only contract — the browser
  // login mechanics are a single React component core renders with a phase prop.
  // No function is carried through the manifest; only a non-empty component.
  if (slotId === "login-provider") {
    if (typeof c.component !== "string" || !c.component.trim()) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "login-provider" requires a non-empty "component"`,
      );
    }
    return { slot: slotId, component: c.component } as PluginClaim;
  }

  // shell-overlay-route: require component + top-level path; default sessionParam.
  // Accepts legacy `config.path` / `config.sessionParam` (warns) for backward
  // compat. See change: fix-flows-plugin-polish (path-as-first-class-claim-field).
  if (slotId === "shell-overlay-route") {
    if (typeof c.component !== "string" || !c.component.trim()) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "shell-overlay-route" requires a non-empty "component"`,
      );
    }
    const cfg = (c.config && typeof c.config === "object" && !Array.isArray(c.config))
      ? (c.config as Record<string, unknown>)
      : null;
    const pathVal = typeof c.path === "string" ? c.path : (cfg?.path as string | undefined);
    if (typeof pathVal !== "string" || !pathVal.startsWith("/")) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "shell-overlay-route" requires top-level "path" (a string starting with "/")`,
      );
    }
    // Wildcards: only a literal trailing `/*?` (optional rest) is accepted, so
    // one claim covers an embedded app's sub-routes. Any other `*` — inner, or
    // a trailing `/*` (mandatory rest) — is fatal. See change: add-plugin-app-host.
    const starIdx = pathVal.indexOf("*");
    if (starIdx !== -1 && !(pathVal.endsWith("/*?") && starIdx === pathVal.length - 2)) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "shell-overlay-route" path "${pathVal}" may only use a wildcard as a literal trailing "/*?"`,
      );
    }
    const sessionParamVal =
      typeof c.sessionParam === "string"
        ? c.sessionParam
        : (cfg?.sessionParam as string | undefined);
    if (sessionParamVal !== undefined && typeof sessionParamVal !== "string") {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "shell-overlay-route" sessionParam must be a string if provided`,
      );
    }
    // Normalize: lift legacy config.path / config.sessionParam to top-level.
    if (typeof c.path !== "string") c.path = pathVal;
    if (typeof c.sessionParam !== "string" && typeof sessionParamVal === "string") {
      c.sessionParam = sessionParamVal;
    }
    // depth: optional 1 | 2. Missing depth defaults to overlay (2) so the
    // contributed route descriptor backs to cards instead of the old dead
    // no-op; warn so authors declare it. See change:
    // fix-plugin-and-scoped-back-navigation.
    if (c.depth !== undefined && c.depth !== 1 && c.depth !== 2) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "shell-overlay-route" depth must be 1 or 2 if provided`,
      );
    }
    // A "content" claim has no dismissal gesture: its back action and mobile
    // depth come only from the declared depth. See change: add-plugin-app-host.
    if (c.depth === undefined && c.presentation === "content") {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "shell-overlay-route" presentation "content" requires "depth" (1 or 2)`,
      );
    }
    if (c.depth === undefined) {
      console.warn(
        `[plugin:${pluginId}] claims[${index}] shell-overlay-route claim omits "depth"; defaulting to 2 (overlay → cards). Declare "depth" (1 or 2) for correct back navigation.`,
      );
    }
    // parentPath: optional string starting with "/".
    if (c.parentPath !== undefined) {
      if (typeof c.parentPath !== "string" || !c.parentPath.startsWith("/")) {
        throw new ManifestValidationError(
          pluginId,
          `claims[${index}] slot "shell-overlay-route" parentPath must be a string starting with "/" if provided`,
        );
      }
    }
    // presentation: optional "page" | "dialog". Unlike `depth`, an unknown
    // value is FATAL rather than a warn-and-default: a typo like "modal" would
    // otherwise silently fall back to the dialog default, and the author would
    // see the behaviour they asked to opt OUT of. See change:
    // add-route-backed-overlay-dialogs.
    if (
      c.presentation !== undefined &&
      c.presentation !== "page" &&
      c.presentation !== "dialog" &&
      c.presentation !== "content"
    ) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "shell-overlay-route" presentation must be "page" or "dialog" or "content" if provided`,
      );
    }
  }

  // custom-entry-renderer: require a non-empty `customType` + `component`.
  // The claim is keyed by `customType` (exact match); a missing/blank key could
  // never resolve, and a missing component has nothing to render.
  // See change: add-custom-entry-renderer-slot.
  if (slotId === "custom-entry-renderer") {
    if (typeof c.customType !== "string" || !c.customType.trim()) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "custom-entry-renderer" requires a non-empty "customType"`,
      );
    }
    if (typeof c.component !== "string" || !c.component.trim()) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "custom-entry-renderer" requires a non-empty "component"`,
      );
    }
  }

  // editor-pane-tab: require a non-empty `component` and a well-formed,
  // non-reserved `pathPrefix`; `labelComponent` optional string. Cross-plugin
  // prefix collisions are checked at registry generation (vite plugin), the
  // `customType` precedent. See change: add-browser-editor-pane-tab (D1).
  if (slotId === "editor-pane-tab") {
    if (typeof c.component !== "string" || !c.component.trim()) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "editor-pane-tab" requires a non-empty "component"`,
      );
    }
    if (typeof c.pathPrefix !== "string" || !c.pathPrefix) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "editor-pane-tab" requires a "pathPrefix"`,
      );
    }
    if (!PANE_TAB_PREFIX_RE.test(c.pathPrefix)) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "editor-pane-tab" pathPrefix "${c.pathPrefix}" must match ${PANE_TAB_PREFIX_RE}`,
      );
    }
    if (RESERVED_PANE_TAB_PREFIXES.has(c.pathPrefix)) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "editor-pane-tab" pathPrefix "${c.pathPrefix}" is reserved for a built-in tab`,
      );
    }
    if (c.labelComponent !== undefined && (typeof c.labelComponent !== "string" || !c.labelComponent.trim())) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}] slot "editor-pane-tab" labelComponent must be a non-empty string if provided`,
      );
    }
  }

  // editor-pane-file-handler: id/extensions/mode/label + optional bounds.
  // See change: add-editor-pane-file-handlers (D1).
  const fileHandler = slotId === "editor-pane-file-handler" ? validateFileHandlerClaim(c, pluginId, index) : undefined;

  // resource-page-section: optional `resourceType` must name a resource page.
  // See change: add-skill-atlas-screen.
  if (slotId === "resource-page-section" && c.resourceType !== undefined && !RESOURCE_PAGE_TYPES.has(c.resourceType as string)) {
    throw new ManifestValidationError(
      pluginId,
      `claims[${index}] slot "resource-page-section" resourceType must be one of ${[...RESOURCE_PAGE_TYPES].join(", ")}`,
    );
  }

  // folder-settings-page: required `label` + `component`; optional `description`,
  // `icon` (mdi path) and `badgeComponent`. One claim per plugin is checked in
  // `validateManifest`. See change: redesign-kb-folder-page-and-stale-resolver.
  if (slotId === "folder-settings-page") {
    const at = `claims[${index}] slot "folder-settings-page"`;
    if (typeof c.component !== "string" || !c.component.trim()) {
      throw new ManifestValidationError(pluginId, `${at} requires a non-empty "component"`);
    }
    if (typeof c.label !== "string" || !c.label.trim() || c.label.length > FOLDER_SETTINGS_PAGE_LABEL_MAX) {
      throw new ManifestValidationError(pluginId, `${at} requires a non-empty "label" of at most ${FOLDER_SETTINGS_PAGE_LABEL_MAX} chars`);
    }
    if (c.description !== undefined && (typeof c.description !== "string" || c.description.length > FOLDER_SETTINGS_PAGE_DESCRIPTION_MAX)) {
      throw new ManifestValidationError(pluginId, `${at} description must be a string of at most ${FOLDER_SETTINGS_PAGE_DESCRIPTION_MAX} chars if provided`);
    }
    if (c.badgeComponent !== undefined && (typeof c.badgeComponent !== "string" || !c.badgeComponent.trim())) {
      throw new ManifestValidationError(pluginId, `${at} badgeComponent must be a non-empty string if provided`);
    }
  } else {
    for (const field of ["description", "badgeComponent"] as const) {
      if (c[field] !== undefined) {
        throw new ManifestValidationError(
          pluginId,
          `claims[${index}] slot "${slotId}" must not declare "${field}" (folder-settings-page claims only)`,
        );
      }
    }
  }

  // composer-toolbar-action: an icon-only control needs a name. See change: add-dictation-plugin.
  if (slotId === "composer-toolbar-action" && (typeof c.ariaLabel !== "string" || !c.ariaLabel.trim())) {
    throw new ManifestValidationError(pluginId, `claims[${index}] slot "composer-toolbar-action" requires a non-empty "ariaLabel"`);
  }

  // shell-headless / app-bar-status: always mounted, never gated. A predicate or
  // shouldRender is never invoked there, so reject it instead of silently
  // ignoring it. See changes: fix-empty-status-subcard, add-app-bar-status-slot.
  if (slotId === "shell-headless" || slotId === "app-bar-status") {
    for (const gate of ["predicate", "shouldRender"] as const) {
      if (c[gate] !== undefined) {
        throw new ManifestValidationError(
          pluginId,
          `claims[${index}] slot "${slotId}" must not declare "${gate}" (its claims are always mounted; render null to hide)`,
        );
      }
    }
  }

  // settings-section: `tab` is accepted but inert. Every `settings-section`
  // claim renders on its owning plugin's page (`/settings/plugins/<id>`), so
  // rejecting an unknown VALUE would fail a manifest over a field nothing
  // reads. The TYPE is still enforced: `tab` is copied onto the normalized
  // claim, so a non-string would violate the manifest type it is cast to.
  // See change: plugin-settings-pages (design D3).
  if (slotId === "settings-section" && c.tab !== undefined && typeof c.tab !== "string") {
    throw new ManifestValidationError(
      pluginId,
      `claims[${index}].tab must be a string if provided`,
    );
  }

  // optional string fields
  for (const field of [
    "component",
    "command",
    "trigger",
    "toolName",
    "path",
    "sessionParam",
    "predicate",
    "shouldRender",
    "resultPending",
    "summary",
    "icon",
    "expandWhenComplete",
    "rowStatus",
    "stop",
    "stopLabel",
  ] as const) {
    if (c[field] !== undefined && typeof c[field] !== "string") {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}].${field} must be a string if provided`,
      );
    }
  }

  // tool-renderer fields: `expandWhileRunning` is a boolean, and both fields are
  // meaningless on any other slot. See change: decouple-plugins-from-core (D5 item 7).
  if (c.expandWhileRunning !== undefined && typeof c.expandWhileRunning !== "boolean") {
    throw new ManifestValidationError(pluginId, `claims[${index}].expandWhileRunning must be a boolean if provided`);
  }
  // `displayCategory` names a `toolCalls` display-preference key: core, or one this
  // plugin declares in `toolCallCategories`. See change: externalize-flows-and-subagents (D3, C3).
  if (
    c.displayCategory !== undefined &&
    (typeof c.displayCategory !== "string" ||
      !((CORE_TOOL_CALL_CATEGORIES as readonly string[]).includes(c.displayCategory) || ownCategories.has(c.displayCategory)))
  ) {
    throw new ManifestValidationError(
      pluginId,
      `claims[${index}].displayCategory must be one of ${CORE_TOOL_CALL_CATEGORIES.join(", ")} or a category declared in this plugin's toolCallCategories if provided`,
    );
  }
  if (slotId !== "tool-renderer") {
    for (const field of ["expandWhileRunning", "resultPending", "summary", "icon", "displayCategory", "expandWhenComplete", "rowStatus", "stop", "stopLabel"] as const) {
      if (field === "icon" && slotId === "folder-settings-page") continue; // the rail icon of a folder page
      if (c[field] !== undefined) {
        throw new ManifestValidationError(
          pluginId,
          `claims[${index}] slot "${slotId}" must not declare "${field}" (tool-renderer claims only)`,
        );
      }
    }
  }

  // Lazy component module: package-relative `./…` path, no `..` segment, only
  // meaningful next to a `component`. See change: lazy-plugin-claim-modules.
  if (c.module !== undefined) {
    if (typeof c.module !== "string" || !c.module.trim()) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}].module must be a non-empty string if provided`,
      );
    }
    if (!c.module.startsWith("./") || c.module.split(/[\\/]/).includes("..")) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}].module "${c.module}" must be a package-relative path starting with "./" and containing no ".." segment`,
      );
    }
    if (typeof c.component !== "string" || !c.component.trim()) {
      throw new ManifestValidationError(
        pluginId,
        `claims[${index}].module requires a non-empty "component"`,
      );
    }
  }

  // settings-section: optional `nav` promotion hint (non-fatal). `nav` on any
  // other slot is dropped silently. See change: promote-model-roles-settings.
  const navHint =
    slotId === "settings-section" && "nav" in c && c.nav !== undefined
      ? validateNavHint(c.nav, pluginId, index)
      : undefined;
  // `placement` (settings-section only): explicit wins; a valid `nav` alone is read as `rail`.
  // An explicit but invalid placement means `addons`: the `nav` hint is dropped too, so the
  // client cannot fall back to it and promote the page (spec: invalid placement falls back to addons).
  // See change: settings-plugin-page-placement-seam.
  const explicitPlacement = slotId === "settings-section" && "placement" in c && c.placement !== undefined;
  const placement: SettingsPlacement | undefined =
    slotId !== "settings-section"
      ? undefined
      : "placement" in c && c.placement !== undefined
        ? validatePlacement(c.placement, pluginId, index)
        : navHint
          ? { kind: "rail", ...navHint }
          : undefined;

  return {
    slot: slotId,
    ...(typeof c.component === "string" ? { component: c.component } : {}),
    ...(typeof c.module === "string" ? { module: c.module } : {}),
    ...(typeof c.command === "string" ? { command: c.command } : {}),
    ...(typeof c.trigger === "string" ? { trigger: c.trigger } : {}),
    ...(typeof c.toolName === "string" ? { toolName: c.toolName } : {}),
    ...(typeof c.customType === "string" ? { customType: c.customType } : {}),
    ...(slotId === "editor-pane-tab" && typeof c.pathPrefix === "string" ? { pathPrefix: c.pathPrefix } : {}),
    ...(slotId === "resource-page-section" && typeof c.resourceType === "string"
      ? { resourceType: c.resourceType as NonNullable<PluginClaim["resourceType"]> }
      : {}),
    ...(slotId === "editor-pane-tab" && typeof c.labelComponent === "string"
      ? { labelComponent: c.labelComponent }
      : {}),
    ...(slotId === "composer-toolbar-action" && typeof c.ariaLabel === "string" ? { ariaLabel: c.ariaLabel } : {}),
    ...(fileHandler ?? {}),
    ...(typeof c.path === "string" ? { path: c.path } : {}),
    ...(typeof c.sessionParam === "string" ? { sessionParam: c.sessionParam } : {}),
    ...(c.depth === 1 || c.depth === 2 ? { depth: c.depth } : {}),
    ...(typeof c.parentPath === "string" ? { parentPath: c.parentPath } : {}),
    ...(c.presentation === "page" || c.presentation === "dialog" || c.presentation === "content"
      ? { presentation: c.presentation }
      : {}),
    ...(typeof c.tab === "string" ? { tab: c.tab as SettingsTab } : {}),
    ...(navHint && !(explicitPlacement && !placement) ? { nav: navHint } : {}),
    ...(placement ? { placement } : {}),
    ...(typeof c.predicate === "string" ? { predicate: c.predicate } : {}),
    ...(typeof c.shouldRender === "string" ? { shouldRender: c.shouldRender } : {}),
    ...(c.expandWhileRunning === true ? { expandWhileRunning: true } : {}),
    ...(typeof c.resultPending === "string" ? { resultPending: c.resultPending } : {}),
    ...(typeof c.summary === "string" ? { summary: c.summary } : {}),
    ...(typeof c.icon === "string" ? { icon: c.icon } : {}),
    ...(slotId === "folder-settings-page"
      ? {
          label: c.label as string,
          ...(typeof c.description === "string" ? { description: c.description } : {}),
          ...(typeof c.badgeComponent === "string" ? { badgeComponent: c.badgeComponent } : {}),
        }
      : {}),
    ...(typeof c.displayCategory === "string" ? { displayCategory: c.displayCategory as NonNullable<PluginClaim["displayCategory"]> } : {}),
    ...(typeof c.expandWhenComplete === "string" ? { expandWhenComplete: c.expandWhenComplete } : {}),
    ...(typeof c.rowStatus === "string" ? { rowStatus: c.rowStatus } : {}),
    ...(typeof c.stop === "string" ? { stop: c.stop } : {}),
    ...(typeof c.stopLabel === "string" ? { stopLabel: c.stopLabel } : {}),
    ...(c.config && typeof c.config === "object" && !Array.isArray(c.config)
      ? { config: c.config as Record<string, unknown> }
      : {}),
  };
}

const PLUGIN_PLATFORMS: readonly PluginPlatform[] = ["darwin", "linux", "win32"];

function isPluginPlatform(v: unknown): v is PluginPlatform {
  return typeof v === "string" && (PLUGIN_PLATFORMS as readonly string[]).includes(v);
}

/** A `requires` string-list field: array of unique, non-blank strings. */
function validateRequiresList(pluginId: string, at: string, field: string, arr: unknown): string[] {
  if (!Array.isArray(arr)) {
    throw new ManifestValidationError(pluginId, `${at}.${field} must be a string array if provided`);
  }
  const seen = new Set<string>();
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (typeof v !== "string" || v.trim() === "") {
      throw new ManifestValidationError(
        pluginId,
        `${at}.${field}[${i}] must be a non-empty, non-whitespace string`,
      );
    }
    if (seen.has(v)) {
      throw new ManifestValidationError(pluginId, `${at}.${field} contains duplicate entry "${v}"`);
    }
    seen.add(v);
  }
  return [...arr] as string[];
}

/** `requires.piExtensionVersions`: name → valid semver range. */
function validateRequiresVersions(pluginId: string, at: string, versions: unknown): Record<string, string> {
  if (!versions || typeof versions !== "object" || Array.isArray(versions)) {
    throw new ManifestValidationError(
      pluginId,
      `${at}.piExtensionVersions must be an object of name → semver range if provided`,
    );
  }
  const map: Record<string, string> = {};
  for (const [name, range] of Object.entries(versions as Record<string, unknown>)) {
    if (name.trim() === "") {
      throw new ManifestValidationError(pluginId, `${at}.piExtensionVersions has an empty name`);
    }
    if (!isValidVersionRange(range)) {
      throw new ManifestValidationError(
        pluginId,
        `${at}.piExtensionVersions["${name}"] must be a valid semver range`,
      );
    }
    map[name] = range;
  }
  return map;
}

/**
 * `requires.platforms`: OS key → per-OS requirements. A key outside the three OSes, and a
 * `piExtensionVersions` range that differs from the base's, are errors (design D1).
 * See change: add-platform-scoped-plugin-requirements.
 */
function validateRequiresPlatforms(
  pluginId: string,
  at: string,
  raw: unknown,
  base: PluginRequirements,
): Partial<Record<PluginPlatform, PlatformRequirements>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ManifestValidationError(pluginId, `${at}.platforms must be an object keyed by OS if provided`);
  }
  const perOs: Partial<Record<PluginPlatform, PlatformRequirements>> = {};
  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!isPluginPlatform(key)) {
      throw new ManifestValidationError(
        pluginId,
        `${at}.platforms.${key} is not a known OS (expected ${PLUGIN_PLATFORMS.join(", ")})`,
      );
    }
    const validated = validateRequires(pluginId, entry, `${at}.platforms.${key}`, false);
    for (const [name, range] of Object.entries(validated.piExtensionVersions ?? {})) {
      const baseRange = base.piExtensionVersions?.[name];
      if (baseRange !== undefined && baseRange !== range) {
        throw new ManifestValidationError(
          pluginId,
          `${at}.platforms.${key}.piExtensionVersions["${name}"] conflicts with ${at}.piExtensionVersions["${name}"]`,
        );
      }
    }
    perOs[key] = validated;
  }
  return perOs;
}

/**
 * Validate one `requires` object (the manifest base, or a `platforms.<os>` entry).
 * `allowPlatforms` is true only for the base: an OS entry may not nest `platforms`.
 * `at` is the dotted path used in error messages.
 * See change: add-platform-scoped-plugin-requirements.
 */
function validateRequires(
  pluginId: string,
  raw: unknown,
  at: string,
  allowPlatforms: boolean,
): PluginRequirements {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ManifestValidationError(pluginId, `${at} must be an object if provided`);
  }
  const r = raw as Record<string, unknown>;
  const out: PluginRequirements = {};
  for (const field of ["piExtensions", "binaries", "services", "paths"] as const) {
    if (r[field] !== undefined) out[field] = validateRequiresList(pluginId, at, field, r[field]);
  }
  if (r.piExtensionVersions !== undefined) {
    out.piExtensionVersions = validateRequiresVersions(pluginId, at, r.piExtensionVersions);
  }
  if (r.platforms !== undefined) {
    if (!allowPlatforms) {
      throw new ManifestValidationError(pluginId, `${at}.platforms is not allowed inside a per-OS entry`);
    }
    const perOs = validateRequiresPlatforms(pluginId, at, r.platforms, out);
    if (Object.keys(perOs).length > 0) out.platforms = perOs;
  }
  return out;
}

/**
 * Validate a raw pi-dashboard-plugin manifest object.
 * Throws ManifestValidationError for any violation.
 * Returns the validated PluginManifest on success.
 */
export function validateManifest(raw: unknown, fallbackId = "unknown"): PluginManifest {
  if (!raw || typeof raw !== "object") {
    throw new ManifestValidationError(fallbackId, "manifest is not an object");
  }
  const m = raw as Record<string, unknown>;

  // id: required, kebab-case string
  if (typeof m.id !== "string" || !m.id.trim()) {
    throw new ManifestValidationError(fallbackId, 'manifest.id is required (kebab-case string)');
  }
  const pluginId = m.id;

  // displayName: required string
  if (typeof m.displayName !== "string" || !m.displayName.trim()) {
    throw new ManifestValidationError(pluginId, "manifest.displayName is required");
  }

  // priority: optional number
  if (m.priority !== undefined && typeof m.priority !== "number") {
    throw new ManifestValidationError(pluginId, "manifest.priority must be a number");
  }
  const priority = typeof m.priority === "number" ? m.priority : 1000;
  if (priority < 0 || priority > 10000) {
    console.warn(`[plugin:${pluginId}] priority ${priority} is outside recommended range [0, 10000]`);
  }

  // optional string paths
  for (const field of ["client", "clientBundle", "clientStyles", "server", "bridge", "configSchema"] as const) {
    if (m[field] !== undefined && typeof m[field] !== "string") {
      throw new ManifestValidationError(pluginId, `manifest.${field} must be a string if provided`);
    }
  }

  // requires: optional declarative requirements (see change: add-plugin-activation-ui).
  let requires: PluginRequirements | undefined;
  if (m.requires !== undefined) {
    const out = validateRequires(pluginId, m.requires, "manifest.requires", true);
    if (Object.keys(out).length > 0) requires = out;
  }

  // platforms: optional supported-OS list. See change: add-platform-scoped-plugin-requirements.
  let platforms: PluginPlatform[] | undefined;
  if (m.platforms !== undefined) {
    if (!Array.isArray(m.platforms) || m.platforms.length === 0) {
      throw new ManifestValidationError(pluginId, "manifest.platforms must be a non-empty array if provided");
    }
    const seen = new Set<string>();
    for (let i = 0; i < m.platforms.length; i++) {
      const v = m.platforms[i];
      if (!isPluginPlatform(v)) {
        throw new ManifestValidationError(
          pluginId,
          `manifest.platforms[${i}] must be one of ${PLUGIN_PLATFORMS.join(", ")}`,
        );
      }
      if (seen.has(v)) {
        throw new ManifestValidationError(pluginId, `manifest.platforms contains duplicate entry "${v}"`);
      }
      seen.add(v);
    }
    platforms = [...(m.platforms as PluginPlatform[])];
  }

  // dependsOn: optional string array. Reject self-reference + duplicates +
  // non-string entries. Cycle detection is deferred to discovery (soft-fail).
  // See change: add-plugin-activation-ui (Layer 2).
  let dependsOn: string[] | undefined;
  if (m.dependsOn !== undefined) {
    if (!Array.isArray(m.dependsOn)) {
      throw new ManifestValidationError(pluginId, "manifest.dependsOn must be a string array if provided");
    }
    const seen = new Set<string>();
    const normalised: string[] = [];
    for (let i = 0; i < m.dependsOn.length; i++) {
      const v = m.dependsOn[i];
      if (typeof v !== "string" || v.trim() === "") {
        throw new ManifestValidationError(
          pluginId,
          `manifest.dependsOn[${i}] must be a non-empty string`,
        );
      }
      if (v === pluginId) {
        throw new ManifestValidationError(
          pluginId,
          `manifest.dependsOn contains self-reference "${pluginId}"`,
        );
      }
      if (seen.has(v)) {
        throw new ManifestValidationError(
          pluginId,
          `manifest.dependsOn contains duplicate entry "${v}"`,
        );
      }
      seen.add(v);
      normalised.push(v);
    }
    if (normalised.length > 0) dependsOn = normalised;
  }

  // defaultEnabled: optional boolean. When false the plugin ships disabled
  // (fresh install / no config entry). See change: add-browser-relay (GAP B).
  if (m.defaultEnabled !== undefined && typeof m.defaultEnabled !== "boolean") {
    throw new ManifestValidationError(pluginId, "manifest.defaultEnabled must be a boolean if provided");
  }

  // claims: required array
  if (!Array.isArray(m.claims)) {
    throw new ManifestValidationError(pluginId, "manifest.claims must be an array");
  }

  // Declared before the claims: a claim's `displayCategory` is checked against them.
  const toolCallCategories = normalizeToolCallCategories(m.toolCallCategories, pluginId);
  const ownCategories = new Set(toolCallCategories.map((cat) => cat.id));
  const claims: PluginClaim[] = m.claims.map((c, i) => validateClaim(c, pluginId, i, ownCategories));

  // Check for duplicate (slot, toolName) or (slot, command) pairs within one plugin
  const toolRendererNames = new Set<string>();
  const commandRoutes = new Set<string>();
  const customEntryTypes = new Set<string>();
  const paneTabPrefixes = new Set<string>();
  const fileHandlerIds = new Set<string>();
  let folderSettingsPageSeen = false;
  for (const claim of claims) {
    if (claim.slot === "folder-settings-page") {
      if (folderSettingsPageSeen) {
        throw new ManifestValidationError(
          pluginId,
          `duplicate folder-settings-page claim "${claim.label}": a plugin may declare at most one folder-settings-page claim`,
        );
      }
      folderSettingsPageSeen = true;
    }
    if (claim.slot === "editor-pane-file-handler" && claim.id) {
      if (fileHandlerIds.has(claim.id)) {
        throw new ManifestValidationError(
          pluginId,
          `duplicate editor-pane-file-handler claim for id "${claim.id}"`,
        );
      }
      fileHandlerIds.add(claim.id);
    }
    if (claim.slot === "editor-pane-tab" && claim.pathPrefix) {
      if (paneTabPrefixes.has(claim.pathPrefix)) {
        throw new ManifestValidationError(
          pluginId,
          `duplicate editor-pane-tab claim for pathPrefix "${claim.pathPrefix}"`,
        );
      }
      paneTabPrefixes.add(claim.pathPrefix);
    }
    if (claim.slot === "custom-entry-renderer" && claim.customType) {
      if (customEntryTypes.has(claim.customType)) {
        throw new ManifestValidationError(
          pluginId,
          `duplicate custom-entry-renderer claim for customType "${claim.customType}"`,
        );
      }
      customEntryTypes.add(claim.customType);
    }
    if (claim.slot === "tool-renderer" && claim.toolName) {
      if (toolRendererNames.has(claim.toolName)) {
        throw new ManifestValidationError(
          pluginId,
          `duplicate tool-renderer claim for toolName "${claim.toolName}"`,
        );
      }
      toolRendererNames.add(claim.toolName);
    }
    if (claim.slot === "command-route" && claim.command) {
      if (commandRoutes.has(claim.command)) {
        throw new ManifestValidationError(
          pluginId,
          `duplicate command-route claim for command "${claim.command}"`,
        );
      }
      commandRoutes.add(claim.command);
    }
  }

  // shell-overlay-route: detect duplicate path within a plugin.
  // See change: fix-flows-plugin-polish (path-as-first-class-claim-field).
  {
    const overlayPaths = new Set<string>();
    for (const claim of claims) {
      if (claim.slot !== "shell-overlay-route") continue;
      const p = claim.path ?? null;
      if (!p) continue;
      if (overlayPaths.has(p)) {
        throw new ManifestValidationError(
          pluginId,
          `duplicate shell-overlay-route claim for path "${p}"`,
        );
      }
      overlayPaths.add(p);
    }
  }

  // vaultBindings: optional list of env-style names. See change: add-credential-vault (D4).
  let vaultBindings: string[] | undefined;
  if (m.vaultBindings !== undefined) {
    if (
      !Array.isArray(m.vaultBindings) ||
      !m.vaultBindings.every((n) => typeof n === "string" && /^[A-Z_][A-Z0-9_]*$/.test(n))
    ) {
      throw new ManifestValidationError(pluginId, "manifest.vaultBindings must be an array of env-style names (^[A-Z_][A-Z0-9_]*$)");
    }
    vaultBindings = [...(m.vaultBindings as string[])];
  }

  const projectTypes = m.projectTypes !== undefined ? validateProjectTypes(m.projectTypes, pluginId) : undefined;

  // eventTypes: exact names or `prefix_*`. See change: decouple-plugins-from-core (D5).
  let eventTypes: string[] | undefined;
  if (m.eventTypes !== undefined) {
    if (
      !Array.isArray(m.eventTypes) ||
      !m.eventTypes.every((t) => typeof t === "string" && isValidEventTypePattern(t))
    ) {
      throw new ManifestValidationError(
        pluginId,
        'manifest.eventTypes must be an array of exact event names or "prefix_*" patterns',
      );
    }
    eventTypes = [...(m.eventTypes as string[])];
  }

  const emits = m.emits !== undefined ? validateEmits(m.emits, pluginId) : undefined;
  const consumesServicePrefix =
    m.consumesServicePrefix !== undefined ? validateServicePrefix(m.consumesServicePrefix, pluginId) : undefined;
  // Lenient: a malformed value contributes nothing, never a load failure (G6).
  // See change: update-flows-plugin (D3).
  const replayEntryTypes = normalizeReplayEntryTypes(m.replayEntryTypes);
  // Core-reserved `dashboard.*` entry types (the side thread's `dashboard.btw`)
  // belong to core: a plugin may not own, replay or hide them — rejected, not
  // dropped, so the author sees it. Checked on the raw value so a malformed
  // sibling cannot mask it. See change: add-btw-side-thread (D3).
  if (Array.isArray(m.replayEntryTypes)) {
    const reserved = (m.replayEntryTypes as unknown[]).find((t) => typeof t === "string" && t.startsWith(CORE_RESERVED_ENTRY_PREFIX));
    if (reserved !== undefined) {
      throw new ManifestValidationError(
        pluginId,
        `manifest.replayEntryTypes: "${String(reserved)}" is a core-reserved entry type (dashboard.*) and cannot be declared by a plugin`,
      );
    }
  }

  // Lenient: structural normalisation only; pattern length / compile are
  // enforced where groups merge. See change: externalize-flows-and-subagents (D4).
  const eventGroups = normalizeEventGroups(m.eventGroups);
  // Lenient + warn: rejected rows contribute nothing, the plugin still loads.
  // See change: externalize-flows-and-subagents (D10).
  const routeTiers = normalizeRouteTiers(m.routeTiers, pluginId);
  const mcpDenylist = normalizeMcpDenylist(m.mcpDenylist, pluginId);
  const mcpTools = normalizeMcpTools(m.mcpTools, pluginId);
  const cardSections = normalizeCardSections(m.cardSections, pluginId);
  const searchEntries = normalizeSearchEntries(m.searchEntries, pluginId);

  // hostApi: `^MAJOR.MINOR[.PATCH]` or exact. See change: decouple-plugins-from-core (D7).
  if (m.hostApi !== undefined && !isValidHostApiRange(m.hostApi)) {
    throw new ManifestValidationError(
      pluginId,
      'manifest.hostApi must be a caret range "^MAJOR.MINOR[.PATCH]" or an exact "MAJOR.MINOR.PATCH" version',
    );
  }

  return {
    id: pluginId,
    displayName: m.displayName,
    priority,
    claims,
    ...(typeof m.client === "string" ? { client: m.client } : {}),
    ...(typeof m.clientBundle === "string" ? { clientBundle: m.clientBundle } : {}),
    ...(typeof m.clientStyles === "string" ? { clientStyles: m.clientStyles } : {}),
    ...(typeof m.server === "string" ? { server: m.server } : {}),
    ...(typeof m.bridge === "string" ? { bridge: m.bridge } : {}),
    ...(typeof m.configSchema === "string" ? { configSchema: m.configSchema } : {}),
    ...(m.defaultEnabled === true || m.defaultEnabled === false ? { defaultEnabled: m.defaultEnabled } : {}),
    ...(typeof m.i18nCatalog === "string" ? { i18nCatalog: m.i18nCatalog } : {}),
    ...(m.fixture === true ? { fixture: true } : {}),
    ...(requires ? { requires } : {}),
    ...(platforms ? { platforms } : {}),
    ...(dependsOn ? { dependsOn } : {}),
    ...(vaultBindings ? { vaultBindings } : {}),

    ...(projectTypes ? { projectTypes } : {}),
    ...(eventTypes ? { eventTypes } : {}),
    ...(emits ? { emits } : {}),
    ...(consumesServicePrefix ? { consumesServicePrefix } : {}),
    ...(replayEntryTypes.length > 0 ? { replayEntryTypes } : {}),
    ...(eventGroups.length > 0 ? { eventGroups } : {}),
    ...(routeTiers.length > 0 ? { routeTiers } : {}),
    ...(mcpDenylist.length > 0 ? { mcpDenylist } : {}),
    ...(mcpTools.length > 0 ? { mcpTools } : {}),
    ...(cardSections.length > 0 ? { cardSections } : {}),
    ...(searchEntries.length > 0 ? { searchEntries } : {}),
    ...(toolCallCategories.length > 0 ? { toolCallCategories } : {}),
    ...(typeof m.hostApi === "string" ? { hostApi: m.hostApi } : {}),
  };
}

/**
 * `eventGroups`: keep entries with a string `id` and `pattern` (label falls back
 * to the id, `default` to visible); everything else is dropped without throwing.
 */
function normalizeEventGroups(value: unknown): PluginEventGroup[] {
  if (!Array.isArray(value)) return [];
  const out: PluginEventGroup[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const g = raw as Record<string, unknown>;
    if (typeof g.id !== "string" || g.id === "" || typeof g.pattern !== "string") continue;
    out.push({
      id: g.id,
      label: typeof g.label === "string" && g.label !== "" ? g.label : g.id,
      pattern: g.pattern,
      default: g.default !== false,
    });
  }
  return out;
}

/**
 * `routeTiers`: rows `{method, path, tier}` under the plugin's own
 * `/api/plugins/<id>/` prefix. A foreign-prefix, malformed or unknown-tier row is
 * dropped with a warning naming the plugin and path; siblings stay.
 */
function normalizeRouteTiers(value: unknown, pluginId: string): PluginRouteTier[] {
  if (!Array.isArray(value)) return [];
  const out: PluginRouteTier[] = [];
  for (const raw of value) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const entry = { method: typeof r.method === "string" ? r.method.toUpperCase() : "", path: r.path, tier: r.tier } as RouteTierEntry;
    const ok =
      isUnderPluginPrefix(pluginId, entry.path, { allowRoot: true }) &&
      ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(entry.method) &&
      (entry.tier === "observe" || entry.tier === "control" || entry.tier === "operate");
    if (!ok) {
      console.warn(`[plugin:${pluginId}] routeTiers row ignored (${entry.method} ${String(r.path)}): path must be under /api/plugins/${pluginId}/ with a known method and tier`);
      continue;
    }
    out.push({ method: entry.method, path: entry.path, tier: entry.tier });
  }
  return out;
}

/** `mcpDenylist`: `{pattern, reason}` rows under the plugin's own prefix with a non-empty reason; others dropped with a warning. */
function normalizeMcpDenylist(value: unknown, pluginId: string): PluginMcpDenylistEntry[] {
  if (!Array.isArray(value)) return [];
  const out: PluginMcpDenylistEntry[] = [];
  for (const raw of value) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const reason = typeof r.reason === "string" ? r.reason.trim() : "";
    if (!isUnderPluginPrefix(pluginId, r.pattern, { allowBare: true }) || reason === "") {
      console.warn(`[plugin:${pluginId}] mcpDenylist entry ignored (${String(r.pattern)}): pattern must be under /api/plugins/${pluginId}/ and reason non-empty`);
      continue;
    }
    out.push({ pattern: r.pattern, reason });
  }
  return out;
}

const MCP_TOOL_NAME_RE = /^[a-z][a-z0-9_]{2,63}$/;

/**
 * `mcpTools`: REST tools bound to the plugin's OWN `/api/plugins/<id>/` prefix (known method,
 * `[a-z][a-z0-9_]{2,63}` name, non-empty description, unique name). Anything else is dropped with
 * a warning naming the plugin; siblings stay. Annotations default to non-read-only, non-destructive.
 * See change: externalize-flows-and-subagents (task 7.11b).
 */
function normalizeMcpTools(value: unknown, pluginId: string): PluginMcpTool[] {
  if (!Array.isArray(value)) return [];
  const out: PluginMcpTool[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const method = typeof r.method === "string" ? r.method.toUpperCase() : "";
    const name = typeof r.name === "string" ? r.name : "";
    const description = typeof r.description === "string" ? r.description.trim() : "";
    const ann = (r.annotations && typeof r.annotations === "object" ? r.annotations : {}) as Record<string, unknown>;
    const ok =
      MCP_TOOL_NAME_RE.test(name) &&
      !seen.has(name) &&
      description !== "" &&
      ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method) &&
      isUnderPluginPrefix(pluginId, r.path);
    if (!ok) {
      console.warn(`[plugin:${pluginId}] mcpTools entry ignored (${name || "?"} ${method} ${String(r.path)}): needs a unique snake_case name, a description, a known method and a path under /api/plugins/${pluginId}/`);
      continue;
    }
    seen.add(name);
    out.push({
      name,
      description,
      method: method as PluginMcpTool["method"],
      path: r.path as string,
      annotations: { readOnlyHint: ann.readOnlyHint === true, destructiveHint: ann.destructiveHint === true },
    });
  }
  return out;
}

/** Section ids owned by the shell's per-plugin / directory / effect families, never declarable. */
const RESERVED_SECTION_PREFIXES = ["badge-", "actionbar-", "pill-", "folder-", "fx-"] as const;

/**
 * `cardSections`: `{id, label, slot}`; the id must be a valid, non-core,
 * non-reserved section id and `slot` a known slot. Others dropped with a warning.
 */
function normalizeCardSections(value: unknown, pluginId: string): PluginCardSection[] {
  if (!Array.isArray(value)) return [];
  const out: PluginCardSection[] = [];
  for (const raw of value) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const id = r.id;
    const ok =
      isValidSectionId(id) &&
      !(CARD_SECTION_IDS as readonly string[]).includes(id) &&
      !RESERVED_SECTION_PREFIXES.some((p) => id.startsWith(p)) &&
      typeof r.slot === "string" &&
      isKnownSlotId(r.slot);
    if (!ok) {
      console.warn(`[plugin:${pluginId}] cardSections entry ignored (${String(id)}): needs a valid non-core id and a known slot`);
      continue;
    }
    out.push({ id: id as string, label: typeof r.label === "string" && r.label !== "" ? r.label : (id as string), slot: r.slot as string });
  }
  return out;
}

export const SEARCH_ENTRIES_MAX = 50;
export const SEARCH_LABEL_MAX = 80;
export const SEARCH_KEYWORDS_MAX = 10;
export const SEARCH_KEYWORD_MAX = 40;
const SEARCH_CONFIG_KEY_RE = /^[A-Za-z0-9_.-]{1,100}$/;

/**
 * `searchEntries`: `{label, configKey?, keywords?}` for the settings search.
 * Drop-don't-throw: a bad entry / key / keyword is dropped with a warning naming
 * the plugin; the plugin always loads. Values are never echoed into a selector.
 * See change: settings-hotfix (D2).
 */
function normalizeSearchEntries(value: unknown, pluginId: string): PluginSearchEntry[] {
  if (value === undefined) return [];
  const warnDrop = (why: string) => console.warn(`[plugin:${pluginId}] searchEntries ${why}`);
  if (!Array.isArray(value)) {
    warnDrop("ignored: must be a list");
    return [];
  }
  if (value.length > SEARCH_ENTRIES_MAX) warnDrop(`has more than ${SEARCH_ENTRIES_MAX} entries; extra entries dropped`);
  const out: PluginSearchEntry[] = [];
  for (const raw of value.slice(0, SEARCH_ENTRIES_MAX)) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const label = r.label;
    if (typeof label !== "string" || label.length < 1 || label.length > SEARCH_LABEL_MAX) {
      warnDrop(`entry dropped: label must be a string of 1-${SEARCH_LABEL_MAX} characters`);
      continue;
    }
    const entry: PluginSearchEntry = { label };
    if (r.configKey !== undefined) {
      if (typeof r.configKey === "string" && SEARCH_CONFIG_KEY_RE.test(r.configKey)) entry.configKey = r.configKey;
      else warnDrop(`entry "${label}": configKey dropped (must match [A-Za-z0-9_.-]{1,100})`);
    }
    if (r.keywords !== undefined) {
      if (!Array.isArray(r.keywords)) {
        warnDrop(`entry "${label}": keywords dropped (must be a list)`);
      } else {
        if (r.keywords.length > SEARCH_KEYWORDS_MAX) warnDrop(`entry "${label}": more than ${SEARCH_KEYWORDS_MAX} keywords; extras dropped`);
        const kws: string[] = [];
        for (const k of r.keywords.slice(0, SEARCH_KEYWORDS_MAX)) {
          if (typeof k === "string" && k.length >= 1 && k.length <= SEARCH_KEYWORD_MAX) kws.push(k);
          else warnDrop(`entry "${label}": keyword dropped (must be a string of 1-${SEARCH_KEYWORD_MAX} characters)`);
        }
        if (kws.length > 0) entry.keywords = kws;
      }
    }
    out.push(entry);
  }
  return out;
}

/** `toolCallCategories`: `{id, label, default}`; core ids and malformed ids refused with a warning. */
function normalizeToolCallCategories(value: unknown, pluginId: string): PluginToolCallCategory[] {
  if (!Array.isArray(value)) return [];
  const out: PluginToolCallCategory[] = [];
  for (const raw of value) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const id = r.id;
    if (typeof id !== "string" || !TOOL_CALL_CATEGORY_ID_RE.test(id) || (CORE_TOOL_CALL_CATEGORIES as readonly string[]).includes(id)) {
      console.warn(`[plugin:${pluginId}] toolCallCategories entry ignored (${String(id)}): id must match [a-z][a-z0-9-]{0,31} and not be a core category`);
      continue;
    }
    out.push({ id, label: typeof r.label === "string" && r.label !== "" ? r.label : id, default: r.default !== false });
  }
  return out;
}

/** Max length of a manifest `consumesServicePrefix`. */
export const MAX_SERVICE_PREFIX_LENGTH = 128;

/**
 * `consumesServicePrefix`: a dotted service-key namespace ending in `.`
 * (letters, digits, `-`, `_`, `.`; no whitespace). Rejects anything else.
 * See change: decouple-automation-plugin-core-hooks.
 */
function validateServicePrefix(value: unknown, pluginId: string): string {
  if (
    typeof value !== "string" ||
    value.length < 2 ||
    value.length > MAX_SERVICE_PREFIX_LENGTH ||
    !/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.$/.test(value)
  ) {
    throw new ManifestValidationError(
      pluginId,
      `manifest.consumesServicePrefix must be a dotted namespace ending in "." (<= ${MAX_SERVICE_PREFIX_LENGTH} chars)`,
    );
  }
  return value;
}

/** Max entries in a manifest `emits` list. */
export const MAX_EMITS_ENTRIES = 64;
/** Max length of one `emits` entry. */
export const MAX_EMITS_ENTRY_LENGTH = 128;

/**
 * `emits`: static list of exact event names the plugin may emit into sessions.
 * Rejects non-lists, empty / whitespace-bearing entries, reserved host
 * prefixes (case-insensitive) and over-size lists (<= 64 entries, <= 128 chars).
 * See change: harden-git-terminal-plugin-boundaries (D16).
 */
function validateEmits(value: unknown, pluginId: string): string[] {
  const fail = (why: string): never => {
    throw new ManifestValidationError(pluginId, `manifest.emits ${why}`);
  };
  if (!Array.isArray(value)) return fail("must be an array of event names");
  if (value.length > MAX_EMITS_ENTRIES) return fail(`must have at most ${MAX_EMITS_ENTRIES} entries`);
  for (const t of value) {
    if (typeof t !== "string" || t.length === 0) return fail("entries must be non-empty strings");
    if (t.length > MAX_EMITS_ENTRY_LENGTH) return fail(`entries must be at most ${MAX_EMITS_ENTRY_LENGTH} characters`);
    if (/\s/.test(t)) return fail("entries must not contain whitespace");
    const lower = t.toLowerCase();
    const prefix = RESERVED_EVENT_PREFIXES.find((p) => lower.startsWith(p));
    if (prefix) return fail(`entry "${t.slice(0, 40)}" uses the reserved prefix "${prefix}"`);
  }
  return [...(value as string[])];
}
