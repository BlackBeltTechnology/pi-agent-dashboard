// Settings redesign polish (2026-12-09): the gaps found walking the shipped Settings redesign.
// One frame per finding. Current = the REAL SettingsPanel (via @locate/settings-page.tsx) or the real section;
// Proposed = mock composition from the real settings kit (@app/components/settings/kit) — tokens only.
//  1 Restart reachable from every page while a restart is pending (header pill)
//  2 Search finds plugin settings fields, not only plugin page titles
//  3 Agent instructions: empty page gets a Create action
//  4 Session cards: smaller side-by-side preview that shows every row change
//  5 Folder access › Stop asking: "Where" offers real folders, Global last
//  6 Sessions › Retry: calmer section (readable units, one summary line, provider controls under Advanced)
//  7 Default model & roles: role rows wrap mid-word; columns misaligned; redundant chips
import { RetrySettingsSection } from "@app/components/settings/RetrySettingsSection.tsx";
import { SessionCardsPreview } from "@app/components/settings/pages/SessionCardsPreview.tsx";
import { Advanced, BTN, BTN_PRIMARY, CONTROL, HelpTip, NumberInput, PageHeader, Row, Section, Switch } from "@app/components/settings/kit/index.ts";
import har from "@locate/settings.har.json";
import { PLUGIN_REGISTRY } from "@app/generated/plugin-registry.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { CardSectionsProvider } from "@app/lib/state/CardSectionsContext.tsx";
import { createSlotRegistry, CurrentPluginLayer, initPluginConfigs, PluginContextProvider } from "@rt/host.ts";
import { BuiltInRolesSettings } from "../../../../../packages/roles-plugin/src/RolesSettingsSection.tsx";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { SettingsPage } from "@locate/settings-page.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { mdiCheck, mdiChevronDown, mdiEarth, mdiFolderOutline, mdiFolderPlusOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const fixtures = (): Fixtures => ({ http: {}, har });
// Window size AFTER change settings-window-viewport-size lands (accepted mock 2026-12-09-settings-window-bigger),
// at a 1920 x 1080 browser: width min(1360, max(85vw, 1040)) = 1360, height min(88vh, 900) = 900, page column 880.
// Both panes use it, so each frame shows only this change's difference.
const W = 1360;
const H = 900;
/** Mock-only: widen SettingsPanel's page column (max-w-[760px]) to 880 px, as that change does. */
const COLUMN_CSS = '[data-mock-win] [data-testid="settings-content"] .max-w-\\[760px\\] { max-width: 880px; }';

/** Element inside `root` found by `find` once the (lazy) settings page has mounted. */
function useTarget(root: RefObject<HTMLDivElement | null>, find: (r: HTMLElement) => HTMLElement | null | undefined) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const look = () => {
      const e = root.current ? find(root.current) : null;
      if (e) { e.style.position = "relative"; setEl(e); } else t = setTimeout(look, 100);
    };
    look();
    return () => clearTimeout(t);
  }, [root, find]);
  return el;
}
/** Portals keep the React context of where they are created (outside SettingsPage), so give proposed bodies
 *  the same app providers SettingsPage mounts (plugin claims, ui primitives, i18n). Mirrors _locate/settings-page.tsx. */
const primitives = createHostPrimitiveRegistry();
const registry = (() => {
  const r = createSlotRegistry();
  for (const e of PLUGIN_REGISTRY) {
    r.registerPlugin({ id: e.manifest.id, displayName: e.manifest.displayName, eventTypes: e.manifest.eventTypes, cardSections: e.manifest.cardSections, toolCallCategories: e.manifest.toolCallCategories });
    for (const c of e.claims) r.addClaim(c);
  }
  return r;
})();
function AppProviders({ children }: { children: ReactNode }) {
  return (
    <UiPrimitiveProvider value={primitives}>
      <I18nProvider>
        <PluginContextProvider registry={registry} sessions={[]}>{children}</PluginContextProvider>
      </I18nProvider>
    </UiPrimitiveProvider>
  );
}

/** Mock-only: the real page with every info card removed (what item 12 proposes). */
const NO_INFO_CSS = '[data-mock-noinfo] [data-testid="settings-content"] [class*="severity-info-bg"], [data-mock-noinfo] [data-testid="settings-content"] div:has(> [class*="severity-info-bg"]:only-child) { display: none !important; }';

/** Mock-only: proposed panes drop the header's "Esc to close" hint (item 13). */
const NO_ESC_CSS = '[data-mock-proposed] [data-testid="settings-esc-hint"] { visibility: hidden; }';

const findContent = (r: HTMLElement) => r.querySelector<HTMLElement>('[data-testid="settings-content"]');
const findRail = (r: HTMLElement) => r.querySelector<HTMLElement>('[data-testid="settings-search"]')?.closest<HTMLElement>("nav");

/**
 * The Settings window at a fixed size, opened at `page` (the REAL SettingsPanel).
 * `body` replaces the page content (rail + header stay real), `rail` replaces the rail, `overlay` sits on top.
 */
function Win({ page, overlay, body, rail, noInfo, proposed }: { page: string; overlay?: ReactNode; body?: ReactNode; rail?: ReactNode; noInfo?: boolean; proposed?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const content = useTarget(root, findContent);
  const nav = useTarget(root, findRail);
  const cover = "absolute inset-0 z-20 overflow-auto bg-[var(--bg-primary)] text-[var(--text-primary)]";
  return (
    <div ref={root} data-mock-win="" data-mock-noinfo={noInfo ? "" : undefined} data-mock-proposed={proposed ? "" : undefined} style={{ width: W, height: H }} className="relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl">
      <style>{COLUMN_CSS}</style>
      {noInfo && <style>{NO_INFO_CSS}</style>}
      {proposed && <style>{NO_ESC_CSS}</style>}
      <SettingsPage page={page} />
      {body && content && createPortal(<div className={cover}><AppProviders>{body}</AppProviders></div>, content)}
      {rail && nav && createPortal(<div className={`${cover} bg-[var(--bg-secondary)]`}><AppProviders>{rail}</AppProviders></div>, nav)}
      {overlay}
    </div>
  );
}

/** A settings content column: fills the window's content area (`width` = standalone, outside a window). */
function Body({ children, width, wide }: { children: ReactNode; width?: number; wide?: boolean }) {
  return (
    <div className="bg-[var(--bg-primary)] px-8 py-6 text-[var(--text-primary)]" style={width ? { width } : undefined}>
      <div className={`flex flex-col gap-5 ${width ? "" : wide ? "max-w-[1080px]" : "max-w-[880px]"}`}>{children}</div>
    </div>
  );
}

const muted = "text-[12px] text-[var(--text-secondary)]";

/* ------------------------------------------------------------------ 1 Restart */

function RestartPill() {
  return (
    <div className="flex items-center gap-2 rounded-full border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] py-0.5 pl-2.5 pr-0.5 text-[12px] font-semibold text-[var(--severity-warning-fg)]" data-testid="settings-header-restart">
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--severity-warning-fg)]" aria-hidden />
      Dashboard restart needed
      <button type="button" className="focus-ring rounded-full bg-[var(--accent-solid)] px-2.5 py-0.5 text-[12px] font-semibold text-white">Restart now</button>
    </div>
  );
}

const restartFrame = {
  title: "Restart - reachable from every page while one is pending",
  width: W + 40,
  fixtures,
  why: "Restart lives only at the bottom of System › Server. When a saved change needs it, the header says so on every page.",
  current: (
    <Issue n={1} tip="No Restart outside System › Server" block>
      <Win page="chat" />
    </Issue>
  ),
  proposed: (
    <Win proposed page="chat" overlay={<div className="absolute right-[16px] top-[12px] z-30"><Fix n={1} tip="Shown while server says restart pending">
      <RestartPill />
    </Fix></div>} />
  ),
};

/* ------------------------------------------------------------------- 2 Search */

const SEARCH_Q = "inherit context";

function SearchResults() {
  const hit = (label: string, where: string, key?: string) => (
    <div className="flex flex-col gap-0.5 rounded-md px-2 py-1.5 hover:bg-[var(--bg-hover)]">
      <span className="text-[13px] font-semibold text-[var(--text-primary)]">{label}</span>
      <span className={muted}>{where}{key && <> · <code className="font-mono text-[11px]">{key}</code></>}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className={`${CONTROL} flex items-center`}>{SEARCH_Q}</div>
      <div className={`${muted} pb-3`}>2 results</div>
      <Fix n={2} tip="Plugin fields, from the manifest">
        <div className="flex flex-col pt-2">
          <div className="px-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Add-ons › Subagents</div>
          {hit("Inherit parent context", "Subagents", "inheritContext")}
          {hit("Context size limit", "Subagents", "maxChars")}
        </div>
      </Fix>
    </div>
  );
}

const searchFrame = {
  title: "Search - finds settings inside plugin pages",
  width: W + 40,
  fixtures,
  why: "Search knows plugin pages by title only, so a plugin's own fields are never found.",
  side: "current" as const,
  current: (
    <Issue n={2} tip="Plugin settings are never found" block>
      <Win page="chat" />
    </Issue>
  ),
  proposed: <Win proposed page="chat" rail={<SearchResults />} />,
  script: [
    { say: "Search for a plugin setting", target: "settings-search", act: "type" as const, text: SEARCH_Q },
    { say: "No result for a setting that exists on the Subagents page", target: "settings-search-results", act: "spot" as const },
  ],
};

/* ------------------------------------------------------- 3 Agent instructions */

function InstructionsEmpty() {
  const [start, setStart] = useState("blank");
  return (
    <Body>
      <PageHeader title="Agent instructions" description="Rules pi reads at the start of every session, in every folder." />
      <Fix n={3} tip="Create button; Save writes the file">
        <div className="flex flex-col items-start gap-3 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-5">
          <div className="text-[15px] font-semibold">No global instructions yet</div>
          <p className={`m-0 ${muted} text-[13px]`}>
            pi reads <code className="font-mono">~/.pi/agent/AGENTS.md</code> in every session, in every folder. Use it for rules you always want: tone, tools to prefer, things never to do.
          </p>
          <div className="flex items-center gap-4 text-[13px]">
            <label className="flex items-center gap-1.5"><input type="radio" checked={start === "blank"} onChange={() => setStart("blank")} /> Blank file</label>
            <label className="flex items-center gap-1.5"><input type="radio" checked={start === "starter"} onChange={() => setStart("starter")} /> Start from an example</label>
          </div>
          <button type="button" className={BTN_PRIMARY}>Create AGENTS.md</button>
        </div>
      </Fix>
    </Body>
  );
}

const instructionsFrame = {
  title: "Agent instructions - the empty page can create the file",
  width: W + 40,
  fixtures,
  why: "With no ~/.pi/agent/AGENTS.md the page shows two empty boxes and offers no action.",
  current: (
    <Issue n={3} tip="No way to create the file" block>
      <Win page="agent-instructions" />
    </Issue>
  ),
  proposed: <Win proposed page="agent-instructions" body={<InstructionsEmpty />} />,
};

/* ------------------------------------------------------------ 4 Session cards */

/** Rows that today's preview reacts to, plus two it ignores (marked) so the reviewer sees the bug next to the fix. */
const CARD_ROWS: ReadonlyArray<[id: string, label: string, works: boolean]> = [
  ["folder-git", "Git row", true],
  ["folder-create", "Create buttons", true],
  ["folder-ended", "Ended sessions row", true],
  ["tags", "Tags", true],
  ["openspec", "OpenSpec change", false],
  ["memory", "Memory", false],
];

/** Live: the switches drive the REAL preview through a local CardSectionsProvider, so they respond here. */
function CardsSideBySide() {
  const [off, setOff] = useState<Record<string, boolean>>({});
  const prefs = { global: Object.fromEntries(Object.entries(off).filter(([, v]) => v).map(([k]) => [k, false])) };
  return (
    <Body wide>
      <PageHeader title="Session cards" description="What session cards and folder cards show." />
      <div className="flex items-start gap-5">
        <div className="min-w-0 flex-1">
          <Section title="Card rows">
            {CARD_ROWS.map(([id, label, works]) => (
              <Row key={id} label={label} note={works ? undefined : "Today: the preview ignores this row (bug)"} noteTone={works ? "muted" : "warning"}>
                <Switch label={label} checked={!off[id]} onChange={(v) => setOff((o) => ({ ...o, [id]: !v }))} />
              </Row>
            ))}
          </Section>
        </div>
        <div className="sticky top-0 w-[380px] shrink-0">
          <Fix n={4} tip="Live preview beside rows; all rows work">
            <div style={{ zoom: 0.76, width: 500 }}>
              <CardSectionsProvider value={{ prefs, connected: true }}>
                <SessionCardsPreview label="Global" />
              </CardSectionsProvider>
            </div>
          </Fix>
        </div>
      </div>
    </Body>
  );
}

const cardsFrame = {
  title: "Session cards - smaller preview beside the rows, every row visible",
  width: W + 40,
  fixtures,
  why: "The pinned preview takes half the window, and half the switches do not change it at all.",
  current: (
    <Issue n={4} tip="8 of 16 switches don't change it" block>
      <Win page="session-cards" />
    </Issue>
  ),
  proposed: <Win proposed page="session-cards" body={<CardsSideBySide />} />,
};

/* ------------------------------------------------------------- 5 Stop asking */

const FOLDERS: ReadonlyArray<{ name: string; path: string; group: string }> = [
  { name: "pi-agent-dashboard", path: "~/Projects/Pi-Packages", group: "Open sessions" },
  { name: "pi-skills", path: "~/Projects", group: "Open sessions" },
  { name: "flow-engine", path: "~/Projects/Pi-Packages", group: "Pinned" },
];

/** Where = a folder picker button (not a native select); the menu shows folders with their parent path. */
function WhereSelect() {
  const item = "flex min-h-[32px] items-center gap-2 rounded-md px-2 text-[13px] hover:bg-[var(--bg-hover)]";
  return (
    <Body>
      <PageHeader title="Folder access" description="What pi may touch without asking, and for how long." />
      <Section title="Stop asking" help="For a set time, pi stops asking before it uses files in the folder you pick. Sudo and other folders still ask.">
        <Row label="Stop asking for a while">
          <div className="relative">
            <Fix n={5} tip="Real folders first, Global last">
              <button type="button" aria-haspopup="listbox" aria-expanded className={`${CONTROL} flex w-56 items-center gap-2 text-left`}>
                <Icon path={mdiFolderOutline} size={0.65} className="shrink-0 text-[var(--text-secondary)]" />
                <span className="min-w-0 flex-1 truncate">pi-agent-dashboard</span>
                <Icon path={mdiChevronDown} size={0.65} className="shrink-0 text-[var(--text-secondary)]" />
              </button>
            </Fix>
            <div role="listbox" aria-label="Where" className="absolute left-0 top-full z-10 mt-1 w-72 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 shadow-lg">
              {["Open sessions", "Pinned"].map((g) => (
                <div key={g}>
                  <div className="px-2 pb-0.5 pt-1.5 text-[11px] text-[var(--text-secondary)]">{g}</div>
                  {FOLDERS.filter((f) => f.group === g).map((f, i) => (
                    <div key={f.name} role="option" aria-selected={g === "Open sessions" && i === 0} className={item}>
                      <Icon path={mdiFolderOutline} size={0.65} className="shrink-0 text-[var(--text-secondary)]" />
                      <span className="min-w-0 flex-1 truncate">{f.name} <span className="text-[11px] text-[var(--text-secondary)]">{f.path}</span></span>
                      {g === "Open sessions" && i === 0 && <Icon path={mdiCheck} size={0.6} className="shrink-0 text-[var(--accent-primary)]" />}
                    </div>
                  ))}
                </div>
              ))}
              <div className={item}><Icon path={mdiFolderPlusOutline} size={0.65} className="shrink-0 text-[var(--text-secondary)]" />Pick a folder…</div>
              <div className="my-1 border-t border-[var(--border-secondary)]" />
              <div className={`${item} text-[var(--severity-warning-fg)]`}><Icon path={mdiEarth} size={0.65} className="shrink-0" />Every folder</div>
            </div>
          </div>
          <select aria-label="For how long" className={`${CONTROL} w-28`} defaultValue="15"><option value="15">15 min</option></select>
          <button type="button" className={BTN}>Start</button>
        </Row>
      </Section>
      <div className="h-[200px]" aria-hidden />
    </Body>
  );
}

const stopAskingFrame = {
  title: "Folder access › Stop asking - Where offers real folders",
  width: W + 40,
  fixtures,
  why: "Opened without a selected session, Where offers only a blank placeholder and Global.",
  current: (
    <Issue n={5} tip="No session selected: only Global" block>
      <Win page="folder-access" />
    </Issue>
  ),
  proposed: <Win proposed page="folder-access" body={<WhereSelect />} />,
};

/* ------------------------------------------------------------------- 6 Retry */

const POLICY = { enabled: true, maxRetries: 18, baseDelayMs: 901, maxAgentDelayMs: 3_000_000, provider: { maxRetries: 0, maxRetryDelayMs: 60_000 } };
const loadPolicy = async () => POLICY as never;
const savePolicy = async () => ({ policy: POLICY, reloadedSessions: 0 }) as never;

function RetryCalm() {
  return (
    <Body width={880}>
      <Section title="Retry" help="pi tries again after short-lived provider errors such as overload or a dropped connection. pi's own setting: also applies to pi sessions started outside the dashboard; saving reloads connected sessions.">
        <Row label="Retry when the provider fails" keyName="retry.enabled">
          <Switch label="Retry when the provider fails" checked onChange={() => {}} />
        </Row>
        <Fix n={6} tip="Readable units, one summary line">
          <div className="flex flex-col gap-2 !py-3">
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex flex-col gap-1 text-[12px] font-semibold">Tries<NumberInput label="Tries" value="18" /></label>
              <label className="flex flex-col gap-1 text-[12px] font-semibold">First wait<NumberInput label="First wait" value="0.9" unit="s" /></label>
              <label className="flex flex-col gap-1 text-[12px] font-semibold">Longest wait<NumberInput label="Longest wait" value="50" unit="min" /></label>
            </div>
            <div className={muted}>
              Gives up after about <b className="text-[var(--text-primary)]">6 h</b> · waits double from 0.9 s, capped at 50 min from try 13
            </div>
          </div>
        </Fix>
        <Fix n={7} tip="Rare controls under Advanced">
          <Advanced count={3} label="Provider request controls">
            <Row label="Request timeout" indent><NumberInput label="Request timeout" value="" placeholder="SDK default" unit="s" /></Row>
          </Advanced>
        </Fix>
      </Section>
    </Body>
  );
}

const retryFrame = {
  title: "Sessions › Retry - calmer, readable units",
  width: W + 40,
  fixtures,
  why: "Retry stacks 4 rows, a grey schedule box, a blue cap notice and a scope note; waits are typed in raw milliseconds.",
  current: (
    <Issue n={6} tip="Raw ms and three stacked notes" block>
      <div className="bg-[var(--bg-primary)] p-6" style={{ width: 880 }}>
        <RetrySettingsSection load={loadPolicy} save={savePolicy} />
      </div>
    </Issue>
  ),
  proposed: <RetryCalm />,
};

/* ------------------------------------------------------------------- 7 Roles */

// Mock-only: seed the roles plugin config with the reported role list so the REAL roles section
// (embedded on Default model & roles) renders the wrapping rows. Shape = BuiltinsConfig in RolesSettingsSection.tsx.
const LV = ["off", "low", "medium", "high"];
initPluginConfigs({
  roles: {
    builtinRoleNames: ["planning", "vision", "research", "naming", "review"],
    roles: {
      planning: "anthropic/claude-opus-5-5:medium", vision: "anthropic/claude-haiku-5-5:low", research: "anthropic/claude-sonnet-5-5",
      naming: "anthropic/claude-haiku-5-5", review: "anthropic/claude-sonnet-5-5", decision: "anthropic/claude-haiku-5-5:low",
      explore: "anthropic/claude-haiku-5-5", free: "ocg/deepseek-v4.1-flash", "propose-review-1": "ocg/deepseek-v4.1-flash",
      "propose-review-2": "ocg/glm-5.3-flash", validate: "anthropic/claude-opus-5-5",
    },
    presets: [{ name: "Anthropic", roles: {} }, { name: "Proxy", roles: {} }],
    activePreset: "Anthropic",
    models: [
      { provider: "anthropic", id: "claude-opus-5-5", supportedThinkingLevels: LV },
      { provider: "anthropic", id: "claude-sonnet-5-5", supportedThinkingLevels: LV },
      { provider: "anthropic", id: "claude-haiku-5-5", supportedThinkingLevels: LV },
      { provider: "ocg", id: "deepseek-v4.1-flash" },
      { provider: "ocg", id: "glm-5.3-flash" },
    ],
  },
});

const ROLES: ReadonlyArray<{ role: string; desc?: string; model: string; level: string; custom?: boolean }> = [
  { role: "planning", desc: "Plans before code is written", model: "Claude Opus 5.5", level: "medium" },
  { role: "vision", desc: "Reads screenshots", model: "Claude Haiku 5.5", level: "low" },
  { role: "research", desc: "Reads docs and the web", model: "Claude Sonnet 5.5", level: "off" },
  { role: "naming", desc: "Names new sessions", model: "Claude Haiku 5.5", level: "off" },
  { role: "review", desc: "Reviews diffs", model: "Claude Sonnet 5.5", level: "off" },
  { role: "decision", model: "Claude Haiku 5.5", level: "low", custom: true },
  { role: "explore", model: "Claude Haiku 5.5", level: "off", custom: true },
  { role: "free", model: "ocg/deepseek-v4.1-flash", level: "off", custom: true },
  { role: "propose-review-1", model: "ocg/deepseek-v4.1-flash", level: "off", custom: true },
  { role: "propose-review-2", model: "ocg/glm-5.3-flash", level: "off", custom: true },
  { role: "validate", model: "Claude Opus 5.5", level: "off", custom: true },
];

const ModelChip = ({ model, level }: { model: string; level: string }) => (
  <button type="button" className="focus-ring whitespace-nowrap rounded px-2 py-1 font-mono text-[13px] hover:bg-[var(--bg-hover)]">{model} · {level} ⌄</button>
);

/** Today's REAL roles section (the plugin's own component), with the seeded role list. */
function RolesToday() {
  return (
    <Body>
      <PageHeader title="Default model & roles" description="The model pi uses unless something asks for a specific one." />
      <Section title="Roles">
        <div className="!py-0">
          <CurrentPluginLayer pluginId="roles"><BuiltInRolesSettings /></CurrentPluginLayer>
        </div>
      </Section>
    </Body>
  );
}

/** Browser-style tabs: each preset is a tab; the selected tab joins the card under it (the "page" = that preset's roles). */
function PresetTabStrip({ tab, setTab, active }: { tab: string; setTab: (p: string) => void; active: string }) {
  return (
    <div role="tablist" aria-label="Presets" className="flex items-end gap-1 pl-2">
      {["Anthropic", "Proxy"].map((p) => {
        const on = tab === p;
        return (
          <button key={p} type="button" role="tab" aria-selected={on} onClick={() => setTab(p)}
            className={`focus-ring relative -mb-px flex min-h-[34px] items-center gap-1.5 rounded-t-lg border px-4 text-[13px] font-semibold ${on
              ? "z-10 border-[var(--border-secondary)] border-b-transparent bg-[var(--bg-secondary)] text-[var(--text-primary)]"
              : "border-transparent bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
            {p === active && <span aria-label="In use" title="In use" className="h-1.5 w-1.5 rounded-full bg-[var(--severity-success-fg)]" />}
            {p}
          </button>
        );
      })}
      <button type="button" aria-label="New preset" title="New preset" className="focus-ring mb-1 flex h-7 w-7 items-center justify-center rounded-md text-[16px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">+</button>
    </div>
  );
}

/** Proxy preset's roles differ, so switching tabs visibly changes the page under it. */
const PROXY: Record<string, string> = { planning: "proxy/opus-5-5", vision: "proxy/haiku-5-5", research: "proxy/sonnet-5-5", naming: "proxy/haiku-5-5", review: "proxy/sonnet-5-5" };

function RoleRows() {
  const [tab, setTab] = useState("Anthropic");
  const active = "Anthropic";
  return (
    <Body>
      <PageHeader title="Default model & roles" description="The model pi uses unless something asks for a specific one." />
      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Roles</h3>
        <Fix n={17} block tip="Presets are tabs over their roles">
        <div className="pt-1">
            <PresetTabStrip tab={tab} setTab={setTab} active={active} />
        <div className="rounded-lg rounded-tl-none border border-[var(--border-secondary)] bg-[var(--bg-secondary)]">
          <div className="flex min-h-[40px] items-center gap-3 border-b border-[var(--border-secondary)] px-3 py-1.5">
            {tab === active
              ? <span className={muted}>In use. Changes apply to new sessions.</span>
              : <><span className={muted}>Not in use. Edits stay in {tab}.</span><button type="button" className={`${BTN_PRIMARY} ml-auto !min-h-[28px]`}>Use this preset</button></>}
          </div>
          <div>
            <div className="flex flex-col px-3 pb-1">
              {ROLES.map((r, i) => (
                <div key={r.role}>
                  {(i === 0 || i === 5) && <div className="pb-1 pt-3 text-[12px] font-semibold text-[var(--text-secondary)]">{i === 0 ? "Built-in" : "Custom"}</div>}
                  <div className="grid min-h-[44px] grid-cols-[minmax(0,1fr)_auto_32px] items-center gap-3 border-b border-[var(--border-secondary)] py-1.5 last:border-0">
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <code className="truncate whitespace-nowrap font-mono text-[13px] font-semibold" title={`@${r.role}`}>@{r.role}</code>
                        <HelpTip label={`@${r.role}`}>{r.desc ?? "Custom role. Flows and agents ask for it as @" + r.role + "."}</HelpTip>
                      </div>
                      {r.desc && <div className={muted}>{r.desc}</div>}
                    </div>
                    {i === 0 ? (
                      <Fix n={9} tip="One grid; no :low, no Own model">
                        <ModelChip model={tab === "Proxy" && PROXY[r.role] ? PROXY[r.role] : r.model} level={r.level} />
                      </Fix>
                    ) : <ModelChip model={tab === "Proxy" && PROXY[r.role] ? PROXY[r.role] : r.model} level={r.level} />}
                    {r.custom
                      ? <button type="button" aria-label={`Remove custom role @${r.role}`} className="focus-ring flex h-8 w-8 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">×</button>
                      : <span aria-hidden />}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        </div>
        </Fix>
      </div>
    </Body>
  );
}

const rolesFrame = {
  title: "Default model & roles - role rows wrap and misalign",
  width: W + 40,
  fixtures,
  why: "A fixed 420 px model column squeezes names: @decision and :low wrap mid-word; custom rows shift left by the × column.",
  current: (
    <Issue n={8} tip="Names wrap, columns misalign" block>
      <Win page="default-model" body={<RolesToday />} />
    </Issue>
  ),
  proposed: <Win proposed page="default-model" body={<RoleRows />} />,
};

/* -------------------------------------------------------------- 8 Skill atlas */

function AtlasRow() {
  return (
    <Body>
      <PageHeader title="Library" description="Skills, agents, prompt templates and terminal themes that pi can load." />
      <Section title="Skill atlas">
        <Fix n={10} tip="One compact row, one Open atlas">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold">Every skill pi loads, as a relation graph</div>
              <div className={muted}>4 skills · 9 links · global</div>
            </div>
            <button type="button" aria-label="Refresh" className={BTN}>↻</button>
            <button type="button" className={BTN}>Open atlas →</button>
          </div>
        </Fix>
      </Section>
    </Body>
  );
}

const atlasFrame = {
  title: "Library › Skill atlas - one compact row",
  width: W + 40,
  fixtures,
  why: "The atlas shows twice: a row with Open atlas, then a large card with a legend, chips and a second Open atlas.",
  current: (
    <Issue n={10} tip="Atlas shown twice" block>
      <Win page="library" />
    </Issue>
  ),
  proposed: <Win proposed page="library" body={<AtlasRow />} />,
};

/* ------------------------------------------------- 9 Default model thinking */

function DefaultModelRow() {
  return (
    <Body>
      <PageHeader title="Default model & roles" description="The model pi uses unless something asks for a specific one." />
      <Section title="Default model">
        <Row label="Default model" help="Pick a model or a role. A role brings its own thinking level.">
          <Fix n={11} tip="Thinking level inside the selector">
            <button type="button" className="focus-ring flex items-center gap-2 rounded px-2 py-1 hover:bg-[var(--bg-hover)]">
              <code className="rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-1.5 font-mono text-[12px] font-semibold">@planning</code>
              <span className="font-mono text-[13px]">claude-opus-5-5 · medium</span>
              <span aria-hidden>⌄</span>
            </button>
          </Fix>
        </Row>
      </Section>
    </Body>
  );
}

const defaultModelFrame = {
  title: "Default model - thinking level inside the selector",
  width: W + 40,
  fixtures,
  why: "With a role selected the Thinking level row does nothing: the role ref already carries the level.",
  current: (
    <Issue n={11} tip="Thinking row does nothing with a role" block>
      <Win page="default-model" />
    </Issue>
  ),
  proposed: <Win proposed page="default-model" body={<DefaultModelRow />} />,
};

/* -------------------------------------------------------- 10 Developer banner */

function DeveloperNoBanner() {
  return (
    <Body>
      <Fix n={12} tip="No warning banner">
        <PageHeader title="Developer" description="Tools for building pi and its add-ons." />
      </Fix>
      <Section title="Build">
        <Row label="Rebuild when pi reloads"><Switch label="Rebuild when pi reloads" checked={false} onChange={() => {}} /></Row>
        <Row label="Keep a log per session"><Switch label="Keep a log per session" checked={false} onChange={() => {}} /></Row>
      </Section>
    </Body>
  );
}

const developerFrame = {
  title: "Developer - no warning banner",
  width: W + 40,
  fixtures,
  why: "A warning banner tells someone who chose the Developer page that it is for developers.",
  current: (
    <Issue n={12} tip="Warning banner nobody needs" block>
      <Win page="developer" />
    </Issue>
  ),
  proposed: <Win proposed page="developer" body={<DeveloperNoBanner />} />,
};

/* ------------------------------------------------- 11 Remote access redesign */

const pill = (text: string, tone: "ok" | "off" | "warn") => {
  // Full class strings (Tailwind JIT cannot see interpolated names).
  const c = {
    ok: "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]",
    warn: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]",
    off: "border-[var(--severity-neutral-border)] bg-[var(--severity-neutral-bg)] text-[var(--severity-neutral-fg)]",
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[12px] font-semibold ${c}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />{text}
    </span>
  );
};

/** One way in: title, who it reaches, state, one action; open shows its own setup inline (no Advanced). */
function WayIn({ title, reach, state, action, open, children }: { title: string; reach: string; state: ReactNode; action: ReactNode; open?: boolean; children?: ReactNode }) {
  const [o, setO] = useState(!!open);
  return (
    <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]">
      <div className="flex items-center gap-3 px-4 py-3">
        <button type="button" aria-expanded={o} onClick={() => setO(!o)} className="focus-ring flex min-w-0 flex-1 flex-col items-start text-left">
          <span className="text-[14px] font-semibold">{o ? "▾" : "▸"} {title}</span>
          <span className={muted}>{reach}</span>
        </button>
        {state}
        {action}
      </div>
      {o && <div className="flex flex-col divide-y divide-[var(--border-secondary)] border-t border-[var(--border-secondary)] px-4 [&>*]:py-2.5">{children}</div>}
    </div>
  );
}

const providerChoice = (name: string, state: string, chosen?: boolean, installed = true) => (
  <label className={`flex flex-1 items-center gap-2 rounded-md border px-3 py-2 text-[13px] ${chosen ? "border-[var(--accent-solid)] bg-[var(--bg-hover)]" : "border-[var(--border-secondary)]"}`}>
    <input type="radio" name="prov" defaultChecked={chosen} />
    <span className="font-semibold">{name}</span>
    <span className={`ml-auto ${muted}`}>{state}</span>
    {!installed && <button type="button" className="text-[12px] font-semibold text-[var(--accent-primary)]">Install</button>}
  </label>
);

function RemoteAccessNext() {
  return (
    <Body wide>
      <PageHeader title="Remote access" description="Open this dashboard from your phone or another computer." />
      <Fix n={13} tip="Where it opens from, at a glance">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-4 py-3 text-[13px]">
          <span className="font-semibold">Opens from:</span>
          {pill("This computer", "ok")}
          {pill("Wi-Fi: off", "off")}
          {pill("My devices via tailscale", "ok")}
          {pill("Public link: off", "off")}
          <span className="ml-auto font-mono text-[12px]">https://mbp.tail1234.ts.net</span>
          <button type="button" className={BTN}>Copy</button>
        </div>
      </Fix>
      <Fix n={14} tip="Three ways in, setup inline">
        <div className="flex flex-col gap-2">
          <WayIn title="On my Wi-Fi" reach="Phones and laptops on the same network. Each device is paired once." state={pill("Off", "off")} action={<button type="button" className={BTN}>Turn on</button>}>
            <Row label="Let devices on this network ask to join"><Switch label="ask to join" checked={false} /></Row>
            <Row label="Trusted networks" note="None. Every device pairs with a code."><button type="button" className={BTN}>Manage</button></Row>
          </WayIn>
          <WayIn open title="Only my devices" reach="A private network between your own devices. Nothing is public." state={pill("Connected", "ok")} action={<button type="button" className={BTN}>Turn off</button>}>
            <div className="flex gap-2">{providerChoice("tailscale", "Connected", true)}{providerChoice("zerotier", "Not installed", false, false)}</div>
            <Row label="Address">https://mbp.tail1234.ts.net</Row>
          </WayIn>
          <WayIn title="Anyone with the link" reach="A public link. People sign in first." state={pill("Not set up", "off")} action={<button type="button" className={BTN_PRIMARY}>Set up</button>}>
            <div className="flex gap-2">{providerChoice("zrok", "Not installed", true, false)}{providerChoice("ngrok", "Not installed", false, false)}</div>
            <Row label="Link name" note="Keeps the same link after a restart."><input className={CONTROL} placeholder="my-dashboard" /></Row>
            <Row label="Who may sign in" note="Required before the link turns on."><button type="button" className={BTN}>Add people</button></Row>
          </WayIn>
        </div>
      </Fix>
      <Fix n={15} tip="Devices live here too">
        <Section title="Devices" actions={<button type="button" className={BTN_PRIMARY}>Pair a device</button>}>
          <Row label="iPhone (Safari)" note="Paired 3 Dec · last seen 2 h ago"><button type="button" className={BTN}>Unpair</button></Row>
          <Row label="Work laptop (Chrome)" note="Paired 28 Nov · via tailscale"><button type="button" className={BTN}>Unpair</button></Row>
        </Section>
      </Fix>
      <Advanced count={3} label="Advanced">
        <Row label="Keep the link alive" note="Checks every 30 s, restarts after 3 misses"><button type="button" className={BTN}>Change</button></Row>
      </Advanced>
    </Body>
  );
}

const remoteFrame = {
  title: "Remote access + Devices - one page, organised by where you open it from",
  width: W + 40,
  fixtures,
  why: "Overview, Remote access and Devices each hold part of remote setup; the real setup hides under a 10-setting Advanced.",
  current: (
    <Issue n={13} tip="Split over 3 pages, setup in Advanced" block>
      <Win page="remote-access" />
    </Issue>
  ),
  proposed: <Win proposed page="remote-access" body={<RemoteAccessNext />} />,
};

/* ------------------------------------------------------- 12 No info cards */

const infoFrame = {
  title: "Info cards - removed; the ? help tips already explain",
  width: W + 40,
  fixtures,
  why: "Blue info cards add text walls nobody reads; every row and section already has a ? help tip.",
  current: (
    <Issue n={16} tip="Blue info cards between settings" block>
      <Win page="pi" />
    </Issue>
  ),
  proposed: (
    <Fix n={16} tip="Info cards removed" block>
      <Win proposed page="pi" noInfo />
    </Fix>
  ),
};

const mock: Mock = {
  title: "Settings redesign polish - gaps found after the redesign landed",
  category: "Settings",
  change: "settings-hotfix",
  locate: {
    page: <Win page="chat" />,
    fixtures,
    width: W,
    height: H,
    script: [{ say: "Settings", target: '[data-testid="settings-page-host"]', act: "spot" }],
  },
  frames: [restartFrame, searchFrame, instructionsFrame, cardsFrame, stopAskingFrame, retryFrame, rolesFrame, atlasFrame, defaultModelFrame, developerFrame, remoteFrame, infoFrame],
};
export default mock;
