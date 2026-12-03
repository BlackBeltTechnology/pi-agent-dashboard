// Settings > Workspace > Session cards: THE card settings, one page for global AND folder scope.
// Current = the REAL SettingsPanel "general" scrolled to "Session card sections" (30 ALL-CAPS switches, no preview, F6)
//           + the REAL folder page (DirectorySettings, page "cards": tri-state + live preview) rendered with fixture prefs.
// Proposed = shared next shell; the good folder pattern (tri-state Global/Show/Hide + live preview) promoted to the global page.
// Audit: F6 (54 toggles / ~30 ALL-CAPS card switches, no preview), F13 (folder settings = a second shell), §2 "Folder > Session cards works: promote it".
//
// Feature map (every id in lib/session/card-section-meta.ts, plus the pages that held it):
//   openspec "OPENSPEC"                  -> Card rows > "OpenSpec change" (+ "Manage OpenSpec opt-outs" link kept)
//   git "GIT"                            -> Card rows > "Git status"
//   process "PROCESS"                    -> Card rows > "Running processes"
//   kb "KB"                              -> Plugin rows > "Knowledge base row"      (offered only when the add-on is installed)
//   status "STATUS"                      -> Plugin rows > "Goal and automation badges"
//   flows "FLOWS"                        -> Plugin rows > "Flows"
//   memory "MEMORY"                      -> Plugin rows > "Memory"
//   badge-<plugin> / actionbar-<plugin>  -> Plugin rows > one row per installed add-on ("Goal badge", "Flows actions")
//   pill-<plugin>                        -> Folder card > one row per add-on ("OpenSpec pill" etc.)
//   openspec-badge "OpenSpec phase line" -> Lines > "OpenSpec phase line"
//   tags "Tags strip"                    -> Lines > "Tags"
//   spawn "+Session / +Worktree buttons" -> Lines > "New session / New worktree buttons"
//   Context usage bar (link row)         -> Lines > "Context usage bar" -> Chat page link (kept)
//   folder-git / -banner / -openspec / -create / -ended -> Folder card (5 rows)
//   fx-status-animation / fx-selected-glow (global only) -> Effects (hidden in folder scope, as today)
//   "N folder(s) override this" count    -> global scope row sub-line (kept)
//   Folder: tri-state, "overridden", Reset to global, override summary, "Edit global defaults ->" -> folder scope (same page), Reset kept, link becomes the scope switch
//   Card menu "Card sections..." entry    -> step frame: deep-links to this page (opens folder scope for that card's folder)
//   Focus mode notice (FocusNotice)       -> Sessions > Session list > Focus mode; this page shows a one-line pointer when Focus is on
import { Advanced, BTN, NextPhone, NextSettings, Origin, PageHeader, Row, Section, Segmented, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { cardSectionFolderKey } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { CardSectionsProvider } from "@app/lib/state/CardSectionsContext.tsx";
import { SessionList } from "@app/components/session/SessionList.tsx";
import { locateSession } from "@locate/dashboard-page.tsx";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { DirectorySettings } from "@app/components/DirectorySettings/DirectorySettings.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiDotsVertical, mdiOpenInNew } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock, Tap } from "mock-site/kit";
import { useEffect, useMemo, useRef, useState } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const fixtures = (): Fixtures => ({ http: {}, har });
const primitives = createHostPrimitiveRegistry();
const FOLDER = "pi-agent-dashboard";
const CWD = "/Users/dana/code/pi-agent-dashboard";

// ---------------------------------------------------------------------------------------------
// Data: every offered section, plain names (P6). `old` = the ALL-CAPS / terse label it replaces.
// ---------------------------------------------------------------------------------------------
type GroupId = "rows" | "plugin" | "folder" | "lines" | "effects";
interface CardDef { id: string; group: GroupId; label: string; old: string; desc: string; globalOnly?: boolean; link?: { text: string; to: string } }

const ROWS: CardDef[] = [
  { id: "openspec", group: "rows", label: "OpenSpec change", old: "OPENSPEC", desc: "The attached change, its artifact chips and workflow actions. Hiding this does not turn OpenSpec off.", link: { text: "Manage OpenSpec opt-outs", to: "Extend ▸ OpenSpec" } },
  { id: "git", group: "rows", label: "Git status", old: "GIT", desc: "Branch, pull request, worktree pill, and uncommitted / ahead / behind counts." },
  { id: "process", group: "rows", label: "Running processes", old: "PROCESS", desc: "Running shell commands and background processes. When hidden, a background process still shows a warning chip." },
  { id: "kb", group: "plugin", label: "Knowledge base row", old: "KB", desc: "Knowledge-base status (worktree sessions only)." },
  { id: "status", group: "plugin", label: "Goal and automation badges", old: "STATUS", desc: "Badges from the Goal and Automations add-ons." },
  { id: "flows", group: "plugin", label: "Flows", old: "FLOWS", desc: "Flow launcher and the active flow." },
  { id: "memory", group: "plugin", label: "Memory", old: "MEMORY", desc: "The memory add-on's row." },
  { id: "badge-goal", group: "plugin", label: "Goal badge", old: "goal badge", desc: "Badge contributed by the Goal add-on on the session card." },
  { id: "actionbar-flows", group: "plugin", label: "Flows actions", old: "flows actions", desc: "Footer actions contributed by the Flows add-on." },
  { id: "openspec-badge", group: "lines", label: "OpenSpec phase line", old: "OpenSpec phase line", desc: "Phase, change name and task progress (and the attached-change chip on phones)." },
  { id: "tags", group: "lines", label: "Tags", old: "Tags strip", desc: "Your tags under the session name." },
  { id: "spawn", group: "lines", label: "New session / New worktree buttons", old: "+Session / +Worktree buttons", desc: "Quick buttons to start a session or a worktree." },
  { id: "folder-git", group: "folder", label: "Git row", old: "Git row", desc: "Branch and changed-files state on the folder card (the group-by chip stays)." },
  { id: "folder-banner", group: "folder", label: "Setup banner", old: "Setup banner", desc: "Setup, init and re-trust banner. When hidden, a small warning chip still shows if the folder needs action." },
  { id: "folder-openspec", group: "folder", label: "OpenSpec pill", old: "OpenSpec pill", desc: "OpenSpec status pill on the folder card." },
  { id: "folder-create", group: "folder", label: "Create buttons", old: "Create buttons", desc: "The Create and Sessions dividers, with the new-session and new-worktree buttons." },
  { id: "folder-ended", group: "folder", label: "Ended sessions row", old: "Ended sessions row", desc: "The “Show 4 ended” expander." },
  { id: "pill-kb", group: "folder", label: "Knowledge base pill", old: "kb pill", desc: "Pill contributed by the Knowledge base add-on on the folder card." },
  { id: "fx-status-animation", group: "effects", globalOnly: true, label: "Animated status colours", old: "Animated status gradients", desc: "Running, unread and needs-input cards sweep. Off keeps a still tint in the same colour." },
  { id: "fx-selected-glow", group: "effects", globalOnly: true, label: "Glow on the selected card", old: "Selected-card glow", desc: "A turning glow ring on the selected card. Off keeps the plain selected border." },
];
const GROUP_TITLES: Record<GroupId, { title: string; lead: string }> = {
  rows: { title: "Card rows", lead: "The blocks inside every session card." },
  plugin: { title: "Plugin rows", lead: "Added by installed add-ons. A row only appears here while its add-on is installed." },
  lines: { title: "Lines", lead: "Single lines and buttons on the card." },
  folder: { title: "Folder card", lead: "The card that groups a folder's sessions." },
  effects: { title: "Effects", lead: "Animation. Applies to every folder." },
};
const ORDER: GroupId[] = ["rows", "plugin", "lines", "folder", "effects"];
const FOLDER_OVERRIDE_COUNTS: Record<string, number> = { process: 1, "folder-ended": 1, tags: 2 };

type Tri = boolean | null; // folder override: true=Show, false=Hide, null=inherit
interface Prefs { global: Record<string, boolean>; folder: Record<string, Tri> }
const INITIAL: Prefs = { global: { tags: false, "fx-selected-glow": false }, folder: { process: false, "folder-ended": false } };

const gVis = (p: Prefs, id: string) => p.global[id] ?? true;
const vis = (p: Prefs, scope: Scope, id: string) => (scope === "folder" ? (p.folder[id] ?? gVis(p, id)) : gVis(p, id));
type Scope = "global" | "folder";

/** The rail's scope switch is the one control; the page body follows it (observes aria-checked). */
function useShellScope(initial: Scope) {
  const ref = useRef<HTMLDivElement>(null);
  const [scope, setScope] = useState<Scope>(initial);
  useEffect(() => {
    const root = ref.current?.closest('[data-testid="next-settings"]');
    const sw = root?.querySelector('[data-testid="next-scope-folder"]');
    if (!sw) return;
    const read = () => setScope(sw.getAttribute("aria-checked") === "true" ? "folder" : "global");
    read();
    const mo = new MutationObserver(read);
    mo.observe(sw, { attributes: true, attributeFilter: ["aria-checked"] });
    return () => mo.disconnect();
  }, []);
  return [ref, scope, setScope] as const;
}

// ---------------------------------------------------------------------------------------------
// Live preview (synthetic session card + folder card), driven by the same resolver as the rows.
// ---------------------------------------------------------------------------------------------
// Live preview = the REAL folder card (SessionList folder group) with its REAL session card, fake data,
// driven by the toggles. Only the card is shown: the list toolbar, tabs, tag bar and lane chrome are hidden.
const PV_NOW = Date.now();
const PV_SESSION: DashboardSession = locateSession("pv-1", "Refactor settings rail", CWD, {
  status: "working", model: "claude-sonnet-5-5", gitBranch: "redesign-settings-ux", tags: ["frontend", "q4-goal"],
  startedAt: PV_NOW - 42 * 60_000,
  gitStatus: { dirtyCount: 3, staged: 1, unstaged: 2, untracked: 0, ahead: 2, behind: 0 } as DashboardSession["gitStatus"],
  openspecChange: "redesign-settings-ux-and-onboarding", openspecPhase: "apply" as DashboardSession["openspecPhase"],
  backgroundProcessCount: 2,
});
const PV_ENDED: DashboardSession[] = [1, 2, 3, 4].map((i) => locateSession(`pv-e${i}`, `Earlier task ${i}`, CWD, { status: "ended" as DashboardSession["status"], startedAt: PV_NOW - i * 86_400_000 }));
const pvNoop = () => {};
/** Hide everything around the folder card: list toolbar, search, tabs, tag bar, lane tab, column border. */
const PV_CSS = [
  '[data-testid="pv-folder"] :is([data-testid="header-app-bar"],[data-testid="header-filter-bar"],[data-testid="tag-filter-bar"]){display:none}',
  '[data-testid="pv-folder"] [class*="pointer-events-none"][class*="absolute"][class*="top-0"]{display:none}',
  '[data-testid="pv-folder"] .border-r{border-right:0}',
  '[data-testid="pv-folder"] [class*="@container"][class*="border-b"]{display:none}',
].join("");

/** Mock prefs -> the app's CardSectionPrefs (folder overrides only in folder scope; null = inherit). */
const toCardPrefs = (p: Prefs, scope: Scope) => ({
  global: p.global,
  folders: scope === "folder" ? { [cardSectionFolderKey(CWD)]: Object.fromEntries(Object.entries(p.folder).filter(([, v]) => v !== null)) as Record<string, boolean> } : {},
});

function Preview({ prefs, scope }: { prefs: Prefs; scope: Scope }) {
  const registry = useMemo(() => {
    // The site owns the theme: seed ThemeProvider's stored choice so mounting never flips it.
    try { localStorage.setItem("dashboard:theme", document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"); } catch { /* sandboxed */ }
    return createSlotRegistry();
  }, []);
  const value = useMemo(() => ({ prefs: toCardPrefs(prefs, scope), connected: true, send: pvNoop }), [prefs, scope]);
  return (
    <UiPrimitiveProvider value={primitives}>
      <ThemeProvider>
        <I18nProvider>
          <MobileProvider>
            <PluginContextProvider registry={registry} sessions={[PV_SESSION]}>
              <CardSectionsProvider value={value}>
                <style>{PV_CSS}</style>
                <div inert data-testid="pv-folder" aria-label="Live preview: folder card with a session" className="mx-auto w-[380px] max-w-full overflow-hidden">
                  <div data-testid="cards-preview">
                    <SessionList sessions={[PV_SESSION, ...PV_ENDED]} selectedId={undefined} onSelect={pvNoop} pinnedDirectories={[CWD]} onSpawnSession={pvNoop} />
                  </div>
                </div>
              </CardSectionsProvider>
            </PluginContextProvider>
          </MobileProvider>
        </I18nProvider>
      </ThemeProvider>
    </UiPrimitiveProvider>
  );
}

// ---------------------------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------------------------
const TEXT_BTN = "focus-ring inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-primary)] hover:underline";

function CardRow({ r, prefs, scope, setPrefs }: { r: CardDef; prefs: Prefs; scope: Scope; setPrefs: (p: Prefs) => void }) {
  const over = prefs.folder[r.id] ?? null;
  const folderScope = scope === "folder" && !r.globalOnly;
  const n = FOLDER_OVERRIDE_COUNTS[r.id];
  const status = folderScope
    ? (over !== null ? <span data-testid={`card-origin-${r.id}`}><Origin kind="set-here" /></span> : undefined)
    : (!r.globalOnly && n ? <span data-testid={`card-count-${r.id}`}><SettingsStatusPill tone="neutral">{n} folder{n === 1 ? "" : "s"} override{n === 1 ? "s" : ""}</SettingsStatusPill></span> : undefined);
  const triValue = over === null ? "inherit" : over ? "show" : "hide";
  return (
    <Row label={r.label} testId={`card-row-${r.id}`} keyName={r.id} status={status}
      help={<>{r.desc} Was "{r.old}".{folderScope && <> Global is currently {gVis(prefs, r.id) ? "Show" : "Hide"}.</>}</>}>
      {r.link && <button type="button" className={TEXT_BTN} data-testid="card-openspec-link">{r.link.text}</button>}
      {folderScope ? (
        <Segmented label={r.label} value={triValue}
          onChange={(v) => setPrefs({ ...prefs, folder: { ...prefs.folder, [r.id]: v === "inherit" ? null : v === "show" } })}
          options={[{ value: "inherit", label: "Global" }, { value: "show", label: "Show" }, { value: "hide", label: "Hide" }]} />
      ) : (
        <Switch label={r.label} checked={gVis(prefs, r.id)} onChange={(v) => setPrefs({ ...prefs, global: { ...prefs.global, [r.id]: v } })} />
      )}
    </Row>
  );
}

function ContextBarRow() {
  return (
    <Row label="Context usage bar" testId="card-row-context-bar" keyName="contextUsageBar" help="Set once for the whole chat, in Chat ▸ Message elements.">
      <button type="button" className={TEXT_BTN} data-testid="card-context-bar-link">Open Chat <Icon path={mdiOpenInNew} size={0.5} aria-hidden /></button>
    </Row>
  );
}

// ---------------------------------------------------------------------------------------------
// Page body
// ---------------------------------------------------------------------------------------------
function CardsBody({ initialScope = "global", inlineScope = false, prefs0 = INITIAL }: { initialScope?: Scope; inlineScope?: boolean; prefs0?: Prefs }) {
  const [ref, scope, setScope] = useShellScope(initialScope);
  const [prefs, setPrefs] = useState<Prefs>(prefs0);
  const overrideCount = Object.values(prefs.folder).filter((v) => v !== null && v !== undefined).length;
  const sc = scope; // in the shell the rail drives `scope`; on a phone the inline switch does
  const groups = ORDER.filter((g) => !(sc === "folder" && g === "effects"));
  return (
    <div ref={ref} data-testid="cards-page">
      <PageHeader
        title="Session cards"
        description={sc === "folder"
          ? `What cards show in ${FOLDER}. Inherited rows follow Global.`
          : "What every session card and folder card shows, for all projects."}
        scopeNote={inlineScope && (
          <Segmented label="Editing" value={sc} onChange={(v) => setScope(v as Scope)} options={[{ value: "global", label: "Global" }, { value: "folder", label: FOLDER }]} />
        )}
      />
      <div className="sm:sticky sm:top-0 z-10 -mx-2 mb-4 bg-[var(--bg-primary)] px-2 pb-3 pt-1" data-testid="cards-preview-wrap">
        <Fix n={2} tip="Live preview follows every click" block>
          <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Live preview</h3>
              <span className="text-[11px] text-[var(--text-secondary)]">{sc === "folder" ? `As in ${FOLDER}` : "Global"} · example data</span>
            </div>
            <Preview prefs={prefs} scope={sc} />
          </div>
        </Fix>
      </div>
      {sc === "folder" && (
        <div className="mb-3 flex items-center gap-3 text-[12px] text-[var(--text-secondary)]" data-testid="cards-override-summary">
          <span className="flex-1">{overrideCount === 0 ? "Nothing set in this folder." : `${overrideCount} row${overrideCount === 1 ? "" : "s"} set in this folder.`}</span>
          <button type="button" className={BTN} disabled={overrideCount === 0} data-testid="cards-reset" onClick={() => setPrefs({ ...prefs, folder: {} })}>Reset to global</button>
        </div>
      )}
      {groups.map((g) => (
        <Section key={g} title={GROUP_TITLES[g].title} help={GROUP_TITLES[g].lead} testId={`cards-group-${g}`}>
          {ROWS.filter((r) => r.group === g).map((r) => <CardRow key={r.id} r={r} prefs={prefs} scope={sc} setPrefs={setPrefs} />)}
          {g === "lines" && <ContextBarRow />}
        </Section>
      ))}
      {sc === "global" && (
        <Advanced label="Focus mode" >
          <p className="text-[13px] text-[var(--text-secondary)]">Focus mode (a minimal sidebar) can override these rows while it is on. Edit its profile in Sessions ▸ Session list.</p>
        </Advanced>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Current panes
// ---------------------------------------------------------------------------------------------
/** The REAL folder page (DirectorySettings, page "cards") with fixture prefs; no send = read-only like a disconnected socket. */
function CurrentFolderCards() {
  const loc = useMemo(() => memoryLocation({ path: "/folder/%2FUsers%2Fdana%2Fcode%2Fpi-agent-dashboard/settings/cards" }), []);
  const registry = useMemo(() => createSlotRegistry(), []);
  const prefs = useMemo(() => ({ global: { tags: false }, folders: { [cardSectionFolderKey(CWD)]: { process: false, "folder-ended": false } } }), []);
  return (
    <UiPrimitiveProvider value={primitives}>
      <Router hook={loc.hook}>
        <ThemeProvider>
          <I18nProvider>
            <MobileProvider>
              <PluginContextProvider registry={registry} sessions={[]}>
                <CardSectionsProvider value={{ prefs, connected: true, send: () => {} }}>
                  <div className="flex h-full flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
                    <DirectorySettings cwd={CWD} page="cards" onBack={() => {}} />
                  </div>
                </CardSectionsProvider>
              </PluginContextProvider>
            </MobileProvider>
          </I18nProvider>
        </ThemeProvider>
      </Router>
    </UiPrimitiveProvider>
  );
}

// ---------------------------------------------------------------------------------------------
// Card ⋮ menu -> "Card sections…" deep link (stand-in card: the real SessionCard needs live session state)
// ---------------------------------------------------------------------------------------------
function CardWithMenu({ open }: { open: boolean }) {
  const item = "flex min-h-[36px] w-full items-center px-3 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";
  return (
    <div className="relative mx-auto w-[360px] pt-3" data-testid="card-menu-demo">
      <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2.5 text-[13px]">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[var(--severity-success-fg)]" />
          <span className="flex-1 truncate font-semibold text-[var(--text-primary)]">Refactor settings rail</span>
          <span aria-label="Card menu" className="inline-flex size-8 items-center justify-center rounded text-[var(--text-secondary)]"><Icon path={mdiDotsVertical} size={0.75} aria-hidden /></span>
        </div>
        <div className="mt-1 text-[11px] text-[var(--text-secondary)]">~/code/pi-agent-dashboard · claude-sonnet-5-5</div>
      </div>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-10 w-56 overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] py-1 shadow-lg">
          <button type="button" role="menuitem" className={item}>Rename</button>
          <button type="button" role="menuitem" className={item}>Copy session link</button>
          <Tap><button type="button" role="menuitem" className={`${item} font-semibold`} data-testid="card-menu-sections">Card sections…</button></Tap>
          <button type="button" role="menuitem" className={item}>Archive</button>
        </div>
      )}
    </div>
  );
}

const H = 1200;
const mock: Mock = {
  title: "Session cards - one page, live preview, folder scope",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage path="/settings/general?scroll=card-sections-settings" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Session card sections on General", target: '[data-testid="card-sections-settings"]', act: "spot" }],
    phone: { page: <SettingsPage path="/settings/general?scroll=card-sections-settings" />, fixtures, script: [{ say: "Session card sections on General", target: '[data-testid="card-sections-settings"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Session cards - global page", width: 1200, fixtures,
      why: "F6: ~30 ALL-CAPS switches, no preview -> plain names, 5 groups, live preview, folder override counts.",
      current: (
        <Issue n={1} tip="ALL-CAPS switches, no preview" block>
          <div style={{ height: H }}><SettingsPage path="/settings/general?scroll=card-sections-settings" /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Plain names, groups, preview" block>
          <div style={{ height: H }}><NextSettings page="session-cards" setup={null} children={<CardsBody />} /></div>
        </Fix>
      ),
    },
    {
      title: "Session cards - folder page (today's good pattern)", width: 1200, fixtures,
      why: "§2: the folder page has tri-state + preview, but in a second modal shell (F13). Proposed: same page, same shell.",
      current: (
        <Issue n={3} tip="Good pattern, but a second shell" block>
          <div style={{ height: 1000 }}><CurrentFolderCards /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={3} tip="Same shell, Origin chips, Reset" block>
          <div style={{ height: 1000 }}><NextSettings page="session-cards" scope="folder" folder={FOLDER} setup={null} children={<CardsBody initialScope="folder" />} /></div>
        </Fix>
      ),
    },
    {
      title: "Session cards - toggle a row, preview updates", width: 1200, fixtures,
      why: "The reviewer judges the loop: a click changes the row and the preview at once; the rail switch moves to folder scope.",
      proposed: <div style={{ height: 820 }}><NextSettings page="session-cards" setup={null} children={<CardsBody />} /></div>,
      script: [
        { say: "Hide the folder's git line", target: '[data-testid="card-row-folder-git"] [role="switch"]', act: "click", expect: (d) => !d.querySelector('[data-testid="pv-folder"] [data-testid="git-branch-btn"]') },
        { say: "Show Tags again", target: '[data-testid="card-row-tags"] [role="switch"]', act: "click", expect: (d) => !!(d.querySelector('[data-testid="pv-folder"]') as HTMLElement | null)?.innerText.includes("frontend") },
        { say: "Hide the Create buttons", target: '[data-testid="card-row-folder-create"] [role="switch"]', act: "click", expect: (d) => !d.querySelector('[data-testid="pv-folder"] [data-testid="folder-spawn-worktree-btn"]') },
        { say: "Preview followed each click", target: "cards-preview", act: "spot" },
      ],
    },
    {
      title: "Session cards - folder scope", width: 1200, fixtures,
      why: "P9: the scope moves to the folder; rows become tri-state with Origin chips; effects hide (global only).",
      proposed: <div style={{ height: 820 }}><NextSettings page="session-cards" setup={null} children={<CardsBody />} /></div>,
      script: [
        { say: "Switch to the folder", target: "next-scope-folder", act: "click", expect: (d) => !!d.querySelector('[data-testid="card-row-folder-git"] [role="radio"]') },
        { say: "Hide the git line in this folder only", target: '[data-testid="card-row-folder-git"] [role="radio"]:nth-child(3)', act: "click", expect: (d) => !d.querySelector('[data-testid="pv-folder"] [data-testid="git-branch-btn"]') },
        { say: "It is now set in this folder", target: "card-origin-folder-git", act: "spot" },
        { say: "Reset to global", target: "cards-reset", act: "click", expect: (d) => !!d.querySelector('[data-testid="pv-folder"] [data-testid="git-branch-btn"]') },
      ],
    },
    {
      title: "Session cards - card menu deep link", width: 1000, fixtures,
      why: "Entry 3 of 3: the card's ⋮ menu 'Card sections…' opens this page in that folder's scope. Card is a stand-in.",
      steps: [
        { label: "card menu", proposed: <Fix n={4} tip="Entry point stays on the card" block><div style={{ height: 300, paddingTop: 12 }}><CardWithMenu open /></div></Fix> },
        { label: "lands on the page", proposed: <Fix n={5} tip="Opens Session cards, folder scope" block><div style={{ height: 760 }}><NextSettings page="session-cards" scope="folder" folder={FOLDER} setup={null} children={<CardsBody initialScope="folder" />} /></div></Fix> },
      ],
    },
    {
      title: "Session cards - phone", phone: true, fixtures,
      why: "F10: the rail switch is absent on a phone, so the page carries its own Global / folder switch; rows stack.",
      current: <Issue n={6} tip="Same 30 switches, no preview" block><div style={{ height: 760 }}><SettingsPage path="/settings/general?scroll=card-sections-settings" /></div></Issue>,
      proposed: <Fix n={6} tip="Preview + grouped rows, own scope switch" block><div style={{ height: 760 }}><NextPhone page="session-cards" pages={{ "session-cards": <CardsBody inlineScope /> }} /></div></Fix>,
    },
  ],
};

export default mock;
