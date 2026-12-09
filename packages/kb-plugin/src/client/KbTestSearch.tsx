/**
 * KbTestSearch — try a query against the folder's SAVED index from the
 * settings page (`GET /api/kb/search`). Read-only: never reindexes, never
 * searches unsaved form state, no trust verdicts.
 *
 * Snippet match markers (`[term]`) render as `<mark>` TEXT NODES — the snippet
 * is never injected as HTML. The body of the page's "Try a search" group: theme tokens only, severity
 * foregrounds only on their severity backgrounds (kit notices / pills).
 *
 * See change: improve-kb-settings-sources-and-search (design D8);
 * redesign-kb-folder-page-and-stale-resolver (design D2).
 */
import { copyText, SettingsNotice, SettingsStatusPill, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiMagnify } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useRef, useState } from "react";
import type { KbSearchDocType, KbSearchResponse } from "../shared/kb-plugin-types.js";
import { searchKb } from "./kb-api.js";

/** Split `a [b] c` into text/mark parts without touching HTML. */
function snippetParts(snippet: string): Array<{ text: string; mark: boolean }> {
  const out: Array<{ text: string; mark: boolean }> = [];
  const re = /\[([^\]]*)\]/g;
  let last = 0;
  for (let m = re.exec(snippet); m; m = re.exec(snippet)) {
    if (m.index > last) out.push({ text: snippet.slice(last, m.index), mark: false });
    out.push({ text: m[1], mark: true });
    last = m.index + m[0].length;
  }
  if (last < snippet.length) out.push({ text: snippet.slice(last), mark: false });
  return out;
}

type Lane = "" | KbSearchDocType;

export function KbTestSearch({ cwd, dirty }: { cwd: string; dirty: boolean }): React.ReactElement {
  const t = useT();
  const [query, setQuery] = useState("");
  const [lane, setLane] = useState<Lane>("");
  const [limit, setLimit] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<KbSearchResponse | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState<string | null>(null);
  const copySeq = useRef(0);

  const submit = async (e?: React.FormEvent): Promise<void> => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await searchKb(cwd, q, { limit, ...(lane ? { docType: lane } : {}) }));
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (path: string): Promise<void> => {
    const seq = ++copySeq.current;
    const ok = await copyText(path);
    if (seq !== copySeq.current) return; // a later click superseded this one
    setCopied(ok ? path : null);
    setCopyFailed(ok ? null : path);
    setTimeout(() => {
      if (seq !== copySeq.current) return;
      setCopied(null);
      setCopyFailed(null);
    }, 1500);
  };

  const field =
    "focus-ring min-h-11 sm:min-h-8 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 py-1 text-sm text-[var(--text-primary)]";

  return (
    <div className="flex flex-col gap-2" data-testid="kb-test-search">
      <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("searchPlaceholder", undefined, "ask the index a question…")}
          aria-label={t("searchInputLabel", undefined, "Search the knowledge base")}
          data-testid="kb-search-input"
          className={`min-w-[200px] flex-1 ${field}`}
        />
        <select value={lane} onChange={(e) => setLane(e.target.value as Lane)} data-testid="kb-search-lane" className={`w-36 ${field}`} aria-label={t("searchLane", undefined, "Look in")}>
          <option value="">{t("laneAll", undefined, "Everything")}</option>
          <option value="agents">{t("laneAgents", undefined, "File index")}</option>
          <option value="doc">{t("laneDoc", undefined, "Docs")}</option>
          <option value="source-md">{t("laneSourceMd", undefined, "Markdown in source")}</option>
        </select>
        <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} data-testid="kb-search-limit" className={`w-20 ${field}`} aria-label={t("searchLimit", undefined, "Limit")}>
          {[5, 10, 20, 50].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <button
          type="submit"
          disabled={busy || !query.trim()}
          data-testid="kb-search-submit"
          className="focus-ring inline-flex min-h-11 sm:min-h-8 items-center gap-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Icon path={mdiMagnify} size={0.6} aria-hidden="true" />
          {t("search", undefined, "Search")}
        </button>
      </form>

      {dirty && (
        <SettingsNotice tone="warning" testId="kb-search-dirty">
          {t("searchDirtyNotice", undefined, "Results reflect the last saved index, not the unsaved changes above.")}
        </SettingsNotice>
      )}
      {error && (
        <SettingsNotice tone="error" role="alert" testId="kb-search-error">
          {error}
        </SettingsNotice>
      )}
      {result?.needsReindex && (
        <SettingsNotice tone="warning" testId="kb-search-needs-reindex">
          {t("searchNeedsReindex", undefined, "The index predates this version — rebuild it, then search again.")}
        </SettingsNotice>
      )}
      {result && !result.needsReindex && (
        <div data-testid="kb-search-results" className="flex flex-col gap-1">
          <div className="text-[12px] text-[var(--text-secondary)]" data-testid="kb-search-summary">
            {t("searchSummary", { count: result.hits.length, ms: result.tookMs }, `${result.hits.length} hits · ${result.tookMs} ms`)}
          </div>
          {result.hits.length === 0 && (
            <div className="text-[12px] text-[var(--text-secondary)]" data-testid="kb-search-empty">
              {t("searchEmpty", undefined, "No matches in the saved index.")}
            </div>
          )}
          {result.hits.map((h, i) => (
            <button
              type="button"
              key={h.chunkId}
              onClick={() => void copy(h.path)}
              data-testid="kb-search-hit"
              title={t("copyPathHint", undefined, "Copy path")}
              className="focus-ring block w-full rounded-md px-1 py-1 text-left hover:bg-[var(--bg-hover)]"
            >
              <div className="flex items-center gap-2 text-[12px]">
                <span className="tabular-nums text-[var(--text-secondary)]">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[var(--text-primary)]">{h.path}</span>
                <SettingsStatusPill tone="neutral">{h.root}</SettingsStatusPill>
                <SettingsStatusPill tone="neutral">{h.docType}</SettingsStatusPill>
                <span className="tabular-nums text-[var(--text-secondary)]">{h.score.toFixed(1)}</span>
              </div>
              <div className="pl-5 text-[12px] text-[var(--text-secondary)]" data-testid="kb-search-snippet">
                {h.headingPath ? `${h.headingPath} - ` : ""}
                {snippetParts(h.snippet).map((p, j) =>
                  p.mark ? (
                    <mark key={`${j}-${p.text}`} className="rounded-sm bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]">{p.text}</mark>
                  ) : (
                    <span key={`${j}-${p.text}`}>{p.text}</span>
                  ),
                )}
              </div>
              {copied === h.path && (
                <SettingsStatusPill tone="success" testId="kb-search-copied">{t("copied", undefined, "Path copied")}</SettingsStatusPill>
              )}
              {copyFailed === h.path && (
                <span aria-live="polite" data-testid="kb-search-copy-failed">
                  <SettingsStatusPill tone="error">{t("copyFailed", undefined, "Copy failed")}</SettingsStatusPill>
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
