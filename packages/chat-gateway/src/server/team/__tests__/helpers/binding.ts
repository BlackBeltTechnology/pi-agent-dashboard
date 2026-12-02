/**
 * `BindingContext` fixture shared by `authorize.test.ts` and `authorize.budget.test.ts`.
 * See change: migrate-budget-assertions (B-chatgw-01).
 */
import type { BindingContext } from "../../authorize.js";

export function binding(over: Partial<BindingContext> = {}): BindingContext {
  return {
    workspaceId: "ws_a",
    folders: ["/a"],
    principals: {},
    roles: {},
    ceiling: "operate",
    ...over,
  };
}
