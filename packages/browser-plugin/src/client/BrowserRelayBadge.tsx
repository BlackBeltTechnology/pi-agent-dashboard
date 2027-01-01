/**
 * App-bar chip for the browser relay (change: add-browser-relay, task 4.3;
 * reworked by add-browser-editor-pane-tab; moved off the session cards by
 * add-app-bar-status-slot, D4).
 *
 * Hidden until ≥1 live instance has ≥1 listed tab. It is a menu button: the
 * menu lists every live relay tab with "Open in pane" (and "Open all in pane"),
 * opening the tab(s) in the target session's pane via one navigation
 * (`openPluginTabRoute`, which also selects the session). The target is the
 * selected session, else the last selected one (`useTargetSession`); the menu
 * names it, and without one the actions are disabled. Activating the badge
 * never replaces the chat with a browser surface.
 *
 * It only READS the relay store; `BrowserRelayFeed` (a `shell-headless` claim)
 * feeds it.
 *
 * Manifest claim: `{ "slot": "app-bar-status", "component": "BrowserRelayBadge" }`.
 */
import { AppBarChip, openPluginTabRoute, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiWeb } from "@mdi/js";
import type React from "react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useTargetSession } from "./last-session.js";
import { relayTabsOf, useRelayStatus } from "./relay-store.js";
import { browserTabPath } from "./tab-path.js";

const DOT: Record<string, string> = {
  live: "bg-green-500",
  "no-frames": "bg-amber-500",
  detached: "bg-red-500",
  "client-screencast-active": "bg-blue-500",
};

export function BrowserRelayBadge(): React.ReactElement | null {
  const t = useT();
  const [, navigate] = useLocation();
  const status = useRelayStatus();
  const target = useTargetSession();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();

  const tabs = useMemo(
    () => relayTabsOf(status).map(({ instanceId, tab }) => ({ instanceId, tab, path: browserTabPath(instanceId, tab.tabId) })),
    [status],
  );

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  // The menu is `position: fixed` below the badge; with little room below it
  // would be off-screen (and unreachable). Flip it above the badge
  // once its height is known. Terminates: after the flip it fits (or clamps to 4).
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    if (!open || !pos || !menu || !trigger) return;
    const height = menu.getBoundingClientRect().height;
    if (pos.top + height <= window.innerHeight - 4) return;
    const top = Math.max(4, trigger.getBoundingClientRect().top - height - 4);
    if (top !== pos.top) setPos({ ...pos, top });
  }, [open, pos]);

  // Focus the first enabled item on open (the menu itself when all are disabled); close on outside press.
  useEffect(() => {
    if (!open) return;
    (menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:enabled') ?? menuRef.current)?.focus();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  if (tabs.length === 0) return null;
  const countLabel = t("relayBadge", { n: tabs.length }, `${tabs.length} browser tabs`);

  const toggle = () => {
    if (!open) {
      const r = triggerRef.current?.getBoundingClientRect();
      setPos(r ? { top: r.bottom + 4, left: Math.max(4, Math.min(r.left, window.innerWidth - 248)) } : null);
    }
    setOpen((v) => !v);
  };

  const openPaths = (paths: string[]) => {
    if (!target) return;
    openPluginTabRoute(navigate, target.id, paths);
    close(false);
  };

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:enabled') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") items[(i + 1) % items.length]?.focus();
    else if (e.key === "ArrowUp") items[(i - 1 + items.length) % items.length]?.focus();
    else if (e.key === "Home") items[0]?.focus();
    else if (e.key === "End") items[items.length - 1]?.focus();
    else if (e.key === "Escape" || e.key === "Tab") {
      close(e.key === "Escape");
      return;
    } else return;
    e.preventDefault();
  };

  const item = "block w-full text-left text-xs px-2 py-1.5 hover:bg-[var(--bg-secondary)] focus:bg-[var(--bg-secondary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <span className="relative inline-flex">
      <AppBarChip
        ref={triggerRef}
        testId="browser-relay-badge"
        icon={mdiWeb}
        count={tabs.length}
        label={`${countLabel} — ${t("badgeMenu", undefined, "Open browser tabs in the pane")}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" || open) return;
          e.preventDefault();
          toggle();
        }}
      />
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          tabIndex={-1}
          data-testid="browser-relay-menu"
          aria-label={t("badgeMenu", undefined, "Open browser tabs in the pane")}
          style={pos ? { position: "fixed", top: pos.top, left: pos.left, width: 240 } : undefined}
          className="z-popover rounded border border-[var(--border-secondary)] bg-[var(--bg-primary)] py-1 shadow-lg"
          onKeyDown={onMenuKeyDown}
        >
          {tabs.map(({ instanceId, tab, path }) => (
            <button
              key={path}
              type="button"
              role="menuitem"
              data-testid={`browser-relay-open-${instanceId}-${tab.tabId}`}
              disabled={!target}
              className={`${item} flex items-center gap-1.5`}
              onClick={() => openPaths([path])}
            >
              <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${DOT[tab.state] ?? ""}`} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{tab.title || tab.url || t("untitledTab", undefined, "Untitled tab")}</span>
              <span className="shrink-0 text-[var(--text-tertiary)]">{t("openInPane", undefined, "Open in pane")}</span>
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            data-testid="browser-relay-open-all"
            disabled={!target}
            className={`${item} border-t border-[var(--border-secondary)]`}
            onClick={() => openPaths(tabs.map((x) => x.path))}
          >
            {t("openAllInPane", undefined, "Open all in pane")}
          </button>
          <p
            data-testid="browser-relay-target"
            className="border-t border-[var(--border-secondary)] px-2 py-1.5 text-xs text-[var(--text-secondary)]"
          >
            {target
              ? t("badgeTarget", { name: target.name }, `Opens in “${target.name}”`)
              : t("badgeNoTarget", undefined, "Open a session first to open tabs in its pane.")}
          </p>
        </div>
      )}
    </span>
  );
}
