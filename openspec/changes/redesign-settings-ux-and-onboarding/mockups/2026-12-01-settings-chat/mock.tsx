// Settings › Workspace › Chat: the chat display toggles, regrouped.
// Current = the REAL SettingsPanel "general", scrolled to "Chat display" (~25 switches, 7x the same sentence, F6).
// Proposed = shared next shell + Message elements / Reasoning (nested dependency chain) / Tool calls / Files, Advanced for the rest.
// Audit: F6 (54 toggles on General, one sentence repeated 7x), F11 (jargon: "om.* memory telemetry", "reasoning inline flow").
//
// Feature map (General › Chat display today -> proposed):
//   Token stats bar (tokenStatsBar)                      -> Message elements › Token and cost line
//   Context usage bar (contextUsageBar)                  -> Message elements › Context usage bar
//   Turn metadata separators (turnMetadata)              -> Message elements › Line between turns
//   Per-turn change summary (changeSummaryTable)         -> Message elements › Files changed per turn
//   Reserve process line at idle (reserveProcessLineAtIdle) -> Message elements › Keep the status line's space when idle
//   Extension notifications (notifyMinLevel)             -> Message elements › Extension notifications
//   Fluid chat motion (chatMotion)                       -> Message elements › Smooth motion
//   Reasoning blocks (reasoning)                         -> Reasoning › Show the model's reasoning (parent)
//   Reasoning auto-collapse (reasoningAutoCollapseMs)    -> Reasoning > nested under parent, disabled when parent off
//   Keep reasoning open until turn ends                  -> Reasoning > nested under auto-collapse, disabled when it is 0 / parent off
//   Inline reasoning flow (reasoningInlineFlow)          -> Reasoning > nested under parent ("No height limit")
//   Keep tool groups collapsed (toolGroupDefaultCollapsed) -> Tool calls
//   Tool result bodies (toolResults)                     -> Tool calls › Show what a tool returned
//   Tool types Read / Bash / Edit-Write / Agent / Other  -> Tool calls › "Show these tools" (5 chips)
//   Debug events (debugTools)                            -> Advanced › Show raw bridge events
//   Custom event groups (7 groups + the 7x sentence)     -> Advanced › Extension entries (sentence once)
//   Reset to defaults                                    -> page footer link
//   Editor large-file limit (editor.largeFileLimitMb)    -> Files › Large-file limit (1-256 MB, inline validation)
import { Advanced, BTN, HelpTip, NextPhone, NextSettings, NumberInput, PageHeader, Row, Section, Select, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsStatusPill } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });

/** Real SettingsPage, scrolled so the heading with `text` is at the top of its scroll pane. */
function ScrolledSettings({ page = "general", text }: { page?: string; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      const h = [...(ref.current?.querySelectorAll("h2") ?? [])].find((e) => e.textContent?.trim() === text);
      if (h) { h.scrollIntoView({ block: "start" }); clearInterval(id); }
      if (++n > 60) clearInterval(id);
    }, 100);
    return () => clearInterval(id);
  }, [text]);
  return <div ref={ref} className="h-full"><SettingsPage page={page} /></div>;
}

/** Multi-select toggles, same recipe as Segmented but each button is independent (aria-pressed). */
function MultiToggle({ options, value, onChange, label }: { options: string[]; value: Record<string, boolean>; onChange: (k: string, v: boolean) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-0.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] p-0.5">
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={value[o]} onClick={() => onChange(o, !value[o])} data-testid={`chat-tool-${o}`}
          className={`focus-ring min-h-[28px] rounded px-2.5 text-[12px] font-semibold ${value[o] ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
          {o}
        </button>
      ))}
    </div>
  );
}

const GROUPS = [
  { id: "memory", label: "Memory activity", on: false },
  { id: "search", label: "Web search results", on: true },
  { id: "subagents", label: "Subagents", on: true },
  { id: "flows", label: "Flows help", on: true },
  { id: "goals", label: "Goals", on: true },
  { id: "diagnostics", label: "Diagnostics", on: false },
  { id: "other", label: "Other extension entries", on: true },
];

function ChatBody({ dirty = false, limit = "10", limitError }: { dirty?: boolean; limit?: string; limitError?: string }) {
  const [tokens, setTokens] = useState(true);
  const [ctx, setCtx] = useState(true);
  const [sep, setSep] = useState(true);
  const [changes, setChanges] = useState(true);
  const [reserve, setReserve] = useState(false);
  const [motion, setMotion] = useState(true);
  const [notify, setNotify] = useState("all");
  const [reasoning, setReasoning] = useState(true);
  const [collapse, setCollapse] = useState(30);
  const [keepOpen, setKeepOpen] = useState(false);
  const [inline, setInline] = useState(false);
  const [groupsCollapsed, setGroupsCollapsed] = useState(false);
  const [results, setResults] = useState(true);
  const [tools, setTools] = useState({ Read: true, Bash: true, "Edit / Write": true, Agent: true, Other: true });
  const [debug, setDebug] = useState(false);
  const [groups, setGroups] = useState(Object.fromEntries(GROUPS.map((g) => [g.id, g.on])));
  const [lim, setLim] = useState(limit);
  const n = Number(lim);
  const err = limitError ?? (lim !== "" && (!Number.isInteger(n) || n < 1 || n > 256) ? "Enter a whole number from 1 to 256." : undefined);
  const changed = dirty ? <SettingsStatusPill tone="info">Changed</SettingsStatusPill> : undefined;
  const sw = (id: string, label: string, v: boolean, set: (v: boolean) => void, key: string, help: string, extra?: { disabled?: boolean; indent?: boolean; note?: string; status?: ReactNode }) => (
    <Row label={label} testId={`chat-${id}`} keyName={key} help={help} disabled={extra?.disabled} indent={extra?.indent} note={extra?.note} status={extra?.status}>
      <Switch label={label} checked={v} onChange={set} disabled={extra?.disabled} />
    </Row>
  );
  return (
    <>
      <PageHeader title="Chat" description={<>Choose what the chat view shows.<HelpTip label="Chat view">A session can override this from its View menu.</HelpTip></>} />
      <Section title="Message elements">
        {sw("tokens", "Token and cost line", tokens, setTokens, "tokenStatsBar", "Token counts and cost under each answer.")}
        {sw("context", "Context usage bar", ctx, setCtx, "contextUsageBar", "How full the model's context window is. Hide it if you never reach the limit.", { status: changed })}
        {sw("separator", "Line between turns", sep, setSep, "turnMetadata", "A thin line showing the model, how long the turn took and the time.")}
        {sw("changes", "Files changed per turn", changes, setChanges, "changeSummaryTable", "A table of files added, changed or deleted by each turn.")}
        {sw("reserve", "Keep status line space", reserve, setReserve, "reserveProcessLineAtIdle", "Keeps the status line's space when idle, so the message box doesn't jump when a turn starts.")}
        {sw("motion", "Smooth motion", motion, setMotion, "chatMotion", "Animate new rows and glide to the newest text. Off automatically if your system asks for reduced motion.")}
        <Row label="Extension notifications" testId="chat-notify" keyName="notifyMinLevel" help="Errors and questions that need an answer always appear.">
          <Select label="Extension notifications" value={notify} onChange={setNotify}
            options={[{ value: "all", label: "Everything" }, { value: "success", label: "Results and warnings" }, { value: "warnings", label: "Warnings only" }, { value: "errors", label: "Failures only" }]} />
        </Row>
      </Section>

      <Section title="Reasoning" help="Show the model's thinking, and how it folds away.">
        <Row label="Show the model's reasoning" testId="chat-reasoning" keyName="reasoning" help="When off, reasoning is hidden and the options below are unavailable.">
          <Switch label="Show the model's reasoning" checked={reasoning} onChange={setReasoning} />
        </Row>
        <div role="group" aria-label="Reasoning options" className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5 !py-0">
          <Row indent label="Fold after" testId="chat-fold" keyName="reasoningAutoCollapseMs" def="30 s" disabled={!reasoning} help="Fold a finished reasoning block after this many seconds. 0 = never fold.">
            <NumberInput label="Fold after" unit="s" value={collapse} onChange={(v) => setCollapse(Number(v) || 0)} />
          </Row>
          <Row indent label="Keep open until the turn ends" testId="chat-keep-open" keyName="keepReasoningOpenUntilTurnEnds" disabled={!reasoning || collapse === 0}
            help="Ignore the fold timer while the turn is still running." note={reasoning && collapse === 0 ? "Not needed: reasoning never folds." : undefined}>
            <Switch label="Keep open until the turn ends" checked={keepOpen} onChange={setKeepOpen} disabled={!reasoning || collapse === 0} />
          </Row>
          <Row indent label="No height limit" testId="chat-inline" keyName="reasoningInlineFlow" disabled={!reasoning}
            help="Let reasoning run down the chat instead of scrolling inside its own box. Folding is not affected.">
            <Switch label="No height limit" checked={inline} onChange={setInline} disabled={!reasoning} />
          </Row>
        </div>
      </Section>

      <Section title="Tool calls">
        {sw("groups-folded", "Start tool groups folded", groupsCollapsed, setGroupsCollapsed, "toolGroupDefaultCollapsed", "Consecutive tool calls open folded; click to unfold.")}
        {sw("results", "Show what a tool returned", results, setResults, "toolResults", "The result, not just that the tool ran.")}
        <Row label="Show these tools" testId="chat-tools" keyName="toolCalls" help="Other = every remaining tool, including MCP tools. Agent = new subagent sessions.">
          <MultiToggle label="Show these tools" options={Object.keys(tools)} value={tools} onChange={(k, v) => setTools({ ...tools, [k]: v })} />
        </Row>
      </Section>

      <Section title="Files">
        <Row label="Large-file limit" testId="chat-large-file" keyName="editor.largeFileLimitMb" def="10 MB" note={err} noteTone="error"
          help="Above this size a file opens as a download notice instead of a preview (Markdown, spreadsheets, PDF, images). Code files are never limited. 1-256. No restart.">
          <NumberInput label="Large-file limit" unit="MB" value={lim} onChange={setLim} invalid={!!err} />
        </Row>
      </Section>

      <Advanced label="Advanced" count={GROUPS.length + 1}>
        <div className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
          {sw("debug", "Show raw bridge events", debug, setDebug, "debugTools", "Raw traffic between pi and the dashboard (flow:list-flows, resources_discover). Noisy; for diagnosing problems.")}
          {GROUPS.map((g) => (
            <Row key={g.id} label={g.label} testId={`chat-group-${g.id}`} keyName={`customEventGroups.${g.id}`}
              help={g.id === "memory" ? "Extension entry group from ~/.pi/dashboard/custom-event-groups.json; edits apply after a restart. Hidden by default." : "Extension entry group from ~/.pi/dashboard/custom-event-groups.json; edits apply after a restart."}>
              <Switch label={g.label} checked={groups[g.id]} onChange={(v) => setGroups({ ...groups, [g.id]: v })} />
            </Row>
          ))}
        </div>
      </Advanced>
      <div className="pb-2"><button type="button" className={BTN} data-testid="chat-reset">Reset chat display to defaults</button></div>
    </>
  );
}

const H = 1100;
const mock: Mock = {
  title: "Chat - display toggles regrouped",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="general" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Chat display lives at the bottom of General", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="general" />, fixtures, script: [{ say: "Chat display lives at the bottom of General", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Chat - desktop", width: 1200, fixtures,
      why: "F6: ~25 flat switches and one sentence 7x -> 4 groups, reasoning chain nested, extension groups under Advanced.",
      current: (
        <Issue n={1} tip="Flat list, same sentence 7 times" block>
          <div style={{ height: H }}><ScrolledSettings text="Chat display" /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="4 groups, dependency nested" block>
          <div style={{ height: H }}><NextSettings page="chat" setup={null} children={<ChatBody />} /></div>
        </Fix>
      ),
    },
    {
      title: "Chat - reasoning dependency", width: 1200, fixtures,
      why: "F6: today 'Reasoning off' silently greys two rows. Proposed nests them; off disables, fold 0 disables keep-open.",
      proposed: <div style={{ height: 760 }}><NextSettings page="chat" setup={null} children={<ChatBody />} /></div>,
      script: [
        { say: "Turn reasoning off", target: '[data-testid="chat-reasoning"] [role="switch"]', act: "click", expect: (d) => d.querySelector('[data-testid="chat-reasoning"] [role="switch"]')?.getAttribute("aria-checked") === "false" },
        { say: "Reasoning group", target: '[aria-label="Reasoning options"]', act: "spot" },
      ],
    },
    {
      title: "Chat - states", width: 1200, fixtures,
      why: "P5/P7: Save bar on edit, inline range error blocks Save, then Saved.",
      steps: [
        { label: "dirty", proposed: <Fix n={2} tip="One edit -> Save bar" block><div style={{ height: 640 }}><NextSettings page="chat" setup={null} dirty={["chat"]} saveBar={{ kind: "dirty", count: 1 }} children={<ChatBody dirty />} /></div></Fix> },
        { label: "invalid limit", proposed: <Fix n={3} tip="Inline error, Save disabled" block><div style={{ height: 640 }}><NextSettings page="chat" setup={null} dirty={["chat"]} saveBar={{ kind: "dirty", count: 1, invalid: "Fix 1 field to save" }} children={<ChatBody dirty limit="300" />} /></div></Fix> },
        { label: "saved", proposed: <div style={{ height: 640 }}><NextSettings page="chat" setup={null} saveBar={{ kind: "saved" }} children={<ChatBody />} /></div> },
      ],
    },
    {
      title: "Chat - phone", phone: true, fixtures,
      why: "F10: one column, 44 px tool chips, groups stay readable.",
      current: <Issue n={4} tip="Same flat list on a phone" block><div style={{ height: 760 }}><ScrolledSettings text="Chat display" /></div></Issue>,
      proposed: <Fix n={4} tip="Grouped page, drill-down" block><div style={{ height: 760 }}><NextPhone page="chat" pages={{ chat: <ChatBody /> }} /></div></Fix>,
    },
  ],
};
export default mock;
