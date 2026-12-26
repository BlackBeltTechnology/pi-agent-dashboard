// PROPOSED SIM page (mock-only). One list of fixes grouped by what the user has to do, one readable
// story per fix (problem, cause, change, check), one primary action. Tokens only (ui-contract.md).
import { BTN, BTN_PRIMARY, CONTROL } from "@locate/settings-next.tsx";
import { SettingsNotice, SettingsStatusPill, type SettingsStatusTone } from "@rt/settings-fields.tsx";
import { SettingsOverflowMenu } from "@rt/settings-menu-parts.tsx";
import type { OutcomeResult, SimAttempt, SimDraft, SimPrediction, SimProblemDetail } from "@sim/shared/types.ts";
import { mdiArrowLeft, mdiChevronRight, mdiCogOutline, mdiEyeOffOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useId, useState } from "react";

export type Ring = (n: number, tip: string, el: ReactNode) => ReactNode;
const plain: Ring = (_n, _t, el) => el;

/** Record names are often slugs; show them as a sentence. */
export const humanName = (n: string) => {
  const s = /\s/.test(n) ? n : n.replace(/-/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const ANSWERS: { value: OutcomeResult; label: string }[] = [
  { value: "fixed", label: "It worked" },
  { value: "reduced", label: "Helped a bit" },
  { value: "missed", label: "Didn't work" },
  { value: "inconclusive", label: "Can't tell" },
];
const RESULT: Record<string, { label: string; tone: SettingsStatusTone }> = {
  fixed: { label: "Worked", tone: "success" },
  reduced: { label: "Helped a bit", tone: "info" },
  missed: { label: "Didn't work", tone: "error" },
  inconclusive: { label: "Can't tell", tone: "neutral" },
  pending: { label: "Not checked yet", tone: "neutral" },
};

export type Phase = "approve" | "waiting" | "done" | "undone" | "private";
export const phaseOf = (a: SimAttempt, isPrivate = false): Phase =>
  a.status === "reverted" ? "undone" : isPrivate ? "private" : !a.deliverable ? "approve" : a.status === "observed" ? "done" : "waiting";

function FixPill({ a, isPrivate }: { a: SimAttempt; isPrivate?: boolean }) {
  const phase = phaseOf(a, isPrivate);
  if (phase === "approve") return <SettingsStatusPill tone="warning">Needs approval</SettingsStatusPill>;
  if (phase === "private") return <SettingsStatusPill tone="neutral" icon={mdiEyeOffOutline}>Kept from agents</SettingsStatusPill>;
  if (phase === "undone") return <SettingsStatusPill tone="neutral">Undone</SettingsStatusPill>;
  const done = a.predictions.filter((p) => p.result !== "pending");
  if (phase === "waiting")
    return <SettingsStatusPill tone="neutral">{done.length ? `${done.length} of ${a.predictions.length} checked` : "Not checked yet"}</SettingsStatusPill>;
  const worst = ["missed", "inconclusive", "reduced", "fixed"].find((r) => done.some((p) => p.result === r)) ?? "fixed";
  return <SettingsStatusPill tone={RESULT[worst].tone}>{RESULT[worst].label}</SettingsStatusPill>;
}

// --- list -------------------------------------------------------------------------------------
const ROW = "focus-ring flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left hover:bg-[var(--bg-hover)]";

function FixRow({ p, selected, isPrivate, onSelect }: { p: SimProblemDetail; selected: boolean; isPrivate?: boolean; onSelect: () => void }) {
  const a = p.timeline[p.timeline.length - 1];
  return (
    <li>
      <button type="button" data-testid={`fix-row-${p.id}`} aria-current={selected ? "true" : undefined} onClick={onSelect}
        className={`${ROW} ${selected ? "md:bg-[var(--accent-soft)]" : ""}`}>
        <span className="min-w-0 flex-1">
          <span className={`line-clamp-2 break-words text-[13px] text-[var(--text-primary)] ${selected ? "font-semibold" : ""}`}>{humanName(p.name)}</span>
          <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <FixPill a={a} isPrivate={isPrivate} />
            <time dateTime={p.latestAt}>{day(p.latestAt)}</time>
            {p.attempts > 1 && <span>{p.attempts} tries</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section>
      <h3 className="px-2.5 text-[12px] font-semibold text-[var(--text-secondary)]">{title} ({count})</h3>
      <ul className="m-0 mt-1 grid list-none grid-cols-[minmax(0,1fr)] gap-0.5 p-0">{children}</ul>
    </section>
  );
}

// --- detail -----------------------------------------------------------------------------------
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-1">
      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</h3>
      <div className="text-sm leading-relaxed text-[var(--text-secondary)]">{children}</div>
    </section>
  );
}

/** Agent help on one check. Nothing starts without a click; the agent only suggests, the user decides. */
export type AgentStep = "confirm" | "checking" | "suggested" | "fixing";
export interface Suggestion { result: OutcomeResult; reason: string; next?: string; outdated?: boolean }

function Check({ p, n, approved, onAnswer, onUndo, agent, onAgent, suggestion }: {
  p: SimPrediction; n: string; /** An unapproved note never reaches an agent. */ approved: boolean; onAnswer: (r: OutcomeResult) => void; onUndo: () => void;
  agent?: AgentStep; onAgent: (s?: AgentStep) => void; suggestion: Suggestion;
}) {
  const [changing, setChanging] = useState(false);
  const label = useId();
  const failed = p.result === "missed";
  const asking = p.result === "pending" || p.result === "inconclusive" || changing;
  // Mock only: the agent session "finishes" after a moment.
  useEffect(() => {
    if (agent !== "checking") return;
    const t = setTimeout(() => onAgent("suggested"), 1500);
    return () => clearTimeout(t);
  }, [agent, onAgent]);
  const text = "text-[13px] text-[var(--text-primary)]";
  return (
    <li className="grid gap-3 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3" data-testid={`check-${n}`}>
      <div className="grid gap-2">
        <p className="text-[12px] text-[var(--text-secondary)]">{p.kind === "oracle" ? "This command should pass:" : "This error should stop appearing:"}</p>
        <code className="block max-h-24 overflow-auto whitespace-pre-wrap break-words rounded bg-[var(--bg-code)] px-2 py-1.5 text-[12px] text-[var(--text-primary)]" tabIndex={0}>{p.value}</code>
      </div>
      {agent === "confirm" ? (
        <div className="grid gap-2" data-testid={`agent-${n}-confirm`}>
          <p className={text}>This note wasn't saved on this computer. Read the command above before an agent runs it here.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_PRIMARY} data-testid={`agent-${n}-confirm-run`} onClick={() => onAgent("checking")}>Run this command</button>
            <button type="button" className={BTN} onClick={() => onAgent(undefined)}>Cancel</button>
          </div>
        </div>
      ) : agent === "checking" || agent === "fixing" ? (
        <div className="flex flex-wrap items-center gap-2" role="status" data-testid={`agent-${n}-running`}>
          <p className={`${text} min-w-0 flex-1 basis-64`}>{agent === "checking" ? "An agent is checking this. It was told not to change your files." : "An agent is working on another fix. It will show up here as a second try."}</p>
          <button type="button" className={BTN}>Open session</button>
        </div>
      ) : agent === "suggested" ? (
        <div className="grid gap-2" data-testid={`agent-${n}-suggestion`}>
          <p className={`${text} font-semibold`}>The agent suggests: {suggestion.outdated ? "this note is out of date" : RESULT[suggestion.result].label.toLowerCase()}</p>
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">{suggestion.reason}</p>
          {suggestion.next && <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]"><span className="font-semibold text-[var(--text-primary)]">Next step: </span>{suggestion.next}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {suggestion.outdated && <button type="button" className={BTN_PRIMARY} data-testid={`agent-${n}-outdated`} onClick={onUndo}>Mark as undone</button>}
            {suggestion.next && <button type="button" className={BTN_PRIMARY} data-testid={`agent-${n}-fix`} onClick={() => { onAnswer(suggestion.result); onAgent("fixing"); }}>Let an agent fix it</button>}
            {!suggestion.outdated && <button type="button" className={suggestion.next ? BTN : BTN_PRIMARY} data-testid={`agent-${n}-accept`} onClick={() => { onAnswer(suggestion.result); onAgent(undefined); }}>Just save the result</button>}
            <button type="button" className={BTN} onClick={() => onAgent(undefined)}>Ignore</button>
          </div>
        </div>
      ) : asking ? (
        <div className="flex flex-wrap items-center gap-2">
          {approved && <button type="button" className={BTN} data-testid={`run-${n}`} onClick={() => { setChanging(false); onAgent("checking"); }}>Ask an agent to check</button>}
          <span id={label} className="text-[12px] text-[var(--text-secondary)]">Already know?</span>
          <div role="group" aria-labelledby={label} className="flex flex-wrap gap-1">
            {ANSWERS.map((o) => (
              <button key={o.value} type="button" data-testid={`answer-${n}-${o.value}`} aria-pressed={p.result === o.value}
                className="focus-ring min-h-[44px] rounded-md px-2 text-[12px] text-[var(--text-primary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:bg-[var(--bg-hover)] sm:min-h-[32px]"
                onClick={() => { setChanging(false); onAnswer(o.value); }}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <SettingsStatusPill tone={RESULT[p.result].tone}>{RESULT[p.result].label}</SettingsStatusPill>
            <span>{p.source === "manual" ? "You decided this." : "Found in a later session on this computer."}</span>
            <button type="button" className="focus-ring min-h-[32px] px-1 underline" onClick={() => setChanging(true)}>Change</button>
          </div>
          {failed && (
            <div className="flex flex-wrap items-center gap-2" data-testid={`failed-${n}`}>
              <p className={`${text} min-w-0 flex-1 basis-64`}>An agent can read this note, find out why it failed and try another fix.</p>
              <button type="button" className={BTN_PRIMARY} data-testid={`agent-${n}-retry`} onClick={() => onAgent("fixing")}>Let an agent fix it</button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function FixDetail({ p, others, isPrivate, ring, agentStart, suggestion, onApprove, onPrivate, onUndo, onAnswer, onBack }: {
  p: SimProblemDetail; others: SimProblemDetail[]; isPrivate: boolean; ring: Ring; agentStart?: AgentStep; suggestion: Suggestion;
  onApprove: () => void; onPrivate: () => void; onUndo: () => void; onAnswer: (i: number, r: OutcomeResult) => void; onBack: () => void;
}) {
  const [merging, setMerging] = useState(false);
  const [agents, setAgents] = useState<Record<number, AgentStep | undefined>>({ 0: agentStart });
  const a = p.timeline[p.timeline.length - 1];
  const phase = phaseOf(a, isPrivate);
  return (
    <article className="grid max-w-3xl gap-5" data-testid="fix-detail">
      <header className="grid gap-1.5">
        <button type="button" onClick={onBack} className="focus-ring flex min-h-[44px] items-center gap-1 text-[13px] text-[var(--text-secondary)] md:hidden">
          <Icon path={mdiArrowLeft} size={0.65} /> All fixes
        </button>
        <div className="flex items-start gap-2">
          {ring(3, "Real name, not \"withheld problem\"", <h2 className="min-w-0 flex-1 break-words text-lg font-semibold leading-snug text-[var(--text-primary)]">{humanName(p.name)}</h2>)}
          {ring(6, "Rare actions move to the menu", (
            <SettingsOverflowMenu label={humanName(p.name)} testId="fix-menu" items={[
              { label: "Same problem as another fix…", onSelect: () => setMerging(true), testId: "fix-merge" },
              { label: "I undid this change", onSelect: onUndo, disabled: phase === "undone", testId: "fix-undone" },
            ]} />
          ))}
        </div>
        <p className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
          <FixPill a={a} isPrivate={isPrivate} />
          <span>Changed by {a.provenance.model} on {day(a.at)}</span>
        </p>
      </header>

      {merging && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
          <select aria-label="Fix with the same problem" className={`${CONTROL} min-w-0 max-w-full flex-1`} defaultValue="">
            <option value="" disabled>Choose the other fix</option>
            {others.map((o) => <option key={o.id}>{humanName(o.name)}</option>)}
          </select>
          <button type="button" className={BTN} onClick={() => setMerging(false)}>Combine</button>
          <button type="button" className={BTN} onClick={() => setMerging(false)}>Cancel</button>
          <p className="basis-full text-[12px] text-[var(--text-secondary)]">Both fixes stay, listed under one problem. This can't be split again.</p>
        </div>
      )}

      {phase === "approve" && ring(4, "One question, one main button", (
        <SettingsNotice tone="warning" testId="fix-approve-notice" actions={
          <>
            <button type="button" className={BTN_PRIMARY} data-testid="fix-approve" onClick={onApprove}>Share with agents</button>
            <button type="button" className={BTN} data-testid="fix-private" onClick={onPrivate}>Don't share</button>
          </>
        }>
          The agent read web pages before writing this note. Read it below, then decide if later agents may see it.
        </SettingsNotice>
      ))}
      {phase === "undone" && <SettingsNotice tone="info">You marked this change as undone. Your files were not touched.</SettingsNotice>}

      {ring(5, "The note reads top to bottom", (
        <div className="grid gap-4">
          <Part title="Problem">{p.description}</Part>
          <Part title="Cause">{a.rationale}</Part>
          <Part title="What the agent changed">
            {a.what}
            <ul className="m-0 mt-1.5 grid list-none gap-0.5 p-0">
              {a.files.map((f) => <li key={f}><code className="break-all text-[12px] text-[var(--text-primary)]">{f}</code></li>)}
            </ul>
          </Part>
        </div>
      ))}

      {phase !== "undone" && (
        <section className="grid gap-2">
          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">Did it work?</h3>
          {ring(7, "Get an answer now, or give one", (
            <ol className="m-0 grid list-none gap-2 p-0">
              {a.predictions.map((pr, i) => (
                <Check key={`${a.id}-${i}`} p={pr} n={`${i + 1}`} approved={a.deliverable && !isPrivate} agent={agents[i]} suggestion={suggestion} onUndo={onUndo}
                  onAgent={(st) => setAgents((m) => ({ ...m, [i]: st }))} onAnswer={(r) => onAnswer(i, r)} />
              ))}
            </ol>
          ))}
        </section>
      )}
    </article>
  );
}

// --- edits without a note ---------------------------------------------------------------------
function DraftList({ drafts, onDismiss, onBack }: { drafts: SimDraft[]; onDismiss: (id: string) => void; onBack: () => void }) {
  const [open, setOpen] = useState<string>();
  const field = "grid gap-1 text-[12px] text-[var(--text-secondary)]";
  return (
    <article className="grid max-w-3xl gap-4" data-testid="draft-detail">
      <header className="grid gap-1.5">
        <button type="button" onClick={onBack} className="focus-ring flex min-h-[44px] items-center gap-1 text-[13px] text-[var(--text-secondary)] md:hidden">
          <Icon path={mdiArrowLeft} size={0.65} /> All fixes
        </button>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Changes without a note</h2>
        <p className="text-sm text-[var(--text-secondary)]">An agent changed these files but didn't say why. Add a note if later agents should know, or ignore the change.</p>
      </header>
      {drafts.length === 0 && <p className="text-sm text-[var(--text-secondary)]">Nothing left here.</p>}
      <ul className="m-0 grid list-none gap-2 p-0">
        {drafts.map((d) => (
          <li key={d.id} className="grid gap-3 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-64">
                <code className="break-all text-[12px] text-[var(--text-primary)]">{d.path}</code>
                <p className="text-[12px] text-[var(--text-secondary)]">{d.model} on {day(d.at)}</p>
              </div>
              <button type="button" className={BTN} data-testid={`note-${d.id}`} aria-expanded={open === d.id} onClick={() => setOpen(open === d.id ? undefined : d.id)}>Add note</button>
              <button type="button" className={BTN} onClick={() => onDismiss(d.id)}>Ignore</button>
            </div>
            {open === d.id && (
              <form className="grid gap-3" data-testid="note-form" onSubmit={(e) => { e.preventDefault(); onDismiss(d.id); }}>
                <label className={field}>What was the problem?<input className={CONTROL} /></label>
                <label className={field}>What caused it?<textarea rows={2} className={`${CONTROL} py-1.5`} /></label>
                <label className={field}>Which command should pass now?<input className={`${CONTROL} font-mono`} placeholder="npx vitest run packages/openspec-pipeline" /></label>
                <div><button type="submit" className={BTN_PRIMARY}>Save note</button></div>
              </form>
            )}
          </li>
        ))}
      </ul>
    </article>
  );
}

const PASSES: Suggestion = { result: "fixed", reason: "The command passes on the current branch." };

// --- page -------------------------------------------------------------------------------------
export function SimPageNext({ initial, problems: start, drafts: startDrafts, ring = plain, empty, agentStart, suggestion = PASSES }: {
  /** Problem id, "drafts", or undefined = first item (phone: the list). */
  initial?: string; problems: SimProblemDetail[]; drafts: SimDraft[]; ring?: Ring; empty?: boolean;
  agentStart?: AgentStep; suggestion?: Suggestion;
}) {
  const [problems, setProblems] = useState(empty ? [] : start);
  const [drafts, setDrafts] = useState(empty ? [] : startDrafts);
  const [hidden, setHidden] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | undefined>(initial);
  const [scope, setScope] = useState("project");

  const last = (p: SimProblemDetail) => p.timeline[p.timeline.length - 1];
  const phase = (p: SimProblemDetail) => phaseOf(last(p), hidden.includes(p.id));
  const approve = problems.filter((p) => phase(p) === "approve");
  const failed = problems.filter((p) => phase(p) === "done" && last(p).predictions.some((x) => x.result === "missed"));
  const waiting = problems.filter((p) => phase(p) === "waiting");
  const done = problems.filter((p) => !failed.includes(p) && ["done", "undone", "private"].includes(phase(p)));
  // Desktop always shows something: the first item that needs the user.
  const shown = picked ?? approve[0]?.id ?? failed[0]?.id ?? (drafts.length ? "drafts" : waiting[0]?.id ?? done[0]?.id);
  const current = problems.find((p) => p.id === shown);

  const patch = (id: string, fn: (a: SimAttempt) => SimAttempt) =>
    setProblems((ps) => ps.map((p) => (p.id === id ? { ...p, timeline: p.timeline.map((a, i) => (i === p.timeline.length - 1 ? fn(a) : a)) } : p)));
  const row = (p: SimProblemDetail) => <FixRow key={p.id} p={p} selected={shown === p.id} isPrivate={hidden.includes(p.id)} onSelect={() => setPicked(p.id)} />;

  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)]" data-testid="sim-page-next">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--border-primary)] px-4 py-3">
        <button type="button" aria-label="Back" className="focus-ring grid h-8 w-8 place-items-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"><Icon path={mdiArrowLeft} size={0.75} /></button>
        {ring(1, "Says what this page is for", (
          <div className="min-w-0 flex-1 basis-72">
            <h1 className="text-lg font-semibold leading-tight text-[var(--text-primary)]">Agent fixes</h1>
            <p className="text-[13px] text-[var(--text-secondary)]">When an agent changes its own instructions or skills, it leaves a note here. Later agents read the notes.</p>
          </div>
        ))}
        <select aria-label="Show fixes for" className={CONTROL} value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="project">pi-agent-dashboard</option>
          <option value="global">All projects</option>
        </select>
        <button type="button" aria-label="Settings" className="focus-ring grid h-8 w-8 place-items-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"><Icon path={mdiCogOutline} size={0.75} /></button>
      </header>
      {problems.length === 0 && drafts.length === 0 ? (
        <div className="grid max-w-xl gap-2 p-6" data-testid="sim-empty-next">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">No fixes yet</h2>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">The first note appears after an agent edits AGENTS.md, a skill or a prompt in this project. You don't need to set anything up.</p>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
          <nav aria-label="Fixes" className={`${picked ? "hidden md:block" : ""} min-w-0 overflow-y-auto border-r border-[var(--border-secondary)] p-2`}>
            {ring(2, "One list, sorted by what you do next", (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4 py-1">
                <Group title="Needs you" count={approve.length + failed.length + drafts.length}>
                  {approve.map(row)}
                  {failed.map(row)}
                  {drafts.length > 0 && (
                    <li>
                      <button type="button" data-testid="drafts-row" aria-current={shown === "drafts" ? "true" : undefined} onClick={() => setPicked("drafts")}
                        className={`${ROW} items-center ${shown === "drafts" ? "md:bg-[var(--accent-soft)] font-semibold" : ""}`}>
                        <span className="min-w-0 flex-1 text-[13px] text-[var(--text-primary)]">{drafts.length} changes without a note</span>
                        <Icon path={mdiChevronRight} size={0.65} className="text-[var(--text-secondary)]" />
                      </button>
                    </li>
                  )}
                </Group>
                <Group title="Did these work?" count={waiting.length}>{waiting.map(row)}</Group>
                <Group title="Finished" count={done.length}>{done.map(row)}</Group>
              </div>
            ))}
          </nav>
          <main className={`${picked ? "" : "hidden md:block"} min-w-0 overflow-y-auto p-4 md:p-6`}>
            {shown === "drafts" && <DraftList drafts={drafts} onBack={() => setPicked(undefined)} onDismiss={(id) => setDrafts((ds) => ds.filter((d) => d.id !== id))} />}
            {current && (
              <FixDetail key={current.id} p={current} others={problems.filter((o) => o.id !== current.id)} isPrivate={hidden.includes(current.id)} ring={ring} agentStart={agentStart} suggestion={suggestion}
                onBack={() => setPicked(undefined)}
                onApprove={() => { setPicked(current.id); patch(current.id, (a) => ({ ...a, reviewed: true, deliverable: true })); }}
                onPrivate={() => { setPicked(current.id); setHidden((h) => [...h, current.id]); }}
                onUndo={() => { setPicked(current.id); patch(current.id, (a) => ({ ...a, status: "reverted" })); }}
                onAnswer={(i, result) => {
                  setPicked(current.id);
                  patch(current.id, (a) => {
                    const predictions = a.predictions.map((p, k) => (k === i ? { ...p, result, source: "manual" } : p));
                    return { ...a, predictions, status: predictions.every((p) => p.result !== "pending") ? "observed" : "pending" };
                  });
                }} />
            )}
          </main>
        </div>
      )}
    </div>
  );
}
