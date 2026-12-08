import { mdiClose, mdiMagnify } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useId, useRef, useState } from "react";
import { useI18n } from "../../../lib/i18n/i18n.js";
import type { SearchHit } from "../search/settings-search.js";
import { GROUP_LABEL, RAIL_ACTIVE, RAIL_IDLE } from "./SettingsRail.js";

const SUGGESTIONS = ["tunnel", "theme", "heap"] as const;

/** Wrap each query word found in `text` in a bold, underlined `<mark>`. */
function Mark({ text, query }: { text: string; query: string }) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return (
    <>
      {text.split(re).map((part, i) =>
        terms.includes(part.toLowerCase()) ? (
          <mark key={i} className="bg-transparent font-bold text-[var(--text-primary)] underline decoration-[var(--accent-primary)] underline-offset-2">{part}</mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

/**
 * The rail's search: a real combobox input at the top of the rail (and of the phone list) plus its
 * grouped results listbox. The parent hides its page list while `query` is non-blank, keeps the open
 * page open, and navigates in `onPick`. `/` or ⌘K/Ctrl+K focuses the box from anywhere in Settings
 * (not while typing in an input/select/textarea). Esc with text clears; in an empty box it falls
 * through to the overlay (closes Settings).
 * See change: redesign-settings-ux-and-onboarding (tasks 8.2, 9.2; spec settings-search).
 */
export function RailSearch({ query, onQueryChange, hits, onPick, phone = false }: {
  query: string;
  onQueryChange: (q: string) => void;
  hits: ReadonlyArray<SearchHit>;
  onPick: (hit: SearchHit) => void;
  /** Result rows are at least 44 px tall. */
  phone?: boolean;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [active, setActive] = useState(0);
  const searching = query.trim() !== "";
  const activeHit = hits[Math.min(active, hits.length - 1)];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = (!!el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName ? el.tagName : "")) || !!el?.isContentEditable;
      if ((e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const change = (q: string) => {
    setActive(0);
    onQueryChange(q);
  };
  const pick = (h: SearchHit) => {
    setActive(0);
    onPick(h);
    input.current?.blur();
  };
  const label = t("settings.searchPlaceholder", undefined, "Search settings");
  const headings = [...new Set(hits.map((h) => h.heading))];
  const count = hits.length
    ? t("settings.searchResults", { count: hits.length }, `${hits.length} result${hits.length === 1 ? "" : "s"}`)
    : t("settings.searchNone", { query: query.trim() }, `No settings match “${query.trim()}”`);
  return (
    <>
      <div role="search" className="relative">
        <Icon path={mdiMagnify} size={0.65} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
        <input
          ref={input}
          data-testid="settings-search"
          // The Settings window's first focus (dialog focus trap): search, not the Back arrow, so
          // opening Settings shows no stray focus ring. See change: settings-plugin-page-placement-seam.
          data-autofocus
          type="search"
          role="combobox"
          aria-label={label}
          aria-expanded={hits.length > 0}
          aria-controls={searching ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={hits.length > 0 ? `${listId}-${Math.min(active, hits.length - 1)}` : undefined}
          placeholder={label}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && hits.length) {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, hits.length - 1));
            } else if (e.key === "ArrowUp" && hits.length) {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && activeHit) {
              e.preventDefault();
              pick(activeHit);
            } else if (e.key === "Escape" && query) {
              e.preventDefault();
              e.stopPropagation();
              change("");
            }
          }}
          className="focus-ring w-full min-h-[36px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] pl-8 pr-8 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            type="button"
            aria-label={t("settings.searchClear", undefined, "Clear search")}
            data-testid="settings-search-clear"
            onClick={() => { change(""); input.current?.focus(); }}
            className="focus-ring absolute right-1.5 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Icon path={mdiClose} size={0.55} aria-hidden />
          </button>
        ) : (
          <kbd aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[var(--border-secondary)] px-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">/</kbd>
        )}
      </div>
      {searching && (
        <div data-testid="settings-search-results" className="flex min-h-0 flex-col">
          <div aria-live="polite" data-testid="settings-search-count" className="px-2 pb-1 text-[12px] text-[var(--text-secondary)]">{count}</div>
          <div role="listbox" id={listId} aria-label={t("settings.searchListbox", undefined, "Matching settings")} className="flex flex-col gap-0.5">
            {headings.map((heading) => (
              <div key={heading} role="group" aria-label={heading}>
                <div className={GROUP_LABEL}>{heading}</div>
                {hits.map((h, i) => {
                  if (h.heading !== heading) return null;
                  const on = i === Math.min(active, hits.length - 1);
                  const secondary = [h.section, h.why].filter(Boolean).join(" · ");
                  return (
                    <div
                      key={h.id}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={on}
                      data-testid={`search-hit-${h.id}`}
                      onMouseEnter={() => setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(h)}
                      className={`relative cursor-pointer rounded-md px-3 py-1.5 ${phone ? "min-h-[44px]" : "min-h-[36px] max-sm:min-h-[44px]"} ${on ? RAIL_ACTIVE : RAIL_IDLE}`}
                    >
                      <div className="flex items-center gap-1.5 text-[13px]">
                        <span className="min-w-0 truncate"><Mark text={h.label} query={query} /></span>
                        {h.changed && <span role="img" aria-label={t("settings.searchChanged", undefined, "Changed")} data-testid={`search-changed-${h.id}`} className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--severity-warning-fg)]" />}
                      </div>
                      {(secondary || h.keyName) && (
                        <div className="line-clamp-2 whitespace-normal break-words text-[11px] font-normal text-[var(--text-secondary)]">
                          {secondary}
                          {h.keyName && <code className="ml-1 break-all font-mono"><Mark text={h.keyName} query={query} /></code>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {hits.length === 0 && (
            <div data-testid="settings-search-empty" className="px-2 pt-1 text-[12px] text-[var(--text-secondary)]">
              {t("settings.searchTry", undefined, "Try a shorter word or a setting name such as")} <code className="font-mono">port</code>.
              <div className="mt-2 flex flex-wrap gap-1">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => { change(s); input.current?.focus(); }}
                    className="focus-ring rounded-full border border-[var(--border-secondary)] px-2 py-0.5 text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
