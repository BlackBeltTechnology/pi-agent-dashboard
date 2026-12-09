// PROPOSED parts (mock-only) for change redesign-kb-folder-page-and-stale-resolver.
//  - KbFolderPage: the KB page as a Folder settings page (shared shell from @locate/settings-next.tsx,
//    the redesign-settings-ux-and-onboarding kit: PageHeader / Section / Row / ItemRow / Advanced / SaveBar).
//  - ProposedKbSlot: the KB pill with the stale count moved OUT of the pill into a sibling button
//    (the pill stays one nav target; no interactive element nests in its role="button").
//  - ResolveDialog: the confirm, on the REAL `Dialog` (what plugins get as `ui:dialog`).
//  - Host: the plugin runtime contexts a shipped kb-plugin component needs outside DashboardPage.
// Tokens only (ui-contract.md): severity-* for state, accent-solid for the one primary action.
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import { RoleRef, SlotPill, UiPrimitiveProvider } from "@rt/index.ts";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import {
  Advanced, BTN, BTN_PRIMARY, CONTROL, ItemRow, NextSettings, PageHeader, Row, type SaveState, Section, Select, TextInput,
} from "@locate/settings-next.tsx";
import {
  mdiAlertOutline, mdiDatabaseOutline, mdiDatabaseRefreshOutline, mdiFolderOutline, mdiGit, mdiLoading, mdiMagnify, mdiPlus,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useMemo, useState } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { CONFIG, FAST_MODEL, SEARCH_HITS, SOURCES, STATS, TRIAGE } from "./data.ts";

// ---------------------------------------------------------------------------------------------
// Host: runtime contexts + an in-memory router for a shipped plugin component in a close-up frame.
// ---------------------------------------------------------------------------------------------
export function Host({ children }: { children: ReactNode }) {
  const primitives = useMemo(() => createHostPrimitiveRegistry(), []);
  const registry = useMemo(() => createSlotRegistry(), []);
  const loc = useMemo(() => memoryLocation({ path: "/" }), []);
  return (
    <UiPrimitiveProvider value={primitives}>
      <PluginContextProvider registry={registry} connectionStatus="connected">
        <Router hook={loc.hook}>{children}</Router>
      </PluginContextProvider>
    </UiPrimitiveProvider>
  );
}

// ---------------------------------------------------------------------------------------------
// The slot (sidebar folder pill / worktree session-card row)
// ---------------------------------------------------------------------------------------------
const UNIT = "text-[11px] font-semibold text-[var(--text-secondary)]";
/** Shipped card reindex control classes (FolderKbSection.tsx), unchanged. */
const CARD_CTRL =
  "focus-ring shrink-0 h-11 w-11 sm:h-8 sm:w-8 rounded-md flex items-center justify-center border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";
/** New: the stale count as its own button. Warning severity family (same as today's marker), 44 px on touch. */
const STALE_BTN =
  "focus-ring shrink-0 inline-flex items-center justify-center gap-0.5 h-11 min-w-11 sm:h-8 sm:min-w-8 px-1.5 rounded-md border text-[12px] font-semibold tabular-nums border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)] hover:brightness-110 cursor-pointer";

export interface ProposedKbSlotProps {
  placement: "sidebar" | "card";
  staleCount?: number;
  /** A resolver session for this folder is running: the button opens it instead of asking again. */
  resolving?: boolean;
  onResolve?: () => void;
  onOpenPage?: () => void;
  /** Wraps the new stale button (rings). */
  wrapStale?: (el: ReactNode) => ReactNode;
}

export function ProposedKbSlot({ placement, staleCount = STATS.staleCount, resolving, onResolve, onOpenPage, wrapStale = (el) => el }: ProposedKbSlotProps) {
  const label = resolving ? `Resolving ${staleCount} stale rows - open the session` : `Resolve ${staleCount} stale rows`;
  // Card only: the stale count is its own button. The sidebar keeps today's in-pill marker (user decision 2026-12-08).
  const stale = placement === "card" && staleCount > 0 && (
    <span title={label} className="shrink-0 flex items-center">
      <button type="button" data-testid="kb-stale-resolve" aria-label={label} onClick={(e) => { e.stopPropagation(); onResolve?.(); }} className={STALE_BTN}>
        <Icon path={resolving ? mdiLoading : mdiAlertOutline} size={0.55} aria-hidden className={resolving ? "motion-safe:animate-spin" : undefined} />
        <span aria-hidden>{staleCount}</span>
      </button>
    </span>
  );
  return (
    <div data-testid="folder-kb-section" data-state={staleCount > 0 ? "stale" : "populated"}
      className={placement === "card" ? "flex items-center gap-1.5 min-w-0 [&>[role=button]]:flex-1 [&>[role=button]]:min-w-0" : "flex items-center gap-1.5 min-w-0 [&>[role=button]]:flex-1 [&>[role=button]]:min-w-0"}>
      <SlotPill surface={placement === "card" ? "flat" : "raised"} glyph={mdiDatabaseOutline} accent="cyan" label="Knowledge base"
        activateTestId="folder-kb-open-settings" activateTitle={`${STATS.files} files · ${STATS.chunks} chunks${staleCount > 0 ? ` · ${staleCount} stale` : ""} - open Knowledge base settings`} onActivate={onOpenPage}>
        <span data-testid="folder-kb-count" className="flex items-baseline gap-1.5 min-w-0">
          <span data-testid="folder-kb-chunks" className="shrink-0 tabular-nums">{STATS.chunks.toLocaleString()}</span>
          <span className={`min-w-0 truncate ${UNIT}`}>chunks</span>
          {placement === "sidebar" && staleCount > 0 && (
            <span data-testid="folder-kb-stale" title={`${staleCount} stale`}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 py-px text-[11px] font-semibold border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]">
              <Icon path={mdiAlertOutline} size={0.5} aria-hidden="true" /><span aria-hidden="true">{staleCount}</span><span className="sr-only">{`${staleCount} stale`}</span>
            </span>
          )}
        </span>
      </SlotPill>
      {stale && wrapStale(stale)}
      {placement === "card" && (
        <span title="Reindex now" className="shrink-0 flex items-center">
          <button type="button" data-testid="folder-kb-card-reindex" aria-label="Reindex now" className={CARD_CTRL}>
            <Icon path={mdiDatabaseRefreshOutline} size={0.7} />
          </button>
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The confirm (real Dialog). Variants cover the states the server can report before a spawn.
// ---------------------------------------------------------------------------------------------
export type ResolveVariant = "ready" | "no-fast-role" | "no-baseline-only" | "offline" | "no-subagents" | "low-limit" | "counting" | "failed";

function Fact({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-1.5">
      <dt className="w-28 shrink-0 text-[12px] text-[var(--text-secondary)]">{k}</dt>
      <dd className="min-w-0 flex-1 text-[13px] text-[var(--text-primary)]">{children}</dd>
    </div>
  );
}

export function ResolveBody({ variant = "ready", folder = "pi-agent-dashboard" }: { variant?: ResolveVariant; folder?: string }) {
  const checkable = variant === "no-baseline-only" ? 0 : TRIAGE.withDiff;
  return (
    <div className="flex flex-col gap-3 text-[13px]" data-testid="kb-resolve-body">
      <p className="text-[var(--text-secondary)]">
        A new session starts in <span className="font-semibold text-[var(--text-primary)]">{folder}</span> and checks each row against the
        change to its file. Rows that no longer match are rewritten; rows it can confirm or rewrite are marked current. Nothing is committed.
      </p>
      <dl className="divide-y divide-[var(--border-secondary)] rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3">
        <Fact k="Rows to check">
          {variant === "counting" || variant === "failed" ? <span data-testid="kb-resolve-counting">Counting…</span> : <><span className="tabular-nums">{checkable}</span> in {TRIAGE.agentsFiles} AGENTS.md files</>}
          {variant !== "counting" && variant !== "failed" && (TRIAGE.noBaseline > 0 || variant === "no-baseline-only") && (
            <div className="mt-1"><SettingsNotice tone="warning" testId="kb-resolve-no-baseline">
              {variant === "no-baseline-only" ? TRIAGE.stale : TRIAGE.noBaseline} without a recorded version - left stale for you to check
            </SettingsNotice></div>
          )}
        </Fact>
        <Fact k="Model">
          {variant === "no-fast-role" ? (
            <SettingsNotice tone="warning" testId="kb-resolve-no-fast">
              No fast model set. <a href="/settings/default-model" className="underline text-[var(--link)]">Set it in Default model &amp; roles</a>
            </SettingsNotice>
          ) : (
            <RoleRef role="fast" model={FAST_MODEL} />
          )}
        </Fact>
        <Fact k="In parallel">
          {variant === "low-limit" ? (
            <span data-testid="kb-resolve-low-limit">4 agents at a time (your subagent limit), read-only.{" "}
              <a href="/settings/plugins/subagents" className="underline text-[var(--link)]">Raise the limit in Subagent settings</a></span>
          ) : "8 agents at a time, read-only; the session writes the rows"}
        </Fact>
        <Fact k="Afterwards">Review the AGENTS.md diff in the session, commit it yourself</Fact>
      </dl>
      {variant === "failed" && (
        <SettingsNotice tone="error" role="alert" testId="kb-resolve-failed" onRetry={() => {}} retryLabel="Retry">Counting stale rows took too long.</SettingsNotice>
      )}
      {variant === "no-subagents" && (
        <SettingsNotice tone="warning" testId="kb-resolve-no-subagents">Needs the pi-dashboard-subagents extension to run agents in parallel. <a href="/settings/add-ons" className="underline text-[var(--link)]">Open Add-ons</a></SettingsNotice>
      )}
      {variant === "offline" && (
        <SettingsNotice tone="error" role="alert" testId="kb-resolve-offline">Not connected to the dashboard server. Reconnect to start a session.</SettingsNotice>
      )}
    </div>
  );
}

export function ResolveDialog({ open = true, variant = "ready", onClose = () => {}, onStart = () => {}, wrap = (el) => el }: {
  open?: boolean; variant?: ResolveVariant; onClose?: () => void; onStart?: () => void; wrap?: (el: ReactNode) => ReactNode;
}) {
  const blocked = variant === "no-fast-role" || variant === "no-baseline-only" || variant === "offline" || variant === "no-subagents" || variant === "counting" || variant === "failed";
  return (
    <Dialog open={open} onClose={onClose} title={`Resolve ${TRIAGE.stale} stale rows?`} icon={mdiAlertOutline} size="md" testId="kb-resolve-dialog">
      {wrap(<ResolveBody variant={variant} />)}
      <Dialog.Footer>
        <Dialog.Cancel onClick={onClose} autoFocus testId="kb-resolve-cancel" />
        <Dialog.Action onClick={onStart} disabled={blocked} testId="kb-resolve-start">Start session</Dialog.Action>
      </Dialog.Footer>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------
// The KB page as a Folder settings page.
// ---------------------------------------------------------------------------------------------
export const KB_PAGE_ID = "f-kb";
export const FOLDER_ADDONS = [{ id: KB_PAGE_ID, label: "Knowledge base", icon: mdiDatabaseOutline }];

const kindIcon = (k: string) => (k === "git" ? mdiGit : mdiFolderOutline);

export interface KbFolderPageProps {
  staleCount?: number;
  resolving?: boolean;
  onResolve?: () => void;
  /** Wrappers (rings) per region; identity by default. */
  ring?: Partial<Record<"bootstrap" | "status" | "stale" | "sources" | "advanced" | "search", (el: ReactNode) => ReactNode>>;
  searched?: boolean;
  /** Worktree with no settings file of its own (today's Create config / Copy from parent). */
  bootstrap?: boolean;
}

export function KbFolderPage({ staleCount = STATS.staleCount, resolving, onResolve, ring = {}, searched, bootstrap }: KbFolderPageProps) {
  const r = (k: keyof NonNullable<KbFolderPageProps["ring"]>, el: ReactNode) => (ring[k] ? ring[k]!(el) : el);
  const [q, setQ] = useState(searched ? "stale row triage" : "");
  const [hits, setHits] = useState(searched);
  return (
    <div data-testid="kb-settings-page">
      <PageHeader title="Knowledge base" description="Markdown this folder's agents search before reading code." />
      {bootstrap && r("bootstrap", (
        <Section title="Settings file" testId="kb-section-bootstrap">
          <Row label="No settings file in this folder" testId="kb-row-bootstrap" note={<SettingsNotice tone="info">Uses the defaults.</SettingsNotice>}>
            <button type="button" className={BTN} data-testid="kb-copy-parent">Copy from parent</button>
            <button type="button" className={BTN} data-testid="kb-create-config">Create settings</button>
          </Row>
        </Section>
      ))}
      {r("status", (
        <Section title="Index" help="The search index for this folder. It updates by itself when files change; reindex rebuilds it." testId="kb-section-index">
          <Row label="Index" testId="kb-row-index"
            status={<SettingsStatusPill tone="success">Up to date</SettingsStatusPill>}
            note={`${STATS.files.toLocaleString()} files · ${STATS.chunks.toLocaleString()} chunks from ${SOURCES.sources.length - 1} sources`}>
            <button type="button" className={BTN} data-testid="kb-reindex-now"><Icon path={mdiDatabaseRefreshOutline} size={0.6} aria-hidden />Reindex now</button>
          </Row>
          {r("stale", (
            <Row label="Stale rows" testId="kb-row-stale"
              help="An AGENTS.md row is stale when its file changed after the row was last checked. The row may still be right; resolving checks each one against the change."
              status={staleCount > 0
                ? <SettingsStatusPill tone="warning">{resolving ? "Resolving…" : `${staleCount} stale`}</SettingsStatusPill>
                : <SettingsStatusPill tone="success">None</SettingsStatusPill>}
              note={resolving ? "A resolver session is running in this folder." : staleCount > 0 ? "Files changed after their AGENTS.md row was checked." : undefined}>
              {staleCount > 0 && (
                <button type="button" className={BTN} data-testid="kb-resolve-open" onClick={onResolve}>
                  {resolving ? "Open session" : "Resolve…"}
                </button>
              )}
            </Row>
          ))}
        </Section>
      ))}
      {r("sources", (
        <Section title="Sources" help="Folders and repositories indexed for this folder, highest priority first." testId="kb-section-sources"
          actions={<button type="button" className={BTN} data-testid="kb-source-add-open"><Icon path={mdiPlus} size={0.6} aria-hidden />Add source</button>}>
          {SOURCES.sources.map((s, i) => (
            <ItemRow key={s.ref} testId="kb-source-row" icon={kindIcon(s.kind)} title={<span className="font-mono">{s.ref}</span>}
              meta={s.trusted === false ? `${s.kind} · not indexed until trusted` : `${s.kind} · ${s.files.toLocaleString()} files`}
              status={s.trusted === false ? <SettingsStatusPill tone="warning">Not trusted</SettingsStatusPill> : undefined}
              action={s.trusted === false ? <button type="button" className={BTN} data-testid="kb-source-trust">Trust…</button> : undefined}
              menu={[
                { label: "Set priority…" },
                ...(i > 0 ? [{ label: "Move up" }] : []),
                ...(i < SOURCES.sources.length - 1 ? [{ label: "Move down" }] : []),
                { label: "Remove", danger: true },
              ]} />
          ))}
        </Section>
      ))}
      {r("advanced", (
        <Advanced count={3} label="Files and storage">
          <Row label="Include" stacked help="Glob patterns of files to index, one per line." keyName="include" def="**/*.md">
            <textarea aria-label="Include" data-testid="kb-include" rows={2} defaultValue={CONFIG.config.include.join("\n")} className={`${CONTROL} w-full py-1 font-mono`} />
          </Row>
          <Row label="Exclude" stacked help="Glob patterns skipped while indexing, one per line." keyName="exclude">
            <textarea aria-label="Exclude" data-testid="kb-exclude" rows={4} defaultValue={CONFIG.config.exclude.join("\n")} className={`${CONTROL} w-full py-1 font-mono`} />
          </Row>
          <Row label="Index file" stacked help="Where the search index is stored." keyName="dbPath">
            <TextInput mono label="Index file" value={CONFIG.config.dbPath} />
          </Row>
        </Advanced>
      ))}
      {r("search", (
        <Section title="Try a search" help="Ask the saved index a question. Unsaved changes are not searched until you save and reindex." testId="kb-section-search">
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); setHits(true); }}>
            <TextInput label="Search the knowledge base" value={q} onChange={setQ} placeholder="Ask the index a question" width="min-w-[200px] flex-1" />
            <Select label="Look in" value="all" width="w-36" options={[{ value: "all", label: "Everything" }, { value: "agents", label: "File index" }, { value: "doc", label: "Docs" }, { value: "source-md", label: "Markdown in source" }]} />
            <Select label="Limit" value="10" width="w-20" options={["5", "10", "20", "50"]} />
            <button type="submit" className={BTN} data-testid="kb-search-submit"><Icon path={mdiMagnify} size={0.6} aria-hidden />Search</button>
          </form>
          {hits && (
            <ul className="flex flex-col gap-1" data-testid="kb-search-results">
              <li className="text-[12px] text-[var(--text-secondary)]" data-testid="kb-search-summary">{SEARCH_HITS.length} hits · 4 ms</li>
              {SEARCH_HITS.map((h, i) => (
                <li key={h.path} className="py-1">
                  <div className="flex items-center gap-2 text-[12px]">
                    <span className="tabular-nums text-[var(--text-secondary)]">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[var(--text-primary)]">{h.path}</span>
                    <SettingsStatusPill tone="neutral">{h.path.split("/")[0]}</SettingsStatusPill>
                    <SettingsStatusPill tone="neutral">{h.docType}</SettingsStatusPill>
                    <span className="tabular-nums text-[var(--text-secondary)]">{h.score.toFixed(1)}</span>
                  </div>
                  <div className="truncate pl-5 text-[12px] text-[var(--text-secondary)]">{h.headingPath} - {h.snippet}</div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      ))}
    </div>
  );
}

/** Folder settings shell opened on the KB page (Folder settings › Add-on settings › Knowledge base). */
export function KbFolderSettings({ page, saveBar = { kind: "clean" }, overlay, staleCount = STATS.staleCount }: {
  page: ReactNode; saveBar?: SaveState; overlay?: ReactNode; staleCount?: number;
}) {
  return (
    <NextSettings page={KB_PAGE_ID} scope="folder" folderId="dash" folderAddons={FOLDER_ADDONS} saveBar={saveBar} overlay={overlay} setup={null}
      railStatus={staleCount > 0 ? { [KB_PAGE_ID]: { tone: "warning", label: String(staleCount), sr: `${staleCount} stale rows` } } : {}}
      pages={{ [KB_PAGE_ID]: page }} />
  );
}

export { BTN_PRIMARY };
