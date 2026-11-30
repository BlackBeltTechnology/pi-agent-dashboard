/**
 * Secret-shaped text patterns shared by every scrub / screen.
 *
 * Moved verbatim out of `packages/memory-eval/src/scrub.ts` (private package)
 * so `packages/sim-extension` can screen records with the same rules. Sources,
 * flags and replacements are a contract: memory-eval hashes them into its judge
 * cache key (`scrubRulesFingerprint`). Edit with care.
 *
 * Descriptors, not RegExp instances: a `/g` RegExp is stateful (`lastIndex`),
 * so every consumer builds its own with `secretRegExp`.
 * See change: add-self-improvement-memory (design D8).
 */
export interface SecretPattern {
  kind: string;
  source: string;
  flags: string;
  /** Replacement; `$n` refer to capture groups. */
  replace: string;
}

/** Variable / key names that hold a secret (`OPENAI_API_KEY`, `db.password`). */
export const SECRET_NAME = String.raw`[A-Za-z0-9_.-]*(?:KEY|TOKEN|SECRET|PASS(?:WORD|WD)?(?![A-Za-z])|AUTH(?!OR)|CREDENTIAL)[A-Za-z0-9_.-]*`;

/** Token-shaped secrets: a match is a secret on its own. */
export const TOKEN_SECRET_PATTERNS: readonly SecretPattern[] = [
  { kind: "private-key", source: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/.source, flags: "g", replace: "[REDACTED:private-key]" },
  { kind: "auth-header", source: /(Authorization["']?\s*:\s*["']?(?:Bearer|Basic)\s+)["']?[^\s"']+["']?/.source, flags: "gi", replace: "$1[REDACTED:auth-header]" },
  { kind: "jwt", source: /\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}/.source, flags: "g", replace: "[REDACTED:jwt]" },
  { kind: "sk-key", source: /\bsk-[A-Za-z0-9_-]{8,}/.source, flags: "g", replace: "[REDACTED:sk-key]" },
  { kind: "github-token", source: /\b(?:gh[pos]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/.source, flags: "g", replace: "[REDACTED:github-token]" },
  { kind: "gitlab-token", source: /\bglpat-[A-Za-z0-9_-]{16,}/.source, flags: "g", replace: "[REDACTED:gitlab-token]" },
  { kind: "slack-token", source: /\bxox[a-z]-[A-Za-z0-9-]{10,}/.source, flags: "g", replace: "[REDACTED:slack-token]" },
  { kind: "aws-key", source: /\bAKIA[0-9A-Z]{16}\b/.source, flags: "g", replace: "[REDACTED:aws-key]" },
  { kind: "url-userinfo", source: /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/.source, flags: "gi", replace: "$1[REDACTED:url-userinfo]@" },
];

/**
 * Value-capturing secrets: group 2 is the value. Their raw form also matches
 * prose ("tests pass: no"), so a screen should judge the captured value.
 */
export const VALUE_SECRET_PATTERNS: readonly SecretPattern[] = [
  { kind: "secret-flag", source: /(--(?:password|token|api-key|secret)(?:=|\s+))(?!\[REDACTED:)("[^"\n]*"|'[^'\n]*'|[^\s"']+)/.source, flags: "gi", replace: "$1[REDACTED:secret-flag]" },
  { kind: "secret-assignment", source: String.raw`(["']?${SECRET_NAME}["']?\s*[=:]\s*)(?!\[REDACTED:)("[^"\n]*"|'[^'\n]*'|[^\s,;]+)`, flags: "gi", replace: "$1[REDACTED:secret-assignment]" },
];

/** A fresh RegExp for one pattern (never share a `/g` instance). */
export function secretRegExp(pattern: SecretPattern): RegExp {
  return new RegExp(pattern.source, pattern.flags);
}
