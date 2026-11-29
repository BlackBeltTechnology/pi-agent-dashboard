/** Read-only text views shared by the `sim view` tool and `pi-sim view`. */
import { renderAttemptFull } from "./delivery.js";
import type { ProblemView } from "./problems.js";

const placeholder = (a: ProblemView["attempts"][number]): string =>
  `- ${a.attempt.id} ${a.attempt.at.slice(0, 10)} withheld: ${a.withheldReason ?? "withheld"}`;

/** Withheld attempts show only {id, date, reason}; withheld problems show no name. */
export function renderProblemDetail(p: ProblemView): string {
  const lines = [p.withheld ? `## (withheld problem) (${p.id})` : `## ${p.name} (${p.id})`];
  if (!p.withheld && p.description) lines.push(p.description);
  lines.push(`hit rate: ${p.hitRate === null ? "n/a" : `${Math.round(p.hitRate * 100)}%`}`);
  for (const a of p.attempts) lines.push(a.deliverable ? renderAttemptFull(a) : placeholder(a));
  return lines.join("\n");
}

export function renderList(scopeLabel: string, problems: readonly ProblemView[]): string {
  if (!problems.length) return `${scopeLabel}: no problems recorded.`;
  const lines = [`${scopeLabel}: ${problems.length} problem${problems.length === 1 ? "" : "s"}`];
  for (const p of problems) {
    const n = p.attempts.length;
    const rate = p.hitRate === null ? "n/a" : `${Math.round(p.hitRate * 100)}%`;
    lines.push(`- ${p.withheld ? "(withheld)" : p.name} (${p.id}): ${n} attempt${n === 1 ? "" : "s"}, hit rate ${rate}`);
  }
  return lines.join("\n");
}

export function renderView(
  scopeLabel: string,
  problems: readonly ProblemView[],
  opts: { id?: string; query?: string; unreadable?: number },
): string {
  const body = renderViewBody(scopeLabel, problems, opts);
  return opts.unreadable ? `${body}\n(${opts.unreadable} unreadable record file${opts.unreadable === 1 ? "" : "s"} skipped)` : body;
}

function renderViewBody(scopeLabel: string, problems: readonly ProblemView[], opts: { id?: string; query?: string }): string {
  if (opts.id) {
    const p = problems.find((x) => x.id === opts.id || x.attempts.some((a) => a.attempt.id === opts.id || a.attempt.problemId === opts.id));
    if (!p) return `${scopeLabel}: no problem or attempt ${opts.id}.`;
    if (opts.id.startsWith("a-")) {
      const a = p.attempts.find((x) => x.attempt.id === opts.id);
      if (a) return a.deliverable ? renderAttemptFull(a) : placeholder(a);
    }
    return renderProblemDetail(p);
  }
  if (opts.query) {
    const q = opts.query.toLowerCase();
    const hits = problems.filter(
      (p) =>
        !p.withheld &&
        ((p.name ?? "").toLowerCase().includes(q) ||
          p.attempts.some((a) => a.deliverable && `${a.attempt.what} ${a.attempt.rationale}`.toLowerCase().includes(q))),
    );
    return renderList(`${scopeLabel} matching "${opts.query}"`, hits);
  }
  return renderList(scopeLabel, problems);
}
