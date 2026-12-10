// Settings ▸ Library ▸ Skill search: the switch for search-only skills (change add-context-manager-skill-search).
// Current = REAL SettingsPanel "library" over the shared HAR, with Skill Atlas's TODAY manifest placement
// (`embed` on library) patched into the captured /api/plugins row (R2: the HAR predates that placement).
// Proposed = the same REAL SettingsPanel with one more bundled plugin, `skill-search-settings`, registered the
// way App.tsx registers plugins; its section is mock code built from the runtime settings kit and the host Save bar.
// The host renders the section title ("Skill search") and the Advanced "add-on" switch itself (EmbeddedPluginSections).
// Fixtures are shared by both panes of a frame, so /api/plugins adds the proposed row only in the pane whose
// tree marked itself proposed (each pane is its own document, so the flag never crosses panes).
// See change: add-context-manager-skill-search (specs/skill-search-settings, design D9).
import { type ExtraPlugin, SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { Section } from "@app/components/settings/kit/index.ts";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { Fix, type Fixtures, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { CONFIG_URL, type SkillSearchConfig, SkillSearchSettings, SkillSearchView } from "./SkillSearchSettings.tsx";

const H = 780;

// -- Data (real skill names and descriptions from this machine and this monorepo) ----------------
const DEFAULT_PINNED = ["plan-proposal", "ship-it", "ship-change", "doubt-driven-review", "scenario-design", "review-code", "systematic-debugging", "pi-dashboard", "browser"];
const PICKER: SkillSearchConfig["picker"] = [
  { name: "document-conversion", source: "global", description: "Convert between Markdown/AsciiDoc and DOCX/PDF formats with diagram support and round-trip editing" },
  { name: "mermaid-md-doctor", source: "global", description: "Detect and fix Mermaid diagrams in Markdown files that do not render" },
  { name: "session-log-analyzer", source: "global", description: "Retrospective analysis of a pi session log (JSONL under ~/.pi/agent/sessions/)" },
  { name: "skill-creator", source: "global", description: "Guide for creating effective skills" },
  { name: "system-architect", source: "global", description: "Architecture review and system design guidance" },
  { name: "web-scraper", source: "global", description: "Scrape web pages and convert HTML documentation to Markdown with asset localization" },
  { name: "browser", source: "@blackbelt-technology/pi-dashboard-extension", description: "Browser automation via the agent-browser CLI: drive websites or Electron apps" },
  { name: "pi-dashboard", source: "@blackbelt-technology/pi-dashboard-extension", description: "Monitor and control the pi-dashboard server" },
  { name: "project-init", source: "@blackbelt-technology/pi-dashboard-extension", description: "Initialise a project for pi and the dashboard" },
  { name: "canvas-webapp", source: "@blackbelt-technology/pi-dashboard-extension", description: "Build a web app shown in the dashboard canvas" },
  { name: "plan-proposal", source: "@blackbelt-technology/openspec-pipeline", description: "Base-branch planning orchestrator for an OpenSpec change" },
  { name: "ship-it", source: "@blackbelt-technology/openspec-pipeline", description: "Implementation-phase orchestrator for an OpenSpec change" },
  { name: "ship-change", source: "@blackbelt-technology/openspec-pipeline", description: "Ship an OpenSpec change after openspec-apply" },
  { name: "doubt-driven-review", source: "@blackbelt-technology/eng-disciplines", description: "In-flight adversarial check on a non-trivial decision before it stands" },
  { name: "scenario-design", source: "@blackbelt-technology/eng-disciplines", description: "Draft real-life test scenarios from a change or feature spec" },
  { name: "review-code", source: "@blackbelt-technology/eng-disciplines", description: "Review a diff before commit" },
  { name: "systematic-debugging", source: "@blackbelt-technology/eng-disciplines", description: "Find the root cause of a bug step by step" },
  { name: "Release_Notes", source: "global", description: "Draft release notes from merged PRs", invalid: "pi skill names use lowercase letters, digits and hyphens" },
];

function config(over: Partial<SkillSearchConfig> = {}): SkillSearchConfig {
  return {
    filePath: "~/.pi/dashboard/context_manager.json",
    skills: {},
    defaults: { enabled: false, pinned: DEFAULT_PINNED, hint: true },
    picker: PICKER,
    corrupt: false,
    contextManagerInstalled: true,
    envOverride: null,
    scanFailed: false,
    ...over,
  };
}

// -- Fixtures ----------------------------------------------------------------------------------
type Row = { id: string; claims: { slot: string; nav?: unknown; placement?: unknown; component?: string }[] };
const harPlugins = (): Row[] => {
  const e = (har as { entries: { path: string; body: string }[] }).entries.find((x) => x.path === "/api/plugins");
  return e ? ((JSON.parse(e.body) as { plugins: Row[] }).plugins ?? []) : [];
};
/** Skill Atlas as shipped today: `settings-section` placed `embed` on Library (skill-atlas-plugin/package.json). */
const todayRows = (): Row[] =>
  harPlugins().map((r) =>
    r.id !== "skill-atlas"
      ? r
      : { ...r, claims: r.claims.map((c) => (c.slot === "settings-section" ? { slot: c.slot, component: c.component, placement: { kind: "embed", page: "library", title: "Skill Atlas" } } : c)) },
  );
const CM_PKG = "@blackbelt-technology/pi-dashboard-context-manager";
const SSK_ROW = {
  id: "skill-search-settings", displayName: "Skill search", priority: 100, firstParty: true, hasServer: true, hasBridge: false, hasClient: true,
  claims: [{ slot: "settings-section", component: "SkillSearchSettings", placement: { kind: "embed", page: "library", title: "Skill search" } }],
  requires: { piExtensions: [CM_PKG] }, dependsOn: [], dependents: [],
  status: {
    id: "skill-search-settings", displayName: "Skill search", enabled: true, loaded: true, claims: 1, source: "workspace",
    requirements: { piExtensions: [CM_PKG], binaries: [], services: [], paths: [] }, missingRequirements: [], client: { delivery: "bundled" },
  },
};

/** Set by the Proposed tree before the panel fetches (per pane document). */
const pane = { proposed: false };
function ProposedSide({ children }: { children: ReactNode }) {
  pane.proposed = true;
  return <>{children}</>;
}

/** Fixtures for both panes; the proposed row and config route exist only in the proposed pane. */
const fx = (file: SkillSearchConfig["skills"] = {}, forceProposed = false) => (): Fixtures => {
  let cfg = config({ skills: file });
  return {
    http: {
      "GET /api/plugins": () => ({ success: true, plugins: forceProposed || pane.proposed ? [...todayRows(), SSK_ROW] : todayRows() }),
      [`GET ${CONFIG_URL}`]: () => cfg,
      [`PUT ${CONFIG_URL}`]: (r) => {
        cfg = { ...cfg, skills: r.json() as SkillSearchConfig["skills"] };
        return cfg;
      },
    },
    har,
  };
};

// -- Proposed plugin registration --------------------------------------------------------------
const claim = (Component: () => ReactNode): ExtraPlugin => ({
  id: "skill-search-settings",
  displayName: "Skill search",
  claims: [{ pluginId: "skill-search-settings", priority: 100, slot: "settings-section", Component } as ExtraPlugin["claims"][number]],
});
const PLAIN = [claim(() => <SkillSearchSettings />)];
const RINGED = [claim(() => <SkillSearchSettings ring={(n) => <Fix n={1} tip="New: switch for search-only skills" block>{n}</Fix>} />)];

const proposedPage = (extra: readonly ExtraPlugin[], page = "library", path?: string) => (
  <ProposedSide>
    <SettingsPage page={page} path={path} extraPlugins={extra} />
  </ProposedSide>
);

// -- Standalone states (the host's titled embed Section around the plugin view) ------------------
const noop = () => {};
function State({ cfg, n, tip }: { cfg: SkillSearchConfig; n?: number; tip?: string }) {
  const body = <SkillSearchView cfg={cfg} draft={cfg.skills} setDraft={noop} />;
  return (
    <ThemeProvider>
      <I18nProvider>
        <div className="bg-[var(--bg-primary)] p-6 text-[var(--text-primary)]" style={{ width: 808 }}>
          <Section title="Skill search">{n ? <Fix n={n} tip={tip ?? ""} block>{body}</Fix> : body}</Section>
        </div>
      </I18nProvider>
    </ThemeProvider>
  );
}

const mock: Mock = {
  title: "Library - Skill search settings",
  category: "Settings",
  change: "add-context-manager-skill-search",
  locate: {
    page: proposedPage(PLAIN, "general"),
    fixtures: fx({}, true),
    width: 1200,
    height: H,
    script: [
      { say: "Open Library", target: '[data-testid="nav-library"]', act: "click", expect: "ssk-section" },
      { say: "the Skill search section", target: "ssk-section", act: "spot" },
    ],
    phone: {
      // Opens on Settings > Library: the phone settings list did not mount inside the 375 px pane here.
      page: proposedPage(PLAIN),
      fixtures: fx({}, true),
      script: [{ say: "Library: the Skill search section", target: "ssk-section", act: "spot" }],
    },
  },
  frames: [
    {
      title: "Library - Skill search section",
      width: 1200,
      fixtures: fx(),
      why: "Today nothing turns the 88K-character skill list off. Proposed: a section beside Skill Atlas, off by default.",
      current: <SettingsPage page="library" />,
      proposed: proposedPage(RINGED),
    },
    {
      title: "Turn it on and save",
      width: 1200,
      fixtures: fx(),
      why: "The switch is buffered like every settings field: the host Save bar writes only the skills object.",
      script: [
        { say: "Turn search-only skills on", target: "ssk-enabled", act: "click", expect: (d) => d.querySelector('[data-testid="ssk-hint"]')?.hasAttribute("disabled") === false },
        { say: "Save", target: "save-btn", act: "click" },
        { say: "Saved: the switch shows Changed", target: "ssk-enabled-state", act: "spot" },
      ],
      proposed: proposedPage(PLAIN),
    },
    {
      title: "Pin skills",
      width: 1200,
      fixtures: fx({ enabled: true }),
      why: "Pins come from the global skill list with descriptions; a project skill is pinned by typing its name.",
      script: [
        { say: "Search the skill list", target: "ssk-pin-input", act: "type", text: "scrape", expect: "ssk-opt-web-scraper" },
        { say: "Pin web-scraper", target: "ssk-opt-web-scraper", act: "click", expect: "ssk-chip-web-scraper" },
        { say: "Type a project skill", target: "ssk-pin-input", act: "type", text: "release-cut", expect: "ssk-opt-free" },
        { say: "Pin it by name", target: "ssk-opt-free", act: "click", expect: "ssk-chip-release-cut" },
        { say: "Unpin browser", target: "ssk-unpin-browser", act: "click" },
        { say: "A name pi would reject", target: "ssk-pin-input", act: "type", text: "Release_Notes" },
        { say: "Press Enter", target: "ssk-pin-input", act: "press", key: "Enter", expect: "ssk-pin-error" },
        { say: "Explained, not saved", target: "ssk-pin-error", act: "spot" },
      ],
      proposed: proposedPage(PLAIN),
    },
    {
      title: "Library - phone",
      phone: true,
      fixtures: fx({ enabled: true }),
      why: "One column at 375 px: chips wrap, the picker list spans the field, targets stay at least 24 px.",
      proposed: proposedPage(PLAIN),
    },
    {
      title: "Section states",
      why: "Each state says what happened and what to do (NN/g error-message guidelines).",
      steps: [
        { label: "off (default)", proposed: <State cfg={config()} /> },
        { label: "extension missing", proposed: <State cfg={config({ contextManagerInstalled: false })} n={2} tip="Says why nothing happens" /> },
        { label: "server env wins", proposed: <State cfg={config({ envOverride: "0", skills: { enabled: true } })} n={3} tip="Names the variable that wins" /> },
        { label: "file is broken", proposed: <State cfg={config({ corrupt: true })} n={4} tip="Read-only until the file is fixed" /> },
        { label: "skill list unreadable", proposed: <State cfg={config({ scanFailed: true, picker: [], skills: { enabled: true } })} n={5} tip="Typing a name still works" /> },
      ],
    },
  ],
};
export default mock;
