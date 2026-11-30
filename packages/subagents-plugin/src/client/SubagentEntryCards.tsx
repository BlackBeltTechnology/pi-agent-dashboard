/**
 * The plugin's `custom-entry-renderer` claims for the producer's chat entries
 * (pi-dashboard-subagents 0.8.x):
 *   - `subagents:mail` → `SubagentMailCard`: "Background subagent updates · N events", then one
 *     `BackgroundAgentRow` per event parsed from the producer's `render()` lines.
 *   - `subagents:run`  → `SubagentRunCard`: one `BackgroundAgentRow` for the run end.
 *
 * The body is producer/model-influenced text (untrusted): parsed with anchored line regexes
 * only and rendered as React text nodes — no markdown, no HTML, no links built from it.
 * `→ …` hint lines and the "answer all at once" line are addressed to the model and dropped.
 * A body that does not parse renders verbatim, preformatted, in the same chrome.
 *
 * See change: background-subagent-ux (D6).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { CustomEntryRendererProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { mdiBellOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import type { SubagentState } from "../subagent-types.js";
import { BackgroundAgentRow, type BackgroundAgentView, type BackgroundRowState, viewOfSubagent } from "./BackgroundAgentRow.js";
import { useSessionSubagents } from "./pluginState.js";
import type { PluginSubagentState } from "./sessionEventReducer.js";

/** One parsed mail event. */
interface MailEvent {
  bgId: string;
  state: Extract<BackgroundRowState, "asking" | "completed" | "stopped" | "failed">;
  text?: string;
  questionId?: string;
}

const BLOCKED_RE = /^⏸ (bg-[\w-]+) is BLOCKED\b/;
// Matched against the right-trimmed line; no adjacent overlapping quantifiers (linear time).
const QUESTION_RE = /^\s+([\w-]+): "(.*)"$/;
const OUTCOME_RE = /^([✓■✗]) (bg-[\w-]+) (\w+) \(run \d+(?:[^)\d][^)]*)?\): (.*)$/;
const OUTCOME_STATE: Record<string, MailEvent["state"]> = { "✓": "completed", "■": "stopped", "✗": "failed" };

/** Parse the producer's mail body into events (hint lines dropped). Empty = nothing parsed. */
function parseMailBody(body: string): MailEvent[] {
  const events: MailEvent[] = [];
  let pendingAsk: MailEvent | undefined;
  for (const raw of body.split("\n")) {
    const line = raw.trimEnd();
    const blocked = BLOCKED_RE.exec(line);
    if (blocked) {
      pendingAsk = { bgId: blocked[1], state: "asking" };
      events.push(pendingAsk);
      continue;
    }
    const q = pendingAsk ? QUESTION_RE.exec(line) : null;
    if (q && pendingAsk) {
      pendingAsk.questionId = q[1];
      pendingAsk.text = q[2];
      pendingAsk = undefined;
      continue;
    }
    const outcome = OUTCOME_RE.exec(line);
    if (outcome) {
      pendingAsk = undefined;
      events.push({ bgId: outcome[2], state: OUTCOME_STATE[outcome[1]], text: outcome[4] || undefined });
    }
    // Everything else (header, `→` hints, "answer all at once", blank) is dropped.
  }
  return events;
}

/** The plugin subagent whose `backgroundId` (or agent id) is `id`. */
function findSubagent(map: ReadonlyMap<string, SubagentState>, id: string | undefined): SubagentState | undefined {
  if (!id) return undefined;
  const direct = map.get(id);
  if (direct) return direct;
  for (const s of map.values()) if ((s as PluginSubagentState).backgroundId === id) return s;
  return undefined;
}

/** Row view for an event: identity from plugin state, state + line from the event. */
function eventView(sub: SubagentState | undefined, title: string, state: BackgroundRowState, latest: string | undefined): BackgroundAgentView {
  const base = sub ? viewOfSubagent(sub) : { title };
  return { ...base, state, latest, startedAt: undefined, stoppable: false };
}

const firstLine = (s: string | undefined): string | undefined => s?.trim().split("\n")[0]?.trim() || undefined;

function Plain({ body }: { body: string }) {
  return (
    <pre data-testid="subagent-entry-plain" className="whitespace-pre-wrap break-words text-xs text-[var(--text-secondary)]">
      {body}
    </pre>
  );
}

const LIST_CLASS = "grid gap-0.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5";

/** `subagents:mail`: the producer's update push, one row per event. */
export function SubagentMailCard({ body, sessionId }: CustomEntryRendererProps) {
  const t = useT();
  const subagents = useSessionSubagents(sessionId ?? "");
  const events = parseMailBody(body);
  const count = events.length;
  return (
    <div className="text-xs" data-testid="subagent-mail-card">
      <div className="flex items-center gap-1.5 px-1 pb-2 text-[var(--text-secondary)]">
        <Icon path={mdiBellOutline} size={0.6} aria-hidden="true" />
        <span className="font-medium text-[var(--text-primary)]">{t("mailHeader", undefined, "Background subagent updates")}</span>
        {count > 0 && (
          <span className="text-[var(--text-tertiary)]">
            {"· "}
            {count === 1 ? t("mailEventOne", { count }, "{count} event") : t("mailEvents", { count }, "{count} events")}
          </span>
        )}
      </div>
      {count === 0 ? (
        <Plain body={body} />
      ) : (
        <div className={LIST_CLASS} style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
          {events.map((e, i) => {
            const sub = findSubagent(subagents, e.bgId);
            return (
              <BackgroundAgentRow
                key={`${e.bgId}-${i}`}
                sessionId={sessionId}
                view={eventView(sub, e.bgId, e.state, e.state === "asking" ? e.text : firstLine(e.text))}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

const RUN_STATE: Record<string, BackgroundRowState> = {
  completed: "completed",
  idle: "completed",
  stopped: "stopped",
  failed: "failed",
  error: "failed",
  aborted: "failed",
};

/** `subagents:run`: one run end (`{ id, agentId, run, status?, result }`). */
export function SubagentRunCard({ body, sessionId }: CustomEntryRendererProps) {
  const subagents = useSessionSubagents(sessionId ?? "");
  let data: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  } catch {
    data = undefined;
  }
  const result = typeof data?.result === "string" ? data.result : undefined;
  const statusState = typeof data?.status === "string" && Object.hasOwn(RUN_STATE, data.status) ? RUN_STATE[data.status] : undefined;
  const state = statusState ?? (data?.status === undefined && result ? "completed" : undefined);
  if (!data || !state) return <Plain body={body} />;
  const bgId = typeof data.id === "string" ? data.id : undefined;
  const agentId = typeof data.agentId === "string" ? data.agentId : undefined;
  const sub = findSubagent(subagents, agentId) ?? findSubagent(subagents, bgId);
  return (
    <div className={LIST_CLASS} data-testid="subagent-run-card">
      <BackgroundAgentRow
        sessionId={sessionId}
        view={eventView(sub, bgId ?? agentId ?? "subagent", state, state === "stopped" ? undefined : firstLine(result))}
      />
    </div>
  );
}
