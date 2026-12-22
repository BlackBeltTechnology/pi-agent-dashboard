/** The one condition evaluator, shared by `search_weights` and the ticket filters (spec "Condition evaluator"). */

import { nfc } from "./helpers.js";
import { isObject } from "./schemas.js";
import { isCalendarDate } from "./shapes.js";

/** `ticket.md` frontmatter over `relations.md` keys; empty scalars are `""`. */
export type FolderState = Record<string, unknown>;

/** `{<field>: v | {in} | {gte} | {lte} | {exists}}`; several fields must all hold. */
export type Condition = Record<string, unknown>;

export interface SearchWeightRule {
  when: Condition;
  factor: number;
}

export const OPERATORS = ["in", "gte", "lte", "exists"] as const;

const isEmpty = (v: unknown): boolean => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
const text = (v: unknown): string => nfc(String(v)).trim().toLowerCase();

function equals(actual: unknown, wanted: unknown): boolean {
  if (isEmpty(actual) || isEmpty(wanted) || typeof wanted === "object") return false;
  if (typeof actual === "number") return text(wanted) !== "" && Number(wanted) === actual;
  return text(actual) === text(wanted);
}

/** Order of two values of one kind, numbers or dates; `undefined` when they are not comparable. */
function order(actual: unknown, bound: unknown): number | undefined {
  if (typeof actual === "number") {
    const n = typeof bound === "boolean" || isEmpty(bound) ? Number.NaN : Number(bound);
    return Number.isNaN(n) ? undefined : actual - n;
  }
  if (typeof actual !== "string" || typeof bound !== "string") return undefined;
  if (!isCalendarDate(actual) || !isCalendarDate(bound.trim())) return undefined;
  return actual < bound.trim() ? -1 : actual > bound.trim() ? 1 : 0;
}

function holds(actual: unknown, condition: unknown): boolean {
  const values = Array.isArray(actual) ? actual : [actual];
  if (!isObject(condition)) return values.some((v) => equals(v, condition));
  const [operator, ...others] = Object.keys(condition);
  if (others.length > 0) return false;
  const operand = condition[operator];
  switch (operator) {
    case "in":
      return Array.isArray(operand) && operand.some((wanted) => values.some((v) => equals(v, wanted)));
    case "gte":
      return values.some((v) => (order(v, operand) ?? -1) >= 0);
    case "lte":
      return values.some((v) => (order(v, operand) ?? 1) <= 0);
    case "exists":
      return typeof operand === "boolean" && !isEmpty(actual) === operand;
    default:
      return false;
  }
}

/** Do all conditions hold for a folder state? An ill-formed or empty condition holds for nothing. Never throws. */
export function evaluateCondition(state: FolderState, condition: Condition): boolean {
  const fields = isObject(condition) ? Object.entries(condition) : [];
  return (
    fields.length > 0 && fields.every(([field, wanted]) => holds(Object.hasOwn(state, field) ? state[field] : undefined, wanted))
  );
}

/** Factor of the first matching rule, else 1. */
export function searchWeight(state: FolderState, rules: readonly SearchWeightRule[]): number {
  return rules.find((rule) => evaluateCondition(state, rule.when))?.factor ?? 1;
}
