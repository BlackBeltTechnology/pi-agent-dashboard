/**
 * The diagnostic rule catalogue: every `rule` the format core emits. Mirrors `schemas/rules.json`
 * (which also says when each rule fires); `tree-check.test.ts` keeps the two and the spec table equal.
 */
export const RULES = Object.freeze([
  "read-failed",
  "symlink",
  "size-limit",
  "conflict-marker",
  "layout-missing-entry",
  "layout-unexpected-file",
  "schema-file-missing",
  "meta-schema",
  "schema-unbound",
  "schema-unknown-key",
  "schema-missing-key",
  "schema-value",
  "key-order",
  "frontmatter-missing",
  "frontmatter-parse",
  "yaml-profile",
  "key-invalid",
  "key-mismatch",
  "id-invalid",
  "id-duplicate",
  "import-not-allowed",
  "src-move-not-imported",
  "create-in-base-folder",
  "src-in-base-folder",
  "base-folder-removed",
  "event-parse",
  "event-line-end",
  "event-schema",
  "event-before-create",
  "create-duplicate",
  "create-status",
  "event-id-collision",
  "base-event-changed",
  "base-event-missing",
  "move-from-stale",
  "name-retired",
  "name-former",
  "name-former-duplicate",
  "key-role-unbound",
  "key-role-invalid",
  "name-unknown",
  "derived-mismatch",
  "relation-asymmetric",
  "relation-self",
  "relation-target-missing",
  "url-invalid",
  "change-path-invalid",
  "change-path-missing",
  "config-reserved-relation",
  "name-reused",
  "name-former-claimed",
  "config-name-removed",
  "config-edit-dependent",
  "workflow-ref",
  "workflow-label",
  "theme-pattern",
  "condition-shape",
  "search-weight-factor",
  "person-email",
  "person-unknown",
  "module-unknown",
  "theme-unconfigured",
  "comment-heading-invalid",
  "comment-order",
  "comment-changed",
  "attachment-row",
  "attachment-location",
  "attachment-file-missing",
  "attachment-orphan",
  "attachment-pointer-mismatch",
  "attachment-not-verified",
  "attachment-overwritten",
] as const);

export type RuleId = (typeof RULES)[number];
export type Severity = "error" | "warning";

/** Rules that are warnings. Two more (`create-status`, `relation-target-missing`) are either. */
const WARNINGS: ReadonlySet<RuleId> = new Set<RuleId>([
  "change-path-missing",
  "person-unknown",
  "module-unknown",
  "theme-unconfigured",
  "attachment-not-verified",
] as const);

export interface Diagnostic {
  severity: Severity;
  /** Repo-relative path, `/`-separated. Folder-level API calls (`derive`, …) use the file name only. */
  file: string;
  /** 1-based file line. */
  line?: number;
  eventId?: string;
  relatedLines?: number[];
  rule: RuleId;
  message: string;
}

/** At most this many diagnostics are reported per file: enough to act on, and bounded for a hostile file. */
export const MAX_FILE_DIAGNOSTICS = 1000;

export function diag(
  rule: RuleId,
  file: string,
  message: string,
  extra: Partial<Pick<Diagnostic, "severity" | "line" | "eventId" | "relatedLines">> = {},
): Diagnostic {
  return { severity: WARNINGS.has(rule) ? "warning" : "error", file, rule, message, ...extra };
}
