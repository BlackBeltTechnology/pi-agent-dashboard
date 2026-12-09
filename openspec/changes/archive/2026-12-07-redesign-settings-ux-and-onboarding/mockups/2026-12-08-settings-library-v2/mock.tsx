// v2 (2026-12-08 review): no "SKILLS n" title row with a lone Skill Atlas button, no "◇ global" pill row.
//   Counts live on the tabs; Refresh is in the page header; the Skill Atlas summary card (with its own Open atlas) is the one atlas entry.
// Extend › Library: Skills / Agents / Prompts / Terminal themes as tabs of ONE page; Skill Atlas is a button on the Skills list.
// Current = the REAL resource pages (SettingsPanel /settings/skills, /themes). Proposed = shared next shell.
// Audit: F4 (Skill Atlas listed twice, Skills / Extensions / Agents sprawl), F8 (pi Themes look like the dashboard theme), F11 (raw paths).
// Feature map (every old control -> where it is now):
//  Skills page: scope chip (global / folder), refresh icon, "Filter N skills" box, skill cards (toggle, scope, package, path) -> Library › Skills ItemRow: name, one meta line, switch; scope + package + path in the `?`, "Show file" / "Copy path" in the ⋮ menu
//  "No single session is reporting skills for this folder." -> Library header line: "Skills for ~/code/pi-agent-dashboard come from ... (all projects)" + Refresh
//  Agents page (list, filter, toggle, scope)               -> Library › Agents (empty state explains what an agent is + how to add)
//  Prompts page (list, filter, toggle, scope)              -> Library › Prompts (empty state: what a prompt template is + how to add)
//  Themes (pi) page ("No theme resources.")                -> Library › Terminal themes, labelled as terminal-only, link to Appearance for the dashboard theme
//  Extensions page (bridge toggle)                         -> Extend › Add-ons (kind "pi extension"); not duplicated here
//  Skill Atlas (listed under Resources AND as a plugin page) -> Library › Skills: "Skill Atlas" button (one entry; it maps the skills, so it is not a list tab)
//  Folder scope: Skills/Agents/Prompts/Themes in directory settings -> same tabs under the folder scope switch (Inherited / Set here chips)

import har from "@locate/settings.har.json";
import { BTN, HelpTip, ItemRow, NextPhone, NextSettings, PageHeader, Section, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import { mdiBookOpenPageVariant, mdiGraphOutline, mdiMagnify, mdiMessageTextOutline, mdiPalette, mdiRefresh, mdiRobotOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { SettingsNotice } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 900;

type TabId = "skills" | "agents" | "prompts" | "themes";
const TABS: { id: TabId; label: string; n?: number; help: string }[] = [
  { id: "skills", label: "Skills", n: 4, help: "Skills for all projects. pi reads one when a task matches it. Turn one off to stop pi using it." },
  { id: "agents", label: "Agents", n: 0, help: "An agent is a specialist pi can hand work to, such as a code reviewer. Each one is a short markdown file." },
  { id: "prompts", label: "Prompts", n: 0, help: "A prompt template is a reusable message you run with a slash command, for example /review-pr." },
  { id: "themes", label: "Terminal themes", n: 0, help: "A terminal theme sets the colours pi uses when you run it in a terminal. It does not change this dashboard." },
];

const SKILLS = [
  { id: "browser", d: "Browser automation through the agent-browser CLI: drive websites or Electron apps (forms, clicks, screenshots).", path: "~/Projects/Pi-Packages/pi-agent-dashboard/packages/extension/skills/browser/SKILL.md" },
  { id: "project-init", d: "Set up an unconfigured folder as a pi project. Interactive, profile-driven.", path: "~/Projects/Pi-Packages/pi-agent-dashboard/packages/extension/skills/project-init/SKILL.md" },
  { id: "project-access", d: "Map, suggest and request the folder access a project needs.", path: "~/Projects/Pi-Packages/pi-agent-dashboard/packages/extension/skills/project-access/SKILL.md" },
  { id: "doctor", d: "Diagnose why pi-flows, the Anthropic-messages bridge, model resolution or a pi install is not working.", path: "~/Projects/Pi-Packages/pi-agent-dashboard/packages/extension/skills/doctor/SKILL.md" },
];

function Empty({ icon, line, how, actions }: { icon: string; line: string; how: React.ReactNode; actions: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[var(--border-secondary)] p-4" data-testid="library-empty">
      <Icon path={icon} size={0.9} aria-hidden className="text-[var(--text-secondary)]" />
      <span className="flex items-center gap-1 text-[13px] text-[var(--text-primary)]">{line}<HelpTip label={line}>{how}</HelpTip></span>
      <span className="flex-1" />
      <div className="flex items-center gap-2">{actions}</div>
    </div>
  );
}

/** `atlas` = the Skills tab with the Skill Atlas button ringed (it is a view of the skills, not a list tab). */
export function LibraryBody({ tab: initial = "skills" }: { tab?: TabId | "atlas" }) {
  const [tab, setTab] = useState<TabId>(initial === "atlas" ? "skills" : initial);
  const [on, setOn] = useState<Record<string, boolean>>({ browser: true, "project-init": true, "project-access": true, doctor: true });
  const [q, setQ] = useState("");
  const skills = SKILLS.filter((s) => s.id.includes(q.toLowerCase()));
  return (
    <>
      <PageHeader title="Library" description="Skills, agents, prompt templates and terminal themes that pi can load."
        actions={<button type="button" className={BTN} data-testid="library-refresh"><Icon path={mdiRefresh} size={0.55} aria-hidden />Refresh</button>} />
      <div className="mb-3 flex items-center gap-1 border-b border-[var(--border-primary)]">
      <div role="tablist" className="flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} data-testid={`library-tab-${t.id}`} onClick={() => setTab(t.id)}
            className={`focus-ring -mb-px flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 border-b-2 px-3 text-[13px] ${tab === t.id ? "border-[var(--accent-primary)] font-semibold text-[var(--text-primary)]" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
            {t.label}{t.n != null && <span className="text-[12px] font-normal text-[var(--text-secondary)]">{t.n}</span>}
          </button>
        ))}
      </div>
      <HelpTip label={TABS.find((t) => t.id === tab)?.label ?? "Library"} align="right">{TABS.find((t) => t.id === tab)?.help}</HelpTip>
      </div>
      <div data-testid="library-pane" className="w-full">
        {tab === "skills" && (
          <>
            <section data-testid="library-atlas" className="mb-6 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-2.5">
              <div className="flex min-h-[32px] flex-wrap items-center gap-x-3 gap-y-1">
                <Icon path={mdiGraphOutline} size={0.7} aria-hidden className="text-[var(--text-secondary)]" />
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">Skill Atlas</span>
                <span className="text-[12px] text-[var(--text-secondary)]">4 skills · 9 links · most connected: project-init, browser</span>
                <span className="flex-1" />
                <button type="button" className={BTN}>Open atlas</button>
              </div>
            </section>
            <label className="relative mb-4 block"><Icon path={mdiMagnify} size={0.6} aria-hidden className="absolute left-2 top-2.5 text-[var(--text-secondary)]" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter 4 skills" aria-label="Filter skills" className="focus-ring min-h-[36px] w-full rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] pl-7 pr-2 text-[13px] text-[var(--text-primary)]" /></label>
            <Section title="Skills">
              {skills.map((s) => (
                <ItemRow key={s.id} testId={`skill-${s.id}`} icon={mdiBookOpenPageVariant} title={s.id} meta={s.d}
                  help={<>Global · from pi-dashboard-extension<code className="mt-1 block break-all font-mono text-[11px] text-[var(--text-secondary)]">{s.path}</code></>}
                  toggle={<Switch checked={on[s.id]} onChange={(v) => setOn({ ...on, [s.id]: v })} label={`${s.id} enabled`} />}
                  menu={[{ label: "Show file" }, { label: "Copy path" }]} />
              ))}
              {skills.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]">No skill matches &quot;{q}&quot;.</div>}
            </Section>
          </>
        )}
        {tab === "agents" && (
          <Empty icon={mdiRobotOutline} line="No agents yet"
            how={<>Add one by creating <code className="font-mono">~/.pi/agent/agents/reviewer.md</code>, or install an add-on that includes agents.</>}
            actions={<><button type="button" className={BTN}>Create an agent</button><button type="button" className="focus-ring rounded text-[13px] font-semibold text-[var(--tint-blue-fg)]">Find in Add-ons</button></>} />
        )}
        {tab === "prompts" && (
          <Empty icon={mdiMessageTextOutline} line="No prompt templates yet"
            how={<>Add one by saving a markdown file in <code className="font-mono">~/.pi/agent/prompts/</code>, or install an add-on that includes prompts.</>}
            actions={<><button type="button" className={BTN}>Create a prompt</button><button type="button" className="focus-ring rounded text-[13px] font-semibold text-[var(--tint-blue-fg)]">Find in Add-ons</button></>} />
        )}
        {tab === "themes" && (
          <>
            <SettingsNotice tone="info" testId="library-themes-note" actions={<a href="#appearance" className="focus-ring rounded text-[13px] font-semibold text-[var(--tint-blue-fg)]">Open Appearance</a>}>These colour pi&apos;s terminal, not this dashboard.</SettingsNotice>
            <div className="mt-3"><Empty icon={mdiPalette} line="No terminal themes yet"
              how={<>Add one as a JSON file in <code className="font-mono">~/.pi/agent/themes/</code>, or install a package that includes themes.</>}
              actions={<><button type="button" className={BTN}>Create a theme</button><button type="button" className="focus-ring rounded text-[13px] font-semibold text-[var(--tint-blue-fg)]">Find in Add-ons</button></>} /></div>
          </>
        )}
      </div>
    </>
  );
}

const mock: Mock = {
  title: "Library v2 - skills, agents, prompts, terminal themes",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="skills" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Skills (one of 5 Resources items)", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="skills" />, fixtures, script: [{ say: "the Skills page", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Library - Skills, desktop", width: 1200, fixtures,
      why: "5 Resources items (Skill Atlas twice), 3-column cards with raw paths -> one tabbed page, full-width rows (F4, F11).",
      current: (<Issue n={1} tip="3-col cards, absolute paths, no intro" block><div style={{ height: H }}><SettingsPage page="skills" /></div></Issue>),
      proposed: (<Fix n={1} tip="Tabs, one column, ~/ paths" block><div style={{ height: H }}><NextSettings page="library" setup={null}><LibraryBody /></NextSettings></div></Fix>),
    },
    {
      title: "Library - Themes today vs terminal themes", width: 1200, fixtures,
      why: "'Themes' sounds like the dashboard theme and shows 'No theme resources.' (F8).",
      current: (<Issue n={2} tip="'Themes' + a bare empty line" block><div style={{ height: 640 }}><SettingsPage page="themes" /></div></Issue>),
      proposed: (<Fix n={2} tip="Labelled terminal-only, how to add" block><div style={{ height: 640 }}><NextSettings page="library" setup={null}><LibraryBody tab="themes" /></NextSettings></div></Fix>),
    },
    {
      title: "Library - empty states", width: 1200, fixtures,
      why: "Each empty tab says what the thing is and how to add one.",
      steps: [
        { label: "agents", proposed: <Fix n={3} tip="What an agent is + how to add" block><div style={{ height: 560 }}><NextSettings page="library" setup={null}><LibraryBody tab="agents" /></NextSettings></div></Fix> },
        { label: "prompts", proposed: <div style={{ height: 560 }}><NextSettings page="library" setup={null}><LibraryBody tab="prompts" /></NextSettings></div> },
        { label: "skill atlas", proposed: <Fix n={4} tip="Skill Atlas: one summary card, Open atlas" block><div style={{ height: 560 }}><NextSettings page="library" setup={null}><LibraryBody tab="atlas" /></NextSettings></div></Fix> },
      ],
    },
    {
      title: "Library - same width on every tab", width: 1200, fixtures,
      why: "Content column stays one width across tabs (today each page differs).",
      proposed: <div style={{ height: 700 }}><NextSettings page="library" setup={null}><LibraryBody /></NextSettings></div>,
      script: [
        { say: "Agents", target: "library-tab-agents", act: "click", expect: (d) => !!d.querySelector('[data-testid="library-empty"]') },
        { say: "Terminal themes", target: "library-tab-themes", act: "click", expect: (d) => !!d.querySelector('[data-testid="library-themes-note"]') },
        { say: "Back to Skills", target: "library-tab-skills", act: "click" },
        { say: "Turn doctor off", target: '[aria-label="doctor enabled"]', act: "click", expect: (d) => d.querySelector('[aria-label="doctor enabled"]')?.getAttribute("aria-checked") === "false" },
        { say: "One column width", target: "library-pane", act: "spot" },
      ],
    },
    {
      title: "Library - phone", phone: true, fixtures,
      why: "Cards squeezed to one narrow column with cut paths -> full-width rows; tabs wrap (F10).",
      current: (<Issue n={5} tip="Cut-off absolute paths" block><div style={{ height: 760 }}><SettingsPage page="skills" /></div></Issue>),
      proposed: (<Fix n={5} tip="Rows, wrapped ~/ paths" block><div style={{ height: 760 }}><NextPhone page="library" pages={{ library: <LibraryBody /> }} /></div></Fix>),
    },
  ],
};
export default mock;
