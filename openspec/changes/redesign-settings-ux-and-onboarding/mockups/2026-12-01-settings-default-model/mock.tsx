// Models › Default model & roles: ONE Default model (+ thinking level) for new sessions, the proxy and pi; roles with presets.
// Current = REAL SettingsPanel "providers" (the proxy's own Default Model field). The Model roles plugin page is NOT mountable in the shared SettingsPage
// (its plugin slot registry is empty there: the page renders only its header card), so the 7 orange warnings are described in `why`, not drawn.
// Proposed = NextSettings + the REAL ModelSelector (@app) with the merged model/thinking chip; roles list is the roles page content, calmer.
// Audit: F7 (Default model lives in 4 places that disagree), F11 (7 orange "No model assigned" warnings).
//
// Feature map (every control today -> where it is now):
//   Sessions › New session defaults: Default model + thinking          -> Default model card here (Sessions keeps a read-only link row)
//   pi settings › Default model row (defaultProvider/defaultModel/defaultThinkingLevel, "Open Default model") -> same card; the pi page row becomes a link here
//   Providers › API Proxy › Default Model (optional)                    -> "Model proxy: follows Default model" row; override lives in Model proxy › Advanced
//   Model roles page: Enabled switch, plugin details                    -> Advanced › "Roles add-on" (Row + Switch)
//   Roles: @planning @coding @compact @fast @review @vision @research @naming -> one Row each (? = what it does, Select, "Use default model" first); "Own model" pill only when overridden
//   Role: + Add custom role                                             -> "Add custom role" under Custom
//   Role: + Save current as preset (and apply presets)                  -> Presets chips + "Save current as preset"
//   "No roles have been set up" orange banner                           -> removed (calm line: unassigned roles use the default model)
import { Advanced, BTN, NextPhone, NextSettings, PageHeader, Row, Section, Select, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { ModelSelector } from "@app/components/settings/ModelSelector.tsx";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiChevronRight } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 800;
const noop = () => {};

const MODELS: ModelInfo[] = [
  { provider: "anthropic", id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", reasoning: true, vision: true, contextWindow: 1000000 },
  { provider: "anthropic", id: "claude-opus-5", name: "Claude Opus 5", reasoning: true, vision: true, contextWindow: 1000000 },
  { provider: "anthropic", id: "claude-haiku-4-5", name: "Claude Haiku 4.5", reasoning: false, vision: true, contextWindow: 200000 },
  { provider: "openrouter", id: "deepseek/deepseek-v4", name: "DeepSeek V4", reasoning: true, contextWindow: 256000 },
  { provider: "openai", id: "gpt-5.5", name: "GPT-5.5", reasoning: true, vision: true, contextWindow: 400000 },
];
const OPTION_LABEL = (m: ModelInfo) => `${m.provider}/${m.id}`;

const ROLES: { id: string; why: string; value?: string }[] = [
  { id: "planning", why: "Plans before code is written" },
  { id: "coding", why: "Writes and edits code", value: "anthropic/claude-sonnet-5-5" },
  { id: "compact", why: "Summarises long chats" },
  { id: "fast", why: "Quick, cheap steps", value: "anthropic/claude-haiku-4-5" },
  { id: "review", why: "Reviews diffs" },
  { id: "vision", why: "Reads screenshots", value: "openai/gpt-5.5" },
  { id: "research", why: "Reads docs and the web" },
  { id: "naming", why: "Names new sessions" },
];

function RoleRow({ id, why, value, onChange }: { id: string; why: string; value: string; onChange: (v: string) => void }) {
  return (
    <Row label={<code className="font-mono">@{id}</code>} help={why} testId={`role-${id}`}
      status={value ? <SettingsStatusPill tone="info">Own model</SettingsStatusPill> : undefined}>
      <Select label={`Model for @${id}`} value={value} onChange={onChange}
        options={[{ value: "", label: "Use default model" }, ...MODELS.map((m) => ({ value: OPTION_LABEL(m), label: OPTION_LABEL(m) }))]} />
    </Row>
  );
}

const RECOMMENDED_MODEL = "anthropic/claude-sonnet-5-5";
export function DefaultModelBody({ initial = "assigned", dirty = false, unset = false, onModel }: { initial?: "assigned" | "none"; dirty?: boolean; unset?: boolean; onModel?: (m: string) => void }) {
  const [model, setModelState] = useState(unset ? "" : dirty ? "anthropic/claude-opus-5" : RECOMMENDED_MODEL);
  const setModel = (m: string) => { setModelState(m); onModel?.(m); };
  const [level, setLevel] = useState("medium");
  const [roles, setRoles] = useState<Record<string, string>>(() => Object.fromEntries(ROLES.map((r) => [r.id, initial === "assigned" ? r.value ?? "" : ""])));
  const [on, setOn] = useState(true);
  const assigned = Object.values(roles).filter(Boolean).length;
  return (
    <>
      <PageHeader title="Default model & roles" description="The model pi uses unless something asks for a specific one." />
      {!model && (
        <div className="mb-4"><SettingsNotice tone="warning" testId="no-default-model" role="alert"
          actions={<button type="button" className={BTN} data-testid="use-recommended" onClick={() => setModel(RECOMMENDED_MODEL)}>Use claude-sonnet-5-5</button>}>
          No default model yet. New sessions cannot start.
        </SettingsNotice></div>
      )}
      <Section title="Default model" help="One setting for new sessions, the model proxy and pi's own startup. New sessions use it; the Model proxy follows it for requests without a model (override under Model proxy, Advanced); pi's settings file stays in sync." testId="default-model-card">
        <Row label="Default model" testId="default-model" keyName="defaultModel" help="Used by new sessions, the model proxy and pi startup."
          status={model ? undefined : <SettingsStatusPill tone="warning">Not set</SettingsStatusPill>}>
          <ModelSelector current={model} models={MODELS} onSelect={setModel} placeholder="Choose a model" />
        </Row>
        <Row label="Thinking level" testId="thinking" keyName="defaultThinkingLevel" help="How hard the model thinks before it answers.">
          <Select label="Thinking level" width="w-32" value={level} onChange={setLevel} options={["off", "minimal", "low", "medium", "high"]} />
        </Row>
      </Section>
      <Section title="Roles" help={assigned === 0 ? "No roles assigned. That is fine: every role uses the default model until you pick one." : `${assigned} of ${ROLES.length} roles have their own model. The rest use the default model.`} testId="roles-card">
        {ROLES.map((r) => <RoleRow key={r.id} {...r} value={roles[r.id] ?? ""} onChange={(v) => setRoles({ ...roles, [r.id]: v })} />)}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={BTN}>Add custom role</button>
          <span className="flex-1" />
          <span className="text-[12px] text-[var(--text-secondary)]">Presets</span>
          {["Frugal", "Max quality"].map((p) => <button key={p} type="button" className="focus-ring min-h-[28px] rounded-full border border-[var(--border-secondary)] px-3 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">{p}</button>)}
          <button type="button" className={BTN}>Save current as preset</button>
        </div>
      </Section>
      <Advanced count={1}>
        <Row label="Roles add-on" testId="roles-addon" help="Turn off to stop agents and flows from resolving @roles. Provided by the Roles plugin."><Switch label="Roles add-on" checked={on} onChange={setOn} /></Row>
      </Advanced>
    </>
  );
}

// -- The four old places now point here (F7) -------------------------------------------------------
function Pointer({ where, was, now }: { where: string; was: string; now: ReactNode }) {
  return (
    <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{where}</div>
      <div className="mt-1 text-[12px] text-[var(--text-secondary)] line-through">{was}</div>
      <button type="button" className="focus-ring mt-2 flex w-full items-center gap-2 min-h-[44px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-3 text-left text-[13px] hover:bg-[var(--bg-hover)]">
        <span className="flex-1">{now}</span><Icon path={mdiChevronRight} size={0.65} aria-hidden className="text-[var(--text-secondary)]" />
      </button>
    </div>
  );
}
function Places() {
  return (
    <div className="grid gap-3 p-4 bg-[var(--bg-primary)]" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
      <Pointer where="Sessions › New sessions" was="Default model [select] Thinking level [select]" now={<><b>Default model</b> claude-sonnet-5-5 · thinking medium <span className="text-[var(--text-secondary)]">Open in Models</span></>} />
      <Pointer where="pi › Model and thinking" was="defaultProvider / defaultModel / defaultThinkingLevel" now={<><b>Default model</b> managed in Models, Default model & roles</>} />
      <Pointer where="Model proxy" was="Default Model (optional) [text box]" now={<><b>Follows default model</b> <span className="text-[var(--text-secondary)]">Override under Advanced</span></>} />
      <Pointer where="Model roles (plugin page)" was="Plugins › Model roles" now={<><b>Roles</b> now live under Default model & roles</>} />
    </div>
  );
}

/** No default model yet: rail pill + page warning + Get started all say so, and clear together. */
function UnsetFrame() {
  const [model, setModel] = useState("");
  return (
    <div style={{ height: H }}>
      <NextSettings page="default-model" setup={{ done: model ? 2 : 1, total: 3 }}
        railStatus={model ? undefined : { "default-model": { tone: "warning", label: "Not set" } }}
        children={<DefaultModelBody unset onModel={setModel} />} />
    </div>
  );
}

const ph = (body: ReactNode, extra: object = {}) => <div style={{ height: H }}><NextSettings page="default-model" setup={null} children={body} {...extra} /></div>;

const mock: Mock = {
  title: "Default model & roles - one default, calm roles",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="providers" />, fixtures, width: 1200, height: H,
    script: [{ say: "today: the proxy has its own Default Model", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="providers" />, fixtures, script: [{ say: "today: the proxy has its own Default Model", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Default model & roles - desktop", width: 1200, fixtures,
      why: "Four Default models that disagree, 7 orange role warnings -> one picker, roles say Uses default model (F7).",
      current: (
        <Issue n={1} tip="Proxy has its own Default Model" block>
          <div style={{ height: H }}><SettingsPage page="providers" /></div>
        </Issue>
      ),
      proposed: <Fix n={1} tip="One default, calm roles" block>{ph(<DefaultModelBody />)}</Fix>,
    },
    {
      title: "Default model & roles - states", width: 1200, fixtures,
      why: "Nothing set up is calm; a changed default joins the Save bar.",
      steps: [
        { label: "no roles assigned", proposed: <Fix n={2} tip="No warning, 'Uses default model'" block>{ph(<DefaultModelBody initial="none" />)}</Fix> },
        { label: "default changed", proposed: <Fix n={3} tip="Change joins the Save bar" block>{ph(<DefaultModelBody dirty />, { dirty: ["default-model"], saveBar: { kind: "dirty", count: 1 } })}</Fix> },
        { label: "saved", proposed: ph(<DefaultModelBody dirty />, { saveBar: { kind: "saved" } }) },
      ],
    },
    {
      title: "Default model - the 4 old places", width: 1200, fixtures,
      why: "Sessions, pi, Model proxy and Model roles each show a link to the one default instead of a copy (F7).",
      proposed: <Fix n={4} tip="Each old place links here" block><Places /></Fix>,
    },
    {
      title: "Default model & roles - phone", phone: true, fixtures,
      why: "Same page as a drill-down; each role row wraps its picker under the name.",
      current: <Issue n={5} tip="Proxy has its own Default Model" block><div style={{ height: 760 }}><SettingsPage page="providers" /></div></Issue>,
      proposed: <Fix n={5} tip="One default, calm roles" block><div style={{ height: 760 }}><NextPhone page="default-model" pages={{ "default-model": <DefaultModelBody /> }} /></div></Fix>,
    },
    {
      title: "Default model & roles - none set yet", width: 1200, fixtures,
      why: "A skipped setup step left no default model: the rail, the page and Get started all flag it; one click fixes all three.",
      proposed: <Fix n={6} tip="Flagged in rail, page and Get started" block><UnsetFrame /></Fix>,
      script: [
        { say: "Flagged in the rail", target: "next-rail-default-model", act: "spot" },
        { say: "One-line warning", target: "no-default-model", act: "spot" },
        { say: "Use the recommended model", target: "use-recommended", act: "click", expect: (d) => !d.querySelector('[data-testid="no-default-model"]') },
        { say: "Get started counts it", target: "next-rail-setup", act: "spot" },
      ],
    },
  ],
};
export default mock;
