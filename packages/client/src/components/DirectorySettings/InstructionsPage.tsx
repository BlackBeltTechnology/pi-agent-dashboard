/**
 * Agent instructions — one flat list of instruction files + an editor with Preview, for Settings
 * (Global: `~/.pi/agent/`) and Folder settings (`cwd` set: the folder's own files, then the read-only Global
 * files under "Also applies").
 *
 * State: per-file drafts, so switching files never loses an edit and each file row shows its own unsaved
 * dot. Saving: in Settings the page registers ONE draft source with the shell (its Save bar owns Save /
 * Discard / Retry and the "Reload or discard to save" block); Folder settings has no shell, so the page
 * renders the same `SaveBar` itself. Writes are optimistic-concurrency (`mtime`; a stale write answers 409
 * and raises the changed-on-disk warning); a new file is written with `create:true`.
 * The selected file is the URL (`?file=<relPath>`, `global:<relPath>` for a Global file in Folder
 * settings): each pick is a history push, unknown/absent falls back to AGENTS.md, then the first file.
 *
 * See change: redesign-settings-ux-and-onboarding (12.4, 16.4); directory-settings-page-and-scoped-md-editing (history).
 */

import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { Confirm } from "@blackbelt-technology/pi-dashboard-client-utils/Confirm";
import type { MdCandidate } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import type { ApiResponse } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { getApiBase } from "../../lib/api/api-context.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { useOverlayDismissGuard } from "../overlay/overlay-dismiss-guard.js";
import { BTN_PRIMARY } from "../settings/kit/index.js";
import { useOptionalSettingsPage } from "../settings/pages/page-context.js";
import { SAVED_VISIBLE_MS, type SaveOutcome } from "../settings/settings-controller.js";
import { SaveBar } from "../settings/shell/SaveBar.js";
import { InstructionsEditorPane } from "./InstructionsEditorPane.js";
import { entryKey, type InstructionEntry, InstructionsFileList, validateNewInstructionName } from "./InstructionsFileList.js";
import { filterInstructionCandidates, type InstructionScope } from "./instruction-files.js";

interface Props {
  /** Folder scope when set; Global (`~/.pi/agent`) when absent. */
  cwd?: string;
  /** Rendered above the page body inside the scroll area (Folder settings passes its page header). */
  header?: ReactNode;
}

interface Loaded { content: string; mtime: number }
const RELOAD_OR_DISCARD = "Reload or discard to save";
const GLOBAL_ROOT = "~/.pi/agent";

const mdUrl = (cwd: string | undefined, path: string) => {
  const base = `${getApiBase()}/api/file/md-read?path=${encodeURIComponent(path)}`;
  return cwd ? `${base}&cwd=${encodeURIComponent(cwd)}` : base;
};

async function fetchCandidates(cwd?: string): Promise<MdCandidate[]> {
  const url = `${getApiBase()}/api/file/md-candidates${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ""}`;
  const body = (await (await fetch(url)).json()) as ApiResponse<{ candidates?: MdCandidate[] }>;
  return body.success ? body.data?.candidates ?? [] : [];
}

async function readFileAt(cwd: string | undefined, path: string): Promise<Loaded> {
  const body = (await (await fetch(mdUrl(cwd, path))).json()) as ApiResponse<{ content?: string; mtime?: number }>;
  if (!body.success || typeof body.data?.content !== "string") throw new Error(body.success ? "File is not readable as text" : body.error ?? "Failed to load file");
  return { content: body.data.content, mtime: body.data.mtime ?? 0 };
}

const STARTER_FOLDER = (name: string) => `# ${name}\n\nRules pi reads at the start of every session in this folder.\n\n## Commands\n\n- Install:\n- Test:\n\n## Rules\n\n-\n`;
const STARTER_GLOBAL = "# How I work\n\nRules pi reads at the start of every session, in every folder.\n\n- \n";
const leafOf = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;

/** Resolve which entry `?file=` names; absent / unknown falls back to AGENTS.md, then the first own file. */
function resolveEntry(entries: InstructionEntry[], fileParam: string | null, scope: InstructionScope): InstructionEntry | null {
  if (fileParam) {
    const global = scope === "folder" && fileParam.startsWith("global:");
    const rel = global ? fileParam.slice("global:".length) : fileParam;
    const hit = entries.find((e) => e.scope === (global ? "global" : scope) && e.relPath === rel);
    if (hit) return hit;
  }
  const own = entries.filter((e) => e.scope === scope);
  return own.find((e) => e.relPath === "AGENTS.md") ?? own[0] ?? null;
}

export function InstructionsPage({ cwd, header }: Props) {
  const scope: InstructionScope = cwd ? "folder" : "global";
  const ownBar = !!cwd;
  const [location, navigate] = useLocation();
  const [searchParams] = useSearchParams();
  const fileParam = searchParams.get("file");
  const shell = useOptionalSettingsPage();

  const [own, setOwn] = useState<InstructionEntry[]>([]);
  const [inherited, setInherited] = useState<InstructionEntry[]>([]);
  const [created, setCreated] = useState<InstructionEntry[]>([]);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [stale, setStale] = useState<Record<string, boolean>>({});
  const [readError, setReadError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [outcome, setOutcome] = useState<SaveOutcome>({ kind: "idle" });
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const loadSeq = useRef(0);

  const toEntries = useCallback((cands: MdCandidate[], s: InstructionScope): InstructionEntry[] =>
    filterInstructionCandidates(cands, s).map((c) => ({ scope: s, relPath: c.relPath, path: c.path })), []);

  const loadLists = useCallback(async () => {
    try {
      const [mine, theirs] = await Promise.all([fetchCandidates(cwd), cwd ? fetchCandidates(undefined) : Promise.resolve([] as MdCandidate[])]);
      setOwn(toEntries(mine, scope));
      setInherited(cwd ? toEntries(theirs, "global") : []);
    } catch {
      setOwn([]); setInherited([]);
    } finally {
      setLoadedOnce(true);
    }
  }, [cwd, scope, toEntries]);
  useEffect(() => { void loadLists(); }, [loadLists]);

  const entries = useMemo(() => {
    const listed = new Set(own.map(entryKey));
    return [...own, ...created.filter((e) => !listed.has(entryKey(e))), ...inherited];
  }, [own, created, inherited]);
  const active = loadedOnce ? resolveEntry(entries, fileParam, scope) : null;
  const activeKey = active ? entryKey(active) : null;
  const readOnly = !!active && active.scope !== scope;

  const text = (k: string) => drafts[k] ?? loaded[k]?.content ?? "";
  const createdKeys = useMemo(() => new Set(created.map(entryKey)), [created]);
  const dirtyKeys = useMemo(() => new Set(Object.keys(drafts).filter((k) => createdKeys.has(k) || drafts[k] !== loaded[k]?.content)), [drafts, loaded, createdKeys]);
  const dirtyRef = useRef(dirtyKeys); dirtyRef.current = dirtyKeys;
  const isDirty = dirtyKeys.size > 0;
  const staleDirty = [...dirtyKeys].some((k) => stale[k]);
  const invalidReason = staleDirty ? RELOAD_OR_DISCARD : null;

  const cwdFor = useCallback((e: InstructionEntry) => (e.scope === "folder" ? cwd : undefined), [cwd]);

  // Load the active file once (new files have no disk copy).
  useEffect(() => {
    if (!active || active.isNew || createdKeys.has(entryKey(active)) || loaded[entryKey(active)]) { setReadError(null); return; }
    const seq = ++loadSeq.current;
    const k = entryKey(active);
    setReadError(null);
    readFileAt(cwdFor(active), active.path)
      .then((l) => { if (seq === loadSeq.current) setLoaded((m) => ({ ...m, [k]: l })); })
      .catch((err) => { if (seq === loadSeq.current) setReadError(err instanceof Error ? err.message : "Network error"); });
  }, [active, createdKeys, loaded, cwdFor]);

  // Changed on disk after it was opened: re-check the open file when the tab regains focus.
  useEffect(() => {
    if (!active || createdKeys.has(entryKey(active))) return;
    const k = entryKey(active);
    const check = () => {
      const base = loaded[k];
      if (!base || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
      readFileAt(cwdFor(active), active.path).then((disk) => {
        if (disk.mtime === base.mtime) return;
        if (active.scope !== scope) setLoaded((m) => ({ ...m, [k]: disk }));
        else setStale((s) => ({ ...s, [k]: true }));
      }).catch(() => undefined);
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => { window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [active, loaded, createdKeys, cwdFor, scope]);

  // beforeunload while dirty (Folder settings only: the Settings shell guards its own navigation).
  useEffect(() => {
    if (!ownBar || !isDirty) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [ownBar, isDirty]);

  const pick = useCallback((e: InstructionEntry) => {
    const ref = e.scope === scope ? e.relPath : `global:${e.relPath}`;
    setPreview(false);
    navigate(`${location}?file=${encodeURIComponent(ref).replace(/%3A/gi, ":").replace(/%2F/gi, "/")}`);
  }, [scope, location, navigate]);

  const setDraft = useCallback((e: InstructionEntry, v: string) => {
    const k = entryKey(e);
    setDrafts((d) => {
      if (!createdKeys.has(k) && v === loaded[k]?.content) { const { [k]: _gone, ...rest } = d; return rest; }
      return { ...d, [k]: v };
    });
  }, [loaded, createdKeys]);

  const startNew = useCallback((relPath: string, body: string) => {
    const path = cwd ? `${cwd.replace(/[\\/]+$/, "")}/${relPath}` : `${GLOBAL_ROOT}/${relPath}`;
    const entry: InstructionEntry = { scope, relPath, path, isNew: true };
    setCreated((c) => [...c.filter((x) => entryKey(x) !== entryKey(entry)), entry]);
    setDrafts((d) => ({ ...d, [entryKey(entry)]: body }));
    pick(entry);
  }, [cwd, scope, pick]);

  const addFile = (rel: string): string | null => {
    const bad = validateNewInstructionName(rel, scope, (r) => entries.some((e) => e.scope === scope && e.relPath === r));
    if (bad) return bad;
    startNew(rel, rel.endsWith("AGENTS.md") ? "# New file\n\n- \n" : "");
    return null;
  };

  // Save: write every dirty file. A 409 raises the changed-on-disk warning for that file; any failure throws
  // (the shell / own bar keeps the draft and the count, and Retry resubmits).
  const commit = useCallback(async () => {
    const failed: string[] = [];
    const saved = new Set<string>();
    for (const k of dirtyRef.current) {
      const e = entries.find((x) => entryKey(x) === k);
      if (!e) continue;
      const isNew = createdKeys.has(k);
      const name = e.relPath;
      try {
        const res = await fetch(`${getApiBase()}/api/file/write`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...(cwdFor(e) ? { cwd: cwdFor(e) } : {}), path: e.path, content: drafts[k] ?? "", mtime: isNew ? 0 : loaded[k]?.mtime ?? 0, ...(isNew ? { create: true } : {}) }),
        });
        const body = (await res.json()) as ApiResponse<{ mtime: number }>;
        if (res.status === 200 && body.success && body.data) {
          setLoaded((m) => ({ ...m, [k]: { content: drafts[k] ?? "", mtime: body.data!.mtime } }));
          saved.add(k);
        } else if (res.status === 409) {
          setStale((s) => ({ ...s, [k]: true }));
          failed.push(`${name}: ${i18nT("instructions.changedShort", undefined, "changed on disk")}`);
        } else {
          failed.push(`${name}: ${body.success ? "write failed" : body.error ?? `save failed (${res.status})`}`);
        }
      } catch (err) {
        failed.push(`${name}: ${err instanceof Error ? err.message : "network error"}`);
      }
    }
    if (saved.size > 0) {
      setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !saved.has(k))));
      setCreated((c) => c.filter((e) => !saved.has(entryKey(e))));
      void loadLists();
    }
    if (failed.length > 0) throw new Error(failed.join(", "));
  }, [entries, createdKeys, drafts, loaded, cwdFor, loadLists]);

  const reset = useCallback(() => {
    setDrafts({});
    setCreated([]);
    setPageError(null);
    const staleKeys = Object.keys(stale).filter((k) => stale[k]);
    if (staleKeys.length > 0) {
      setStale({});
      setLoaded((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !staleKeys.includes(k))));
    }
  }, [stale]);

  useSettingsDraftSource({ id: "agent-instructions", page: "agent-instructions", isDirty, commit, reset });
  const setFieldInvalid = shell?.setFieldInvalid;
  useEffect(() => {
    if (ownBar || !setFieldInvalid) return;
    setFieldInvalid("agent-instructions", invalidReason);
    return () => setFieldInvalid("agent-instructions", null);
  }, [ownBar, setFieldInvalid, invalidReason]);

  // Folder settings own Save bar.
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (savedTimer.current) clearTimeout(savedTimer.current); }, []);
  const ownSave = useCallback(async () => {
    setSaving(true); setOutcome({ kind: "saving" });
    try {
      await commit();
      setOutcome({ kind: "saved" });
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setOutcome({ kind: "idle" }), SAVED_VISIBLE_MS);
    } catch (err) {
      setOutcome({ kind: "error", reason: err instanceof Error ? err.message : "save failed" });
    } finally {
      setSaving(false);
    }
  }, [commit]);
  const ownDiscard = useCallback(() => { reset(); setOutcome({ kind: "idle" }); }, [reset]);

  // Folder settings can be an overlay: dismissing with unsaved edits asks first. See change: add-route-backed-overlay-dialogs (6.4).
  const leaveOverlay = useOverlayDismissGuard(ownBar && isDirty, () => setConfirmLeave(true));

  const reloadActive = useCallback(() => {
    if (!active) return;
    const k = entryKey(active);
    readFileAt(cwdFor(active), active.path)
      .then((l) => {
        setLoaded((m) => ({ ...m, [k]: l }));
        setDrafts((d) => { const { [k]: _gone, ...rest } = d; return rest; });
        setStale((s) => ({ ...s, [k]: false }));
        setPageError(null);
      })
      .catch((err) => setPageError(err instanceof Error ? err.message : "Network error"));
  }, [active, cwdFor]);

  const deleteActive = useCallback(async () => {
    if (!active) return;
    const k = entryKey(active);
    if (!createdKeys.has(k)) {
      try {
        const res = await fetch(`${getApiBase()}/api/file/delete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...(cwdFor(active) ? { cwd: cwdFor(active) } : {}), path: active.path }),
        });
        const body = (await res.json()) as ApiResponse;
        if (!body.success) { setPageError(body.error ?? `Delete failed (${res.status})`); return; }
      } catch (err) {
        setPageError(err instanceof Error ? err.message : "Network error");
        return;
      }
    }
    const drop = <T,>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).filter(([x]) => x !== k));
    setDrafts(drop); setLoaded(drop); setStale(drop);
    setCreated((c) => c.filter((e) => entryKey(e) !== k));
    setPageError(null);
    navigate(location, { replace: true });
    void loadLists();
  }, [active, createdKeys, cwdFor, navigate, location, loadLists]);

  const empty = loadedOnce && !active;
  // Derived, not state: the editor must never mount with "" for a file whose text has not arrived yet.
  const loading = !!active && !createdKeys.has(activeKey as string) && !loaded[activeKey as string] && !readError;
  const unsavedLabel = i18nT("instructions.thisFile", undefined, "this file");

  return (
    <>
      <div className={ownBar ? "flex-1 min-h-0 overflow-y-auto p-4 md:p-6" : ""} data-testid="instructions-page">
        {header}
        <div className="flex flex-col gap-3 md:flex-row md:items-start">
          <InstructionsFileList entries={entries} scope={scope} activeKey={activeKey} dirtyKeys={dirtyKeys} onPick={pick} onAdd={addFile} />
          {empty ? (
            <div data-testid="ai-empty" className="flex min-w-0 flex-1 flex-wrap items-center gap-3 self-start rounded-lg border border-dashed border-[var(--border-secondary)] p-4">
              <span className="text-[13px] text-[var(--text-primary)]">
                {cwd
                  ? i18nT("instructions.emptyFolder", { folder: leafOf(cwd) }, `No AGENTS.md in ${leafOf(cwd)} yet`)
                  : i18nT("instructions.emptyGlobal", undefined, "No global instructions yet")}
              </span>
              <span className="flex-1" />
              <button type="button" className={BTN_PRIMARY} data-testid="ai-create" onClick={() => startNew("AGENTS.md", cwd ? STARTER_FOLDER(leafOf(cwd)) : STARTER_GLOBAL)}>
                {i18nT("instructions.create", undefined, "Create AGENTS.md")}
              </button>
            </div>
          ) : active && (
            <InstructionsEditorPane
              entry={active}
              value={text(activeKey as string)}
              loading={loading}
              readError={readError}
              errorText={pageError}
              readOnly={readOnly}
              dirty={dirtyKeys.has(activeKey as string)}
              stale={!!stale[activeKey as string]}
              preview={preview}
              onPreview={setPreview}
              onChange={(v) => setDraft(active, v)}
              onReload={reloadActive}
              onDelete={() => void deleteActive()}
              onEditInGlobal={() => navigate(`/settings/agent-instructions?file=${encodeURIComponent(active.relPath).replace(/%2F/gi, "/")}`)}
            />
          )}
        </div>
      </div>

      {ownBar && (
        <SaveBar
          isDirty={isDirty}
          unsavedCount={dirtyKeys.size}
          outcome={outcome}
          saving={saving}
          restarting={false}
          invalidReasons={invalidReason ? [invalidReason] : []}
          pages={[]}
          onSave={() => void ownSave()}
          onDiscard={ownDiscard}
          onRestart={() => undefined}
          onNavigate={() => undefined}
        />
      )}

      {/* Unsaved-changes guard on overlay dismissal (backdrop / Escape / ✕) */}
      <Confirm
        open={confirmLeave}
        testId="instructions-overlay-leave-confirm"
        intent="danger"
        title={i18nT("common.discardUnsavedChanges", undefined, "Discard unsaved changes?")}
        message={i18nT("common.discardUnsavedToFile", undefined, `Discard unsaved changes to ${active?.relPath ?? unsavedLabel}?`)}
        confirmLabel={i18nT("common.discard", undefined, "Discard")}
        onConfirm={() => { setConfirmLeave(false); reset(); leaveOverlay(); }}
        onClose={() => setConfirmLeave(false)}
      />
    </>
  );
}
