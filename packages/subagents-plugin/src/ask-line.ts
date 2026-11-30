/**
 * The producer's one-line ask form (pi-dashboard-subagents 0.8.x `askLineOf`), shared by the
 * bridge snapshot mapping and the AgentControl renderer. Pure; no runtime imports.
 * See change: background-subagent-ux (D3).
 */

/**
 * Parse the producer's ask line `⏸asking q3 "…" (12s) → AgentControl(reply …)`: the id from
 * the leading `⏸asking <qid>`, the question from the first `"` to the last `" (`, the `→`
 * hint dropped. A partial parse keeps what parsed; nothing parsed is still asking.
 */
export function parseAskLine(raw: unknown): { questionId?: string; question?: string } {
  if (typeof raw !== "string") return {};
  // The `→ …` hint follows the closing `" (…)`, so slicing between the quotes drops it.
  const line = raw.trim();
  const out: { questionId?: string; question?: string } = {};
  const idMatch = /^\s*⏸\s*asking\s+([^\s"]+)/.exec(line);
  if (idMatch) out.questionId = idMatch[1];
  const open = line.indexOf('"');
  const close = line.lastIndexOf('" (');
  if (idMatch && open !== -1 && close > open) out.question = line.slice(open + 1, close);
  return out;
}
