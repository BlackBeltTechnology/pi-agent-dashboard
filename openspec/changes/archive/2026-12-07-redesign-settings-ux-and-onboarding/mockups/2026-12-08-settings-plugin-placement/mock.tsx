// Plugin settings placement (2026-12-08 review): ONE plugin API for where a plugin's settings show up.
// Each `settings-section` claim declares `placement`: addons (default) | rail | embed. Roles is the example.
// Current = how Roles is wired today (core names the plugin). Proposed = the same plugin under each placement kind.
// See follow-up change: settings-plugin-page-placement-seam.

import { ModelSelector } from "@app/components/settings/ModelSelector.tsx";
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import har from "@locate/settings.har.json";
import { ADDON_PAGES, Advanced, type NextItem, NextSettings, PageHeader, Row, Section, Switch } from "@locate/settings-next.tsx";
import { mdiAccountGroupOutline, mdiPuzzle } from "@mdi/js";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 760;

// --- The plugin's own settings section (identical in every placement: the plugin owns it, the host only places it).
const ROLES = [
  { role: "planning", model: "anthropic/claude-opus-5", level: "high" },
  { role: "coding", model: "anthropic/claude-sonnet-5-5", level: "medium" },
  { role: "review", model: "openai/gpt-6", level: "medium" },
  { role: "fast", model: "google/gemini-3-flash", level: "off" },
];
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh"];
const MODELS: ModelInfo[] = [
  { provider: "anthropic", id: "claude-opus-5", name: "Claude Opus 5", reasoning: true, contextWindow: 1_000_000, supportedThinkingLevels: LEVELS },
  { provider: "anthropic", id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", reasoning: true, contextWindow: 1_000_000, supportedThinkingLevels: LEVELS },
  { provider: "openai", id: "gpt-6", name: "GPT-6", reasoning: true, contextWindow: 400_000, supportedThinkingLevels: ["off", "low", "medium", "high"] },
  { provider: "google", id: "gemini-3-flash", name: "Gemini 3 Flash", reasoning: true, contextWindow: 1_000_000, supportedThinkingLevels: ["off", "low", "medium", "high"] },
] as ModelInfo[];
const levelsOf = (ref: string) => MODELS.find((m) => `${m.provider}/${m.id}` === ref)?.supportedThinkingLevels;

/** The main session's model chip, unchanged (same component and props as the composer). Aligned in a fixed
 *  right-hand column: the chip's right edge lines up; @container lets it show "· level" like the composer. */
function ModelPick({ model, level, onModel, onLevel }: { model: string; level: string; onModel: (m: string) => void; onLevel: (l: string) => void }) {
  return (
    <div className="@container flex w-[26.25rem] max-w-full min-w-0 justify-end">
      <ModelSelector current={model} models={MODELS} onSelect={onModel} level={level} supportedLevels={levelsOf(model)} onSelectLevel={onLevel} />
    </div>
  );
}

function RolesSection() {
  const [rows, setRows] = useState(ROLES);
  return (
    // Rows are direct children of the Section card, so each gets the card's divider + row padding.
    <>
      {rows.map((r, i) => (
        <Row key={r.role} testId={`role-row-${r.role}`} label={`@${r.role}`} help={`Agents, flows and skills that ask for @${r.role} use this model.`}>
          <ModelPick model={r.model} level={r.level}
            onModel={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, model: v } : x)))}
            onLevel={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, level: v } : x)))} />
        </Row>
      ))}
    </>
  );
}

function DefaultModelBody({ embed }: { embed: boolean; compact?: boolean }) {
  const [on, setOn] = useState(true);
  const [dm, setDm] = useState("anthropic/claude-sonnet-5-5");
  const [dl, setDl] = useState("medium");
  return (
    <>
      <PageHeader title="Default model & roles" description="The model pi uses unless something asks for a specific one." />
      <Section title="Default model" help="New sessions, the Model proxy and pi's own startup use it.">
        <Row label="Default model" keyName="defaultModel"><ModelPick model={dm} level={dl} onModel={setDm} onLevel={setDl} /></Row>
      </Section>
      {embed && on && (
        <Section title="Roles" help={<>Added by the <b>Roles</b> add-on. Every role uses the Default model until you pick one.</>} testId="embedded-roles">
          <RolesSection />
        </Section>
      )}
      {embed && (
        <Advanced count={1}>
          <Row label="Roles add-on" help="Added by the host for every embedded add-on: turn it off here without visiting Add-ons.">
            <Switch checked={on} onChange={setOn} label="Roles add-on" />
          </Row>
        </Advanced>
      )}
    </>
  );
}

function PluginPage({ title, description }: { title: string; description: ReactNode }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <Section title="Roles"><RolesSection /></Section>
    </>
  );
}

const ROLES_ITEM: NextItem = { id: "plugins/roles", label: "Model roles", icon: mdiAccountGroupOutline };
const ADDONS_WITH_ROLES: NextItem[] = [...ADDON_PAGES, { id: "plugins/roles", label: "Roles", icon: mdiPuzzle }].sort((a, b) => a.label.localeCompare(b.label));



/** Opens with `target` scrolled to the top of the page area (the reviewed part is below the fold). */
function ScrollTo({ target, children }: { target: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => { ref.current?.querySelector(`[data-testid="${target}"]`)?.scrollIntoView({ block: "start" }); }, [target]);
  return <div ref={ref}>{children}</div>;
}

const mock: Mock = {
  title: "Plugin settings placement - one API: addons | rail | embed (Roles as the example)",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <div style={{ height: H }}><NextSettings page="default-model" setup={null} children={<DefaultModelBody embed />} /></div>, fixtures, width: 1200, height: H,
    script: [{ say: "Roles, placed inside Default model & roles", target: '[data-testid="embedded-roles"]', act: "spot" }],
  },
  frames: [
    {
      title: "1. addons (default) - its own page in the Add-on settings group", width: 1200, fixtures,
      why: "The plugin declares nothing (placement: addons, the default). It gets its own page, listed A-Z in the folding Add-on settings group. Any plugin, first- or third-party.",
      current: (
        <Issue n={1} tip="Today: core hides Roles from this group by name (BUILT_IN_HOME_PLUGINS)" block>
          <div style={{ height: H }}><NextSettings page="default-model" setup={null} children={<DefaultModelBody embed />} /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Default placement: Add-on settings › Roles" block>
          <div style={{ height: H }}><NextSettings page="plugins/roles" crumb={{ group: "Add-on settings", label: "Roles" }} addonPages={ADDONS_WITH_ROLES} addonsOpen setup={null}
            children={<PluginPage title="Roles" description="Pick which model answers each @role." />} /></div>
        </Fix>
      ),
    },
    {
      title: "2. rail - its own entry in a rail group (Models)", width: 1200, fixtures,
      why: "The plugin declares placement: rail, group Models, label 'Model roles'. The same page, listed in the Models group after the built-in pages. First-party plugins and allowed groups only; today's nav hint is read as this.",
      current: (
        <Issue n={2} tip="Today: roles declares nav: models, but core overrides it by name" block>
          <div style={{ height: H }}><NextSettings page="default-model" setup={null} children={<DefaultModelBody embed />} /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={2} tip="Models › Model roles, declared by the plugin" block>
          <div style={{ height: H }}><NextSettings page="plugins/roles" crumb={{ group: "Models", label: "Model roles" }} railExtra={{ models: [ROLES_ITEM] }} setup={null}
            children={<PluginPage title="Model roles" description="Pick which model answers each @role. Agents, flows and skills ask for a role, not a model." />} /></div>
        </Fix>
      ),
    },
    {
      title: "3. embed - a section inside a core page (Default model & roles)", width: 1200, fixtures,
      why: "The plugin declares placement: embed, page Default model & roles, title 'Roles'. Its section renders inside that page; the host adds the 'Roles add-on' switch under Advanced and the search entries. Core never names the plugin.",
      current: (
        <Issue n={3} tip="Today: the same screen, but hard-coded (core looks up id 'roles')" block>
          <div style={{ height: H }}><NextSettings page="default-model" setup={null} children={<DefaultModelBody embed />} /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={3} tip="Same screen, declared by the plugin" block>
          <div style={{ height: H }}><NextSettings page="default-model" setup={null}
            children={<ScrollTo target="embedded-roles"><DefaultModelBody embed /></ScrollTo>} /></div>
        </Fix>
      ),
    },
    {
      title: "Rules shared by all three", width: 1200, fixtures,
      why: "One field, three kinds, the same rules.",
      proposed: (
        <div className="p-6 text-[13px] leading-relaxed text-[var(--text-primary)]" data-testid="placement-rules">
          <ul className="list-disc pl-5">
            <li>The plugin always keeps its own page; placement only decides where it is listed or shown.</li>
            <li><b>addons</b> is the default and needs nothing. <b>rail</b> and <b>embed</b> need a first-party plugin and an allowlisted group or page.</li>
            <li>An invalid placement falls back to <b>addons</b> with a warning, never an error.</li>
            <li><b>embed</b>: the host adds the add-on switch under Advanced and indexes the section for search.</li>
            <li>Today's nav hint still works and is read as <b>rail</b>.</li>
            <li>Core names no plugin; the plugin-boundary exceptions for roles / skill-atlas are removed.</li>
          </ul>
          <p className="mt-3 text-[var(--text-secondary)]">Roles would ship with <b>embed</b> on default-model (frame 3, the approved screen). Skill Atlas would ship with <b>embed</b> on library.</p>
          <p className="mt-1 text-[var(--text-secondary)]">Follow-up change: settings-plugin-page-placement-seam.</p>
        </div>
      ),
    },
  ],
};
export default mock;
