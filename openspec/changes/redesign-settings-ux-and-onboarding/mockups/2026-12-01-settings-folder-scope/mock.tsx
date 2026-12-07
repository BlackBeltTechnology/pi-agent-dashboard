// Folder scope: three versions to choose from (user ask: the "Global | <folder>" switch wraps,
// truncates long folder names and silently takes the folder from the session you came from).
// A = explicit "Applies to" picker; B = Settings stays global, rows show which folders differ and the
// folder's own settings open from the folder; C = the session's folder pinned at the top of the rail.
// Shared parts live in `@locate/settings-next.tsx` (FOLDERS, ScopePicker, FolderBanner, FolderRailGroup, OverrideChip).
// Audit: F13 (two settings shells, folder settings hard to find). ui-plan.md P9.
import {
  FOLDERS, NextSettings, Origin, OverrideChip, PageHeader, Row, ScopeCtx, Section, Segmented, Switch,
} from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useContext, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 700;
const [DASH] = FOLDERS;

/** Session cards, scope-aware: global = switches (+ "Differs in N folders" in B); folder = tri-state Global / Show / Hide as in the Session cards mock. */
function SessionCardsBody() {
  const { scope, folder, ui } = useContext(ScopeCtx);
  const inFolder = scope === "folder";
  const mine = inFolder && folder.id === DASH.id;
  // The session's folder sets Git status and Tags itself (its setHere count is 2).
  const [v, setV] = useState({ openspec: true, git: true, tags: false, process: true });
  const [tri, setTri] = useState<Record<string, string>>({ openspec: "inherit", git: mine ? "hide" : "inherit", tags: mine ? "show" : "inherit", process: "inherit" });
  const differs = (k: string) => (ui === "overrides" && !inFolder && (k === "git" || k === "tags") ? <OverrideChip entries={[{ folder: DASH, value: k === "git" ? "Hidden" : "Shown" }]} /> : undefined);
  const row = (k: "openspec" | "git" | "tags" | "process", label: string, help: string) => (
    <Row label={label} help={help} keyName={k} testId={`row-${k}`}
      status={inFolder ? (tri[k] !== "inherit" ? <Origin kind="set-here" /> : undefined) : differs(k)}>
      {inFolder
        ? <Segmented label={label} value={tri[k]} onChange={(x) => setTri({ ...tri, [k]: x })} options={[{ value: "inherit", label: "Global" }, { value: "show", label: "Show" }, { value: "hide", label: "Hide" }]} />
        : <Switch checked={v[k]} onChange={(x) => setV({ ...v, [k]: x })} label={label} />}
    </Row>
  );
  return (
    <>
      <PageHeader title="Session cards" description={inFolder ? `What cards show in ${folder.name}.` : "What session cards and folder cards show."} />
      <Section title="Card rows">
        {row("openspec", "OpenSpec change", "The change this session is working on.")}
        {row("git", "Git status", "Branch, ahead/behind and changed files.")}
        {row("tags", "Tags", "Labels you put on the session.")}
        {row("process", "Running processes", "Dev servers and watchers the session started.")}
      </Section>
    </>
  );
}

export const pages = { "session-cards": <SessionCardsBody /> };
const shell = (p: Partial<Parameters<typeof NextSettings>[0]>) => (
  <div style={{ height: H }}><NextSettings page="session-cards" setup={null} pages={pages} {...p} /></div>
);

const mock: Mock = {
  title: "Folder scope - pick a version (A / B / C)",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="general" />, fixtures, width: 1200, height: H,
    script: [{ say: "Today, folder settings are a separate screen", target: '[data-testid="settings-nav-rail"]', act: "spot" }],
  },
  frames: [
    {
      title: "A - 'Applies to' picker (current: the old switch)", width: 1200, fixtures,
      why: "Opens on Global. One picker; the session's folder is first, labelled 'Current session'. A chosen folder gets a banner.",
      current: <Issue n={1} tip="Wraps, truncates, folder chosen for you" block>{shell({ scopeUi: "switch" })}</Issue>,
      proposed: <Fix n={2} tip="Explicit picker, never switches alone" block>{shell({ scopeUi: "picker" })}</Fix>,
      script: [
        { say: "Open 'Applies to'", target: "next-scope-button", act: "click", expect: (d) => !!d.querySelector('[data-testid="next-scope-menu"]') },
        { say: "Session's folder first, labelled", target: "next-scope-menu", act: "spot" },
        { say: "Pick a folder with a very long name", target: "next-scope-opt-long", act: "click", expect: (d) => !!d.querySelector('[data-testid="next-folder-banner"]') },
        { say: "Both ends of the name stay readable", target: "next-folder-banner", act: "spot" },
      ],
    },
    {
      title: "A - a folder chosen (long name)", width: 1200, fixtures,
      why: "Full name where there is room, one short form in the rail. Rows left on Global are plain; a row set here says Set in this folder.",
      proposed: shell({ scopeUi: "picker", scope: "folder", folderId: "long" }),
    },
    {
      title: "B - Settings stays global", width: 1200, fixtures,
      why: "No scope control. A row a folder overrides says so. The way in to a folder's settings is the folder ⚙ menu, first item.",
      proposed: <Fix n={3} tip="No mode; differences shown on the row" block>{shell({ scopeUi: "overrides" })}</Fix>,
      script: [
        { say: "Which folders differ?", target: '[data-testid="row-git"] [data-testid="next-override-chip"]', act: "click", expect: (d) => !!d.querySelector('[data-testid="next-override-list"]') },
        { say: "Folder and its value", target: "next-override-list", act: "spot" },
      ],
    },
    {
      title: "B - folder settings (opened from the folder)", width: 1200, fixtures,
      why: "Opened from the folder: its ⚙ menu, first item. The title names the folder; the rail has only folder pages.",
      proposed: shell({ scopeUi: "overrides", scope: "folder", folderId: "long" }),
    },
    {
      title: "C - the session's folder pinned in the rail", width: 1200, fixtures,
      why: "Your session's folder sits on top of the rail with its pages and counts. Global follows. 'Other folder…' picks another.",
      proposed: <Fix n={4} tip="Current folder first, clearly labelled" block>{shell({ scopeUi: "rail-group" })}</Fix>,
      script: [
        { say: "Open this folder's Session cards", target: "next-rail-folder-session-cards", act: "click", expect: (d) => !!d.querySelector('[data-testid="next-folder-banner"]') },
        { say: "What this folder sets itself", target: "next-folder-banner", act: "spot" },
        { say: "Another folder", target: "next-folder-other", act: "click" },
        { say: "Long name, both ends kept", target: "next-scope-opt-long", act: "click" },
      ],
    },
    {
      title: "C - another folder chosen (long name)", width: 1200, fixtures,
      why: "The pinned group follows the chosen folder; the banner says which one, with a way back to Global.",
      proposed: shell({ scopeUi: "rail-group", scope: "folder", folderId: "long" }),
    },
  ],
};
export default mock;
