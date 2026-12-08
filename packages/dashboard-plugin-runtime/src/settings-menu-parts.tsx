/**
 * Settings kit parts that need keyboard / pointer behaviour: the "?" help tip and the ⋮ overflow menu.
 * Presentation only; they paint through theme tokens like the rest of the settings kit and never import
 * from `packages/client` (the runtime sits below it).
 *
 * See change: redesign-kb-folder-page-and-stale-resolver (design D2).
 */
import { mdiDotsVertical, mdiHelpCircleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useRuntimeT } from "./plugin-context.js";

/**
 * "?" button + tooltip (WCAG 1.4.13: opens on hover AND keyboard focus AND tap, stays while the pointer is
 * over it, Esc dismisses). The button's accessible name is "About <label>"; while open it is described by
 * the tooltip.
 */
export function SettingsHelpTip({
  label,
  children,
  align = "left",
  testId,
}: {
  label: string;
  children: ReactNode;
  align?: "left" | "right";
  testId?: string;
}) {
  const t = useRuntimeT();
  const [open, setOpen] = useState(false);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(true);
  };
  const hide = () => {
    timer.current = setTimeout(() => setOpen(false), 120);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <span className="relative inline-flex" onMouseEnter={show} onMouseLeave={hide}>
      <button
        type="button"
        aria-label={t("settingsField.aboutLabel", { label }, "About {label}")}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        data-testid={testId ?? "settings-help"}
        onFocus={show}
        onBlur={hide}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
        className="focus-ring inline-flex size-5 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] aria-expanded:text-[var(--text-primary)]"
      >
        <Icon path={mdiHelpCircleOutline} size={0.58} aria-hidden />
      </button>
      {open ? (
        <span
          role="tooltip"
          id={id}
          data-testid={testId ? `${testId}-tip` : "settings-help-tip"}
          className={`absolute top-full z-40 mt-1 w-[280px] rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-2.5 text-left text-[12px] font-normal normal-case leading-snug tracking-normal text-[var(--text-primary)] shadow-lg ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children}
        </span>
      ) : null}
    </span>
  );
}

export interface SettingsOverflowMenuItem {
  label: string;
  onSelect: () => void;
  /** Destructive entry (Remove): error foreground. */
  danger?: boolean;
  disabled?: boolean;
  testId?: string;
}

/**
 * Overflow menu (⋮): secondary and destructive actions live here, never as row buttons. The trigger is named
 * "More actions for <label>". Enter / Space / ArrowDown on the trigger opens it with the first enabled item
 * focused; ArrowUp / ArrowDown / Home / End move between enabled items; Enter runs the focused item and
 * focus returns to the trigger; Escape closes and returns focus; an outside press or Tab closes it.
 */
export function SettingsOverflowMenu({
  label,
  items,
  testId,
}: {
  label: string;
  items: readonly SettingsOverflowMenuItem[];
  testId?: string;
}) {
  const t = useRuntimeT();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = items.flatMap((it, i) => (it.disabled ? [] : [i]));

  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", out);
    return () => document.removeEventListener("mousedown", out);
  }, [open]);

  const focusItem = (index: number | undefined) => {
    if (index !== undefined) itemRefs.current[index]?.focus();
  };
  // Opening moves focus to the first enabled item once the items have mounted.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the open edge moves focus
  useEffect(() => {
    if (open) focusItem(enabled[0]);
  }, [open]);
  const openMenu = () => setOpen(true);
  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" && !open) {
      e.preventDefault();
      openMenu();
    }
  };
  const onMenuKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    const at = itemRefs.current.findIndex((el) => el === document.activeElement);
    const pos = enabled.indexOf(at);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") {
      close(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      focusItem(enabled[(pos + 1) % enabled.length]);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusItem(enabled[(pos - 1 + enabled.length) % enabled.length]);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusItem(enabled[0]);
    } else if (e.key === "End") {
      e.preventDefault();
      focusItem(enabled[enabled.length - 1]);
    }
  };

  return (
    <span ref={rootRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-label={t("settingsField.moreActionsFor", { label }, "More actions for {label}")}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={testId ?? "settings-overflow-menu"}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={onTriggerKeyDown}
        className="focus-ring inline-flex size-11 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] sm:size-8"
      >
        <Icon path={mdiDotsVertical} size={0.7} aria-hidden />
      </button>
      {open ? (
        <span
          role="menu"
          aria-label={t("settingsField.actionsFor", { label }, "Actions for {label}")}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 top-full z-40 mt-1 flex min-w-[160px] flex-col rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] py-1 shadow-lg"
        >
          {items.map((it, i) => (
            <button
              key={it.label}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              data-testid={it.testId}
              onClick={() => {
                close(true);
                it.onSelect();
              }}
              className={`focus-ring min-h-[44px] px-3 text-left text-[13px] hover:bg-[var(--bg-hover)] disabled:opacity-50 sm:min-h-[32px] ${
                it.danger ? "text-[var(--severity-error-fg)]" : "text-[var(--text-primary)]"
              }`}
            >
              {it.label}
            </button>
          ))}
        </span>
      ) : null}
    </span>
  );
}
