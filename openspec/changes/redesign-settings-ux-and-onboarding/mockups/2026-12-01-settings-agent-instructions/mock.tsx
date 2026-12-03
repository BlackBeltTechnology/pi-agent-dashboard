// Workspace > Agent instructions: two panes (instruction files only + editor with Preview), scope-aware.
// Current = the REAL Instructions page (SettingsPanel /settings/instructions over the HAR): "No markdown files", no way to create one.
// Proposed = shared next shell; file list limited to AGENTS.md, CLAUDE.md and .pi/**/*.md with scope badges; "Create AGENTS.md" empty state.
// Audit: F14 (Global Instructions has no "Create AGENTS.md"; the folder tree lists every .md recursively), F13 (folder settings = a second shell).
// ui-plan §3 (scope switch, "Create AGENTS.md" when none, instruction files only) + §5 (two panes, Preview toggle) + §4 (editors feed the Save bar).
//
// Feature map (every old control -> where it is now):
//   Global Instructions: file list + editor ("Select a file to edit")   -> left pane (files) + right pane (editor), Global scope
//   Global Instructions: no create                                      -> empty state "Create AGENTS.md" (starter text), also "Add a file" under the list
//   Folder > Instructions: tree of every .md under the folder           -> Global/folder scope switch; list shows ONLY AGENTS.md, CLAUDE.md, .pi/**/*.md
//   Folder > Instructions edits only that folder's files                -> badges "This folder" / "Global"; Global files are read-only here with "Edit in Global"
//   Editor: free textarea, own save                                     -> monospace editor, Edit | Preview toggle; edits feed the shell Save bar (unsaved count, Discard, Save)
//   Delete / rename a file                                              -> toolbar ⋮ (Copy path, Delete…) with a confirm
import { BTN, BTN_PRIMARY, CONTROL, HelpTip, NextPhone, NextSettings, OverflowMenu, PageHeader, ScopeCtx, type SaveState, Segmented } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiFileDocumentOutline, mdiPlus } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useContext, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 760;
const FOLDER = "pi-agent-dashboard";

type Scope = "global" | "folder";
const key = (s: Scope, path: string) => `${s}|${path}`;
const slug = (path: string) => path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
const baseName = (p: string) => p.split("/").pop() ?? p;
const dirName = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

// ---------------------------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------------------------
const GLOBAL_AGENTS = `# How Dana works

- Answer in short plain sentences. Show the diff, then explain it in one paragraph.
- Ask before running anything that deletes files or touches the network.
- Prefer small commits with a message that says why.

## Tools

- Use \`pnpm\`, never \`npm install\`.
- Run the focused test first, then the whole suite.
`;
const GLOBAL_SYSTEM = `You are working with Dana on TypeScript and React projects.
Keep answers brief. Say what you are unsure about.
`;
const FOLDER_AGENTS = `# PI Dashboard

Web dashboard to monitor and control pi sessions. Three parts: bridge extension, Node server, React client.

## Commands

- \`pnpm install\` installs dependencies.
- \`npm test\` runs every test.
- \`npm run reload\` reloads all connected pi sessions.

## Rules

- Touch only what the task needs.
- Write the test first and watch it fail.
- Server changes need a restart; client changes need a build.
`;
const FOLDER_CLAUDE = `See AGENTS.md. Everything for Claude Code lives there.
`;
const FOLDER_TESTING = `# Testing

- Unit tests sit next to the file, named \`*.test.ts\`.
- Browser tests live in \`tests/e2e/\` and run only on request.
- Never rerun a failing suite to read the error: save the output once, then search it.
`;
const FOLDER_RELEASE = `# Releasing

1. Update CHANGELOG.md.
2. Run \`npm run build\`.
3. Tag the commit and push the tag.
`;
const STARTER = `# ${FOLDER}

Rules pi reads at the start of every session in this folder.

## Commands

- Install:
- Test:

## Rules

-
`;

const GLOBAL_PATHS = ["~/.pi/agent/AGENTS.md", "~/.pi/agent/SYSTEM.md"];
const FOLDER_PATHS = ["AGENTS.md", "CLAUDE.md", ".pi/instructions/release.md", ".pi/instructions/testing.md"];
const SEED: Record<string, string> = {
  [key("global", GLOBAL_PATHS[0])]: GLOBAL_AGENTS,
  [key("global", GLOBAL_PATHS[1])]: GLOBAL_SYSTEM,
  [key("folder", FOLDER_PATHS[0])]: FOLDER_AGENTS,
  [key("folder", FOLDER_PATHS[1])]: FOLDER_CLAUDE,
  [key("folder", FOLDER_PATHS[2])]: FOLDER_RELEASE,
  [key("folder", FOLDER_PATHS[3])]: FOLDER_TESTING,
};

// ---------------------------------------------------------------------------------------------
// State (shared by the desktop shell and the phone): saved text, unsaved drafts, selection.
// ---------------------------------------------------------------------------------------------
interface Init { emptyScopes?: Scope[]; draft?: Record<string, string>; preview?: boolean; sel?: Partial<Record<Scope, string>> }
function useInstructions(init: Init = {}) {
  const [saved, setSaved] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(SEED).filter(([k]) => !init.emptyScopes?.includes(k.split("|")[0] as Scope))));
  const [draft, setDraft] = useState<Record<string, string>>(init.draft ?? {});
  const [sel, setSel] = useState<Partial<Record<Scope, string>>>(init.sel ?? {});
  const [preview, setPreview] = useState(!!init.preview);
  const text = (k: string) => draft[k] ?? saved[k] ?? "";
  const changed = Object.keys(draft).filter((k) => draft[k] !== saved[k]);
  const files = (s: Scope) => [...new Set([...Object.keys(saved), ...Object.keys(draft)])].filter((k) => k.startsWith(`${s}|`)).map((k) => k.slice(s.length + 1));
  const create = (s: Scope, path: string, body: string) => { setDraft((d) => ({ ...d, [key(s, path)]: body })); setSel((x) => ({ ...x, [s]: path })); setPreview(false); };
  const remove = (s: Scope, path: string) => {
    const k = key(s, path);
    setSaved((x) => { const { [k]: _, ...rest } = x; return rest; });
    setDraft((x) => { const { [k]: _, ...rest } = x; return rest; });
    setSel((x) => ({ ...x, [s]: undefined }));
  };
  return { saved, draft, setDraft, sel, setSel, preview, setPreview, text, changed, files, create, remove };
}
type St = ReturnType<typeof useInstructions>;
const barOf = (st: St, force?: SaveState): SaveState => force ?? (st.changed.length ? { kind: "dirty", count: st.changed.length } : { kind: "clean" });

// ---------------------------------------------------------------------------------------------
// Markdown preview (headings, lists, code, paragraphs): enough to judge the toggle.
// ---------------------------------------------------------------------------------------------
function Inline({ s }: { s: string }) {
  return <>{s.split(/(`[^`]+`)/).map((p, i) => (p.startsWith("`") ? <code key={i} className="rounded bg-[var(--bg-tertiary)] px-1 font-mono text-[12px]">{p.slice(1, -1)}</code> : <span key={i}>{p}</span>))}</>;
}
function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = [];
  text.split("\n").forEach((line, i) => {
    if (line.startsWith("## ")) out.push(<h4 key={i} className="mt-3 text-[14px] font-semibold text-[var(--text-primary)]"><Inline s={line.slice(3)} /></h4>);
    else if (line.startsWith("# ")) out.push(<h3 key={i} className="text-[16px] font-bold text-[var(--text-primary)]"><Inline s={line.slice(2)} /></h3>);
    else if (/^\s*[-*] /.test(line)) out.push(<li key={i} className="ml-5 list-disc"><Inline s={line.replace(/^\s*[-*] /, "")} /></li>);
    else if (/^\d+\. /.test(line)) out.push(<li key={i} className="ml-5 list-decimal"><Inline s={line.replace(/^\d+\. /, "")} /></li>);
    else if (line.trim()) out.push(<p key={i}><Inline s={line} /></p>);
  });
  return <div className="flex flex-col gap-1 text-[13px] leading-relaxed text-[var(--text-primary)]">{out}</div>;
}

// ---------------------------------------------------------------------------------------------
// Panes
// ---------------------------------------------------------------------------------------------
function Badge({ scope }: { scope: Scope }) {
  return scope === "global" ? <SettingsStatusPill tone="neutral">Global</SettingsStatusPill> : <SettingsStatusPill tone="info">This folder</SettingsStatusPill>;
}

interface Entry { scope: Scope; path: string }

function FileList({ st, entries, active, onPick, onAdd, scope }: { st: St; entries: Entry[]; active: Entry | null; onPick: (e: Entry) => void; onAdd: () => void; scope: Scope }) {
  const row = (e: Entry) => {
    const k = key(e.scope, e.path);
    const on = !!active && active.scope === e.scope && active.path === e.path;
    const dirty = st.changed.includes(k);
    return (
      <li key={k}>
        <button type="button" data-testid={`ai-file-${e.scope}-${slug(e.path)}`} aria-current={on ? "true" : undefined} onClick={() => onPick(e)}
          className={`focus-ring flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left ${on ? "bg-[var(--bg-tertiary)]" : "hover:bg-[var(--bg-hover)]"}`}>
          <Icon path={mdiFileDocumentOutline} size={0.65} aria-hidden className="mt-0.5 shrink-0 text-[var(--text-secondary)]" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">{baseName(e.path)}</span>
              {dirty && <span aria-label="Unsaved changes" className="h-2 w-2 shrink-0 rounded-full bg-[var(--severity-warning-fg)]" />}
            </span>
            <span className="block truncate font-mono text-[11px] text-[var(--text-secondary)]">{dirName(e.path) || (e.scope === "folder" ? "folder root" : "")}</span>
            <span className="mt-1 inline-flex"><Badge scope={e.scope} /></span>
          </span>
        </button>
      </li>
    );
  };
  const own = entries.filter((e) => e.scope === scope);
  const inherited = entries.filter((e) => e.scope !== scope);
  const label = "px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]";
  return (
    <div data-testid="ai-list" className="w-full shrink-0 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 sm:w-[220px]">
      {scope === "folder" && <div className={label}>In this folder</div>}
      {own.length === 0 ? <p className="px-2 py-2 text-[12px] text-[var(--text-secondary)]">No instruction files</p> : <ul className="flex flex-col gap-0.5">{own.map(row)}</ul>}
      {inherited.length > 0 && <><div className={label}>Also applies</div><ul className="flex flex-col gap-0.5">{inherited.map(row)}</ul></>}
      <div className="mt-1 border-t border-[var(--border-secondary)] pt-1">
        <button type="button" data-testid="ai-add" onClick={onAdd}
          className="focus-ring inline-flex min-h-[32px] items-center gap-1 rounded px-2 text-[12px] font-semibold text-[var(--accent-primary)] hover:underline">
          <Icon path={mdiPlus} size={0.5} aria-hidden />Add a file
        </button>
      </div>
    </div>
  );
}

function Editor({ st, entry, scope, notice }: { st: St; entry: Entry; scope: Scope; notice?: boolean }) {
  const ctx = useContext(ScopeCtx);
  const [confirm, setConfirm] = useState(false);
  const k = key(entry.scope, entry.path);
  const readOnly = entry.scope !== scope;
  const value = st.text(k);
  const lines = value.split("\n").length;
  const dirty = st.changed.includes(k);
  return (
    <div className="min-w-0 flex-1" data-testid="ai-editor">
      <div className="mb-2 flex flex-wrap items-center gap-2" data-testid="ai-toolbar">
        <span className="min-w-0 truncate font-mono text-[12px] font-semibold text-[var(--text-primary)]">{entry.path}</span>
        <Badge scope={entry.scope} />
        <span className="flex-1" />
        <Segmented label="View" value={st.preview ? "preview" : "edit"} onChange={(v) => st.setPreview(v === "preview")}
          options={[{ value: "edit", label: "Edit" }, { value: "preview", label: "Preview" }]} />
        {!readOnly && <OverflowMenu label={entry.path} actions={[{ label: "Copy path" }, { label: "Delete file…", danger: true, onSelect: () => setConfirm(true) }]} />}
      </div>
      {notice && (
        <div className="mb-2"><SettingsNotice tone="warning" actions={<button type="button" className={BTN}>Reload from disk</button>}>
          This file changed on disk after you opened it. Saving would overwrite it.
        </SettingsNotice></div>
      )}
      {confirm && (
        <div role="alertdialog" aria-label={`Delete ${baseName(entry.path)}`} data-testid="ai-confirm" className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-[var(--severity-error-border)] bg-[var(--bg-secondary)] px-3 py-2 text-[13px] text-[var(--text-primary)]">
          <span className="flex-1">Delete {baseName(entry.path)}? pi stops reading it.</span>
          <button type="button" className={BTN} onClick={() => setConfirm(false)}>Cancel</button>
          <button type="button" data-testid="ai-confirm-delete" className={`${BTN} text-[var(--severity-error-fg)]`} onClick={() => { st.remove(entry.scope, entry.path); setConfirm(false); }}>Delete</button>
        </div>
      )}
      {readOnly && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]" data-testid="ai-readonly">
          <span className="flex-1">Comes from Global, so it is read-only here.</span>
          <button type="button" className={BTN} data-testid="ai-edit-global" onClick={() => ctx.openFolder?.(null)}>Edit in Global</button>
        </div>
      )}
      {st.preview ? (
        <div data-testid="ai-preview" className="min-h-[360px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4"><Markdown text={value} /></div>
      ) : (
        <textarea data-testid="ai-textarea" aria-label={`Edit ${baseName(entry.path)}`} value={value} readOnly={readOnly} spellCheck={false}
          onChange={(e) => st.setDraft((d) => ({ ...d, [k]: e.target.value }))}
          className={`${CONTROL} min-h-[360px] w-full resize-y py-2 font-mono text-[12px] leading-relaxed read-only:opacity-70`} />
      )}
      <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
        <span>{lines} lines</span>
        {dirty && <span className="text-[var(--severity-warning-fg)]">· changed, not saved</span>}
        <HelpTip label="Saving instructions">Running sessions keep the old text. New sessions read the saved file.</HelpTip>
      </div>
    </div>
  );
}

function EmptyState({ scope, onCreate }: { scope: Scope; onCreate: () => void }) {
  return (
    <div data-testid="ai-empty" className="flex min-w-0 flex-1 flex-wrap items-center gap-3 self-start rounded-lg border border-dashed border-[var(--border-secondary)] p-4">
      <span className="flex items-center gap-1 text-[13px] text-[var(--text-primary)]">
        {scope === "global" ? "No global instructions yet" : `No AGENTS.md in ${FOLDER} yet`}
        <HelpTip label="AGENTS.md">{scope === "global"
          ? "A file of rules pi reads at the start of every session, in every folder."
          : "A file of rules pi reads at the start of every session in this folder, on top of Global."}</HelpTip>
      </span>
      <span className="flex-1" />
      <button type="button" className={BTN_PRIMARY} data-testid="ai-create" onClick={onCreate}>Create AGENTS.md</button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Page body (follows the rail's scope switch; on a phone the page has its own switch)
// ---------------------------------------------------------------------------------------------
function InstructionsBody({ st, inline = false, notice = false }: { st: St; inline?: boolean; notice?: boolean }) {
  const ctx = useContext(ScopeCtx);
  const [local, setLocal] = useState<Scope>("global");
  const scope: Scope = inline ? local : ctx.scope;
  const entries: Entry[] = [
    ...st.files(scope).map((path) => ({ scope, path })),
    ...(scope === "folder" ? st.files("global").map((path) => ({ scope: "global" as Scope, path })) : []),
  ];
  const own = entries.filter((e) => e.scope === scope);
  const picked = st.sel[scope];
  const active = entries.find((e) => e.path === picked && (e.scope === scope || scope === "folder")) ?? own[0] ?? null;
  const create = () => st.create(scope, scope === "global" ? GLOBAL_PATHS[0] : "AGENTS.md", scope === "global" ? GLOBAL_AGENTS.split("\n")[0] + "\n\n- \n" : STARTER);
  const add = () => st.create(scope, scope === "global" ? "~/.pi/agent/notes.md" : ".pi/instructions/new-file.md", "# New file\n\n- \n");
  const empty = own.length === 0;
  return (
    <div data-testid="ai-page">
      <PageHeader
        title="Agent instructions"
        description={scope === "folder" ? `Rules pi reads in ${FOLDER}, on top of Global.` : "Rules pi reads at the start of every session, in every folder."}
        scopeNote={inline && <Segmented label="Editing" value={scope} onChange={(v) => setLocal(v as Scope)} options={[{ value: "global", label: "Global" }, { value: "folder", label: FOLDER }]} />}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <FileList st={st} entries={entries} active={empty ? null : active} scope={scope} onPick={(e) => st.setSel((x) => ({ ...x, [scope]: e.path }))} onAdd={add} />
        {empty && !(active && active.scope !== scope) ? <EmptyState scope={scope} onCreate={create} /> : active && <Editor st={st} entry={active} scope={scope} notice={notice} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Frames' hosts
// ---------------------------------------------------------------------------------------------
function Desk({ scope = "global", init, bar, notice, h = H }: { scope?: Scope; init?: Init; bar?: SaveState; notice?: boolean; h?: number }) {
  const st = useInstructions(init);
  return (
    <div style={{ height: h }}>
      <NextSettings page="agent-instructions" setup={null} scope={scope} folder={FOLDER} saveBar={barOf(st, bar)} dirty={st.changed.length ? ["agent-instructions"] : []}
        children={<InstructionsBody st={st} notice={notice} />} />
    </div>
  );
}
function Phone({ init }: { init?: Init }) {
  const st = useInstructions(init);
  return (
    <div style={{ height: 760 }}>
      <NextPhone page="agent-instructions" saveBar={barOf(st)} pages={{ "agent-instructions": <InstructionsBody st={st} inline /> }} />
    </div>
  );
}

const DIRTY: Init = { draft: { [key("folder", "AGENTS.md")]: `${FOLDER_AGENTS}\n- Mocks go through the mock site, never as static HTML.\n` } };

const mock: Mock = {
  title: "Agent instructions - files, editor, preview",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="instructions" />, fixtures, width: 1200, height: H,
    script: [{ say: "Instructions today", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="instructions" />, fixtures, script: [{ say: "Instructions today", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Agent instructions - global", width: 1200, fixtures,
      why: "F14: 'No markdown files', no way to create one -> instruction files only, an editor and a Preview toggle.",
      current: <Issue n={1} tip="Dead end: no files, no Create" block><div style={{ height: H }}><SettingsPage page="instructions" /></div></Issue>,
      proposed: <Fix n={1} tip="Files list, editor, Preview" block><Desk /></Fix>,
    },
    {
      title: "Agent instructions - folder scope", width: 1200, fixtures,
      why: "F14/F13: the folder list showed every .md. Now only instruction files, with scope badges; Global stays read-only here.",
      proposed: <Fix n={2} tip="Folder files + Global badge rows" block><Desk scope="folder" /></Fix>,
    },
    {
      title: "Agent instructions - edit, preview, switch scope", width: 1200, fixtures,
      why: "The reviewer judges the loop: pick a file, type, see the Save bar count it, flip Preview, move to the folder.",
      proposed: <Desk />,
      script: [
        { say: "Pick the Global SYSTEM.md", target: '[data-testid="ai-file-global-pi-agent-system-md"]', act: "click", expect: (d) => !!d.querySelector('textarea[aria-label="Edit SYSTEM.md"]') },
        { say: "Type a new line", target: '[data-testid="ai-textarea"]', act: "type", text: "Keep answers brief. Say what you are unsure about. Prefer examples." },
        { say: "Save bar counts it", target: "next-save-bar", act: "spot", expect: (d) => !!d.querySelector('[data-testid="next-save-bar"]') },
        { say: "Preview", target: '[data-testid="ai-toolbar"] [role="radio"]:nth-child(2)', act: "click", expect: (d) => !!d.querySelector('[data-testid="ai-preview"]') },
        { say: "Now this folder", target: "next-scope-folder", act: "click", expect: (d) => !!d.querySelector('[data-testid="ai-file-folder-agents-md"]') },
      ],
    },
    {
      title: "Agent instructions - states", width: 1200, fixtures,
      why: "Unsaved edits join the Save bar; Preview renders the text; a disk conflict blocks a blind overwrite.",
      steps: [
        { label: "unsaved", proposed: <Fix n={3} tip="Dot on file, count in Save bar" block><Desk scope="folder" init={DIRTY} /></Fix> },
        { label: "preview", proposed: <Fix n={4} tip="Rendered markdown, same file" block><Desk scope="folder" init={{ ...DIRTY, preview: true }} /></Fix> },
        { label: "saved", proposed: <Desk scope="folder" bar={{ kind: "saved" }} /> },
        { label: "changed on disk", proposed: <Fix n={5} tip="Warns before overwriting" block><Desk scope="folder" init={DIRTY} notice bar={{ kind: "dirty", count: 1, invalid: "Reload or discard to save" }} /></Fix> },
      ],
    },
    {
      title: "Agent instructions - empty (Create AGENTS.md)", width: 1200, fixtures,
      why: "F14: no way to create a global file today. One line saying what it is, one action: Create AGENTS.md.",
      steps: [
        { label: "global", proposed: <Fix n={6} tip="One line + Create AGENTS.md" block><Desk init={{ emptyScopes: ["global"] }} h={520} /></Fix> },
        { label: "this folder", proposed: <Fix n={7} tip="Global file still listed, read-only" block><Desk scope="folder" init={{ emptyScopes: ["folder"] }} h={520} /></Fix> },
      ],
    },
    {
      title: "Agent instructions - create from empty", width: 1200, fixtures,
      why: "Create AGENTS.md drops a starter file into the editor, unsaved, so the Save bar asks to keep it.",
      proposed: <Desk scope="folder" init={{ emptyScopes: ["folder"] }} h={620} />,
      script: [
        { say: "Nothing here yet", target: "ai-empty", act: "spot" },
        { say: "Create AGENTS.md", target: "ai-create", act: "click", expect: (d) => !!d.querySelector('textarea[aria-label="Edit AGENTS.md"]') },
        { say: "It waits for Save", target: "next-save-bar", act: "spot", expect: (d) => !!d.querySelector('[data-testid="next-save-bar"]') },
      ],
    },
    {
      title: "Agent instructions - phone", phone: true, fixtures,
      why: "F10: panes stack (files above, editor below); the page carries its own Global / folder switch.",
      current: <Issue n={8} tip="Same dead end on a phone" block><div style={{ height: 760 }}><SettingsPage page="instructions" /></div></Issue>,
      proposed: <Fix n={8} tip="Stacked panes, own scope switch" block><Phone init={DIRTY} /></Fix>,
    },
  ],
};
export default mock;
