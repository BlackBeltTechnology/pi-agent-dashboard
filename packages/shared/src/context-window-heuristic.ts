/**
 * Last-resort context-window guess from a model id.
 *
 * Only used when neither the bridge (pi's real value) nor the server model
 * registry knows the window. Rules are applied to the **id part** of a
 * `provider/id` string (text after the first `/`), so a provider name can
 * never trigger a model rule and a bare id matches like a prefixed one.
 *
 * See change: authoritative-context-window (design D8).
 */
export const DEFAULT_CONTEXT_WINDOW = 200_000;

export function inferContextWindow(model?: string): number {
  if (!model) return DEFAULT_CONTEXT_WINDOW;
  const slash = model.indexOf("/");
  const id = (slash >= 0 ? model.slice(slash + 1) : model).toLowerCase();
  if (id.includes("claude")) return 200_000;
  if (id.includes("gpt-4")) return 128_000; // covers gpt-4o
  if (id.includes("o1") || id.includes("o3") || id.includes("o4")) return 200_000;
  if (id.includes("gemini")) return 1_000_000;
  if (id.includes("deepseek")) return 128_000;
  return DEFAULT_CONTEXT_WINDOW;
}
