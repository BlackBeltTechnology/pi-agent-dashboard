// Live mock: Self-Improvement Memory folder page (shell overlay route
// /folder/:encodedCwd/sim) and its sidebar row. Real sim-plugin components,
// prop-driven (SimPageView) — no network. See change: add-self-improvement-memory.
import { SlotPill } from "@rt/SlotPill.tsx";
import type { SimPageViewProps } from "@sim/client/SimPageView.tsx";
import { SimPageView } from "@sim/client/SimPageView.tsx";
import type { SimProblemDetail, SimProblemsResponse } from "@sim/shared/types.ts";
import { mdiHistory } from "@mdi/js";
import type { Mock } from "mock-site/kit";
import { useState } from "react";

const problems: SimProblemsResponse = {
  scope: "project",
  problems: [
    { id: "p-3f0a9c2e1b7d", name: "Premature completion claims", description: "Agent reports done before the test run passes.", withheld: false, attempts: 5, pending: 1, hitRate: 0.6, latestAt: "2026-11-27T09:12:00Z", latestOutcome: "pending" },
    { id: "p-8e21d4c0a9f3", name: "Source search before kb lookup", withheld: false, attempts: 2, pending: 0, hitRate: 1, latestAt: "2026-11-18T14:02:00Z", latestOutcome: "fixed" },
    { id: "p-1c9b7a6e5d4f", name: "Stale worktree node_modules", withheld: false, attempts: 1, pending: 0, hitRate: null, latestAt: "2026-11-02T08:40:00Z", latestOutcome: "inconclusive" },
  ],
  pendingQueue: [{ attempt: "a-01jdz7k2m4", problemId: "p-3f0a9c2e1b7d", at: "2026-11-27T09:12:00Z", what: "Require `set -o pipefail` in the test recipe" }],
  withheldQueue: [{ attempt: "a-01jdw3p8q1", problemId: "p-3f0a9c2e1b7d", at: "2026-11-25T16:30:00Z", reason: "unreviewed web-derived content", trust: "web-derived" }],
  summary: { problems: 3, pending: 1, unlinked: 2 },
  observer: { running: false, lastRun: { at: "2026-11-29T07:00:00Z", changed: 3, sessions: 6106, filesRead: 41, durationMs: 4200 } },
};

const base = { problemId: "p-3f0a9c2e1b7d", files: ["AGENTS.md", ".pi/skills/implement/SKILL.md"], trust: "agent" as const, reviewed: false, deliverable: true };
const selected: SimProblemDetail = {
  ...problems.problems[0],
  timeline: [
    { ...base, id: "a-01jcq1a0b2", at: "2026-11-03T10:00:00Z", status: "reverted", what: "Added 'never say done' rule to root AGENTS.md", rationale: "Model ignored verification step in long sessions", provenance: { projectName: "pi-agent-dashboard", model: "claude-sonnet-4-5", provider: "anthropic" }, predictions: [{ kind: "signature", value: "err:bash:no-output", result: "missed", source: "recurrence", localEvidence: true, counts: { cb: 6, nb: 20, ca: 7, na: 20 } }] },
    { ...base, id: "a-01jctz3r9x", at: "2026-11-10T15:20:00Z", status: "observed", what: "Moved the verify step into the implement skill's checklist", rationale: "Rule lived in the root file the model skims; the skill loads at the moment of completion", provenance: { projectName: "pi-agent-dashboard", model: "claude-opus-4-1", provider: "anthropic" }, predictions: [{ kind: "oracle", value: "npm test", result: "fixed", source: "oracle", localEvidence: true }, { kind: "signature", value: "err:bash:no-output", result: "reduced", source: "recurrence", localEvidence: true, counts: { cb: 6, nb: 20, ca: 2, na: 20 } }] },
    { ...base, id: "a-01jdw3p8q1", at: "2026-11-25T16:30:00Z", status: "pending", trust: "web-derived", deliverable: false, withheldReason: "unreviewed web-derived content", what: "Adopted a 'verification ladder' from a blog post", rationale: "External guide suggests staged verification", provenance: { projectName: "pi-agent-dashboard", model: "gpt-5", provider: "openai" }, predictions: [{ kind: "signature", value: "err:bash:no-output", result: "pending", source: "none", localEvidence: false }] },
    { ...base, id: "a-01jdz7k2m4", at: "2026-11-27T09:12:00Z", status: "pending", what: "Require `set -o pipefail` in the test recipe", rationale: "Piped test output hid failing exit codes, so 'tests pass' was believed", provenance: { projectName: "pi-agent-dashboard", model: "claude-sonnet-4-5", provider: "anthropic" }, predictions: [{ kind: "oracle", value: "set -o pipefail; npm test *", result: "pending", source: "none", localEvidence: false }] },
  ],
};

const noop = () => {};
function Page(over: Partial<SimPageViewProps>) {
  const [tab, setTab] = useState(over.tab ?? "problems");
  const [scope, setScope] = useState(over.scope ?? "project");
  return (
    <div style={{ height: 760 }}>
      <SimPageView
        folderName="pi-agent-dashboard"
        data={problems}
        selected={selected}
        onSelect={noop}
        drafts={[
          { id: "d-01je0a1b2c", path: ".pi/skills/ship-it/SKILL.md", scope: "project", tool: "edit", at: "2026-11-28T11:05:00Z", model: "claude-sonnet-4-5" },
          { id: "d-01je0a9z8y", path: "AGENTS.md", scope: "project", tool: "write", at: "2026-11-28T11:07:00Z" },
        ]}
        projectGlobs={{ custom: [".pi/tools/**"], defaults: ["AGENTS.md", "**/.pi/skills/**", "**/.pi/agents/**", "**/.pi/prompts/**", ".pi/settings.json"] }}
        onSaveGlobs={noop}
        onObserve={noop}
        onBack={noop}
        timeline={{ mark: noop, revert: noop, approve: noop, merge: noop }}
        review={{ link: async () => {}, dismiss: noop, approve: noop, open: noop }}
        {...over}
        tab={tab}
        onTab={setTab}
        scope={scope}
        onScope={setScope}
      />
    </div>
  );
}

const Row = () => (
  <div style={{ width: 300, padding: 12 }} className="bg-[var(--bg-secondary)]">
    <SlotPill glyph={mdiHistory} accent="purple" label="Harness memory" onActivate={noop}>
      <span className="tabular-nums text-[12px]">3 problems · 1 pending · 2 unlinked</span>
    </SlotPill>
  </div>
);

const mock: Mock = {
  title: "SIM page - problems, timeline, review",
  category: "Plugins",
  change: "add-self-improvement-memory",
  frames: [
    { title: "SIM page - problem timeline (desktop)", width: 1200, why: "One problem's attempts in order: change, root cause, prediction → outcome with its evidence source.", proposed: <Page tab="problems" /> },
    { title: "SIM page - review queues", width: 1200, why: "Unlinked edits, withheld attempts and pending evidence in one place.", proposed: <Page tab="review" /> },
    { title: "SIM page - project settings", width: 900, why: "Extra harness globs, team-shared via .pi/sim/config.json.", proposed: <Page tab="settings" /> },
    { title: "SIM page - phone", phone: true, why: "List stacks above the timeline at 375 px.", proposed: <Page tab="problems" /> },
    { title: "Sidebar folder row", width: 340, why: "Counts only; hidden when the folder has no records or drafts.", proposed: <Row /> },
  ],
};
export default mock;
