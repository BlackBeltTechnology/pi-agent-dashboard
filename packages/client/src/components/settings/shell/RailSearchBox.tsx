import { mdiClose, mdiMagnify } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useRef } from "react";
import { useI18n } from "../../../lib/i18n/i18n.js";

/**
 * The rail's search box: a real input at the top of the rail (and of the phone list). `/` or ⌘K
 * focuses it from anywhere in Settings (not while typing elsewhere). Esc clears a non-empty box;
 * in an empty box it falls through to the overlay (closes Settings). The result list and the full
 * index are owned by the settings-search task; the shell only provides the box + a `query`.
 * See change: redesign-settings-ux-and-onboarding (tasks 8.2, 9).
 */
export function RailSearchBox({ query, onQueryChange }: { query: string; onQueryChange: (q: string) => void }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName ? el.tagName : "") || !!el?.isContentEditable;
      if ((e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const label = t("settings.searchPlaceholder", undefined, "Search settings");
  return (
    <div role="search" className="relative">
      <Icon path={mdiMagnify} size={0.65} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
      <input
        ref={input}
        data-testid="settings-search"
        type="search"
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && query) {
            e.preventDefault();
            e.stopPropagation();
            onQueryChange("");
          }
        }}
        className="focus-ring w-full min-h-[36px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] pl-8 pr-8 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] [&::-webkit-search-cancel-button]:hidden"
      />
      {query ? (
        <button
          type="button"
          aria-label={t("settings.searchClear", undefined, "Clear search")}
          data-testid="settings-search-clear"
          onClick={() => { onQueryChange(""); input.current?.focus(); }}
          className="focus-ring absolute right-1.5 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Icon path={mdiClose} size={0.55} aria-hidden />
        </button>
      ) : (
        <kbd aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[var(--border-secondary)] px-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">/</kbd>
      )}
    </div>
  );
}
