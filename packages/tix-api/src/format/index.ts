/** `@blackbelt-technology/tix-api`: the pure format core of a git-native `tickets/` tree. No file system, no network. */

export type { Condition, FolderState, SearchWeightRule } from "./conditions.js";
export { evaluateCondition, searchWeight } from "./conditions.js";
export type { Role, TicketConfig } from "./config.js";
export { keyRoles, stateRank } from "./config.js";
export type { Derived, DeriveOptions, FolderFiles } from "./derive.js";
export { derive, readFolderState, regenerate } from "./derive.js";
export type { EventOp, Fold, ParsedEvents, RelationLink, TicketEvent } from "./events.js";
export { fold, parseEvents } from "./events.js";
export type { FmEntry, FmScalar, FmValue, Frontmatter, ParsedFrontmatter } from "./frontmatter.js";
export { emitFrontmatter, parseFrontmatter } from "./frontmatter.js";
export { compareIds, compareKeys, compareStrings, sanitizeFileName, slug } from "./helpers.js";
export type { Diagnostic, RuleId, Severity } from "./rules.js";
export { RULES } from "./rules.js";
export type { Kind } from "./schemas.js";
export { compileRepoSchema, getSchema } from "./schemas.js";
export type { EntryType, ReadAdapter, TreeRef } from "./source.js";
export { demoteHeadings } from "./text.js";
export { matchThemes } from "./themes.js";
export type { CheckTreeOptions } from "./tree.js";
export { checkTree } from "./tree.js";
