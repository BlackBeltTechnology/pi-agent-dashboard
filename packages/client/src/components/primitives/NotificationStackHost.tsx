/**
 * The ONE banner column of the app. Renders `notificationStack` entries in arrival order:
 * floating top-right normally, or as 28 px lines portalled into the Settings dock
 * (`<NotificationDock />`) while Settings / Folder settings is open. Mounted once in `App.tsx`.
 *
 * Accessibility: the floating column and the dock are each one polite live region; error entries
 * use `role="alert"`. An entry the Add-ons strip already shows (`skipWhenStrip`) is not rendered
 * docked, so it is not announced twice.
 *
 * See change: addons-queue-strip-and-result-banners (D5, D6).
 */
import { mdiAlertCircleOutline, mdiAlertOutline, mdiCheck, mdiClose, mdiInformationOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { notificationStack, type StackEntry } from "../../lib/state/notification-stack.js";
import type { ToastVariant } from "./Toast.js";

// Every variant sources its box + close-button color from the shared
// --severity-* triple tokens (index.css). The close (×) reuses the variant's
// -fg at reduced opacity — one derivation, no separate -close token.
const VARIANT_CLASSES: Record<ToastVariant, { box: string; close: string; text: string }> = {
  error: {
    box: "bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)] border-[var(--severity-error-border)]",
    close: "text-[var(--severity-error-fg)]/70 hover:text-[var(--severity-error-fg)]",
    text: "text-[var(--severity-error-fg)]",
  },
  warning: {
    box: "bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)] border-[var(--severity-warning-border)]",
    close: "text-[var(--severity-warning-fg)]/70 hover:text-[var(--severity-warning-fg)]",
    text: "text-[var(--severity-warning-fg)]",
  },
  success: {
    box: "bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)] border-[var(--severity-success-border)]",
    close: "text-[var(--severity-success-fg)]/70 hover:text-[var(--severity-success-fg)]",
    text: "text-[var(--severity-success-fg)]",
  },
  info: {
    box: "bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)] border-[var(--severity-info-border)]",
    close: "text-[var(--severity-info-fg)]/70 hover:text-[var(--severity-info-fg)]",
    text: "text-[var(--severity-info-fg)]",
  },
  neutral: {
    box: "bg-[var(--severity-neutral-bg)] text-[var(--severity-neutral-fg)] border-[var(--severity-neutral-border)]",
    close: "text-[var(--severity-neutral-fg)]/70 hover:text-[var(--severity-neutral-fg)]",
    text: "text-[var(--text-secondary)]",
  },
};

const ICONS: Record<ToastVariant, string> = {
  error: mdiAlertCircleOutline,
  warning: mdiAlertOutline,
  success: mdiCheck,
  info: mdiInformationOutline,
  neutral: mdiInformationOutline,
};

const dismissLabel = () => i18nT("common.dismiss", undefined, "Dismiss");

function ActionButton({ entry, className }: { entry: StackEntry; className: string }) {
  if (!entry.action) return null;
  return (
    <button
      type="button"
      onClick={() => notificationStack.act(entry.id)}
      disabled={entry.action.disabled}
      aria-disabled={entry.action.disabled}
      className={`${className} ${entry.action.disabled ? "cursor-not-allowed opacity-60" : "hover:opacity-80"}`}
      data-testid="toast-action"
    >
      {entry.action.label}
    </button>
  );
}

function FloatingItem({ entry }: { entry: StackEntry }) {
  const styles = VARIANT_CLASSES[entry.variant];
  return (
    <div
      role={entry.variant === "error" ? "alert" : undefined}
      data-testid="notification-item"
      className={`pointer-events-auto flex items-start gap-2 px-3 py-2 ${styles.box} text-sm rounded-lg shadow-lg border transition-opacity duration-300 max-w-sm ${
        entry.leaving ? "opacity-0" : "opacity-100"
      }`}
    >
      <span className="flex-1 whitespace-pre-line">
        {entry.text}
        {entry.detail && <span className="block text-xs opacity-80">{entry.detail}</span>}
      </span>
      <ActionButton entry={entry} className="flex-shrink-0 font-medium underline underline-offset-2" />
      <button
        type="button"
        onClick={() => notificationStack.dismiss(entry.id)}
        className={`${styles.close} flex-shrink-0 leading-none`}
        title={dismissLabel()}
        aria-label={dismissLabel()}
      >
        ×
      </button>
    </div>
  );
}

/** One banner as a 28 px Settings line: icon, text (+ detail), action, ×. */
function DockedLine({ entry }: { entry: StackEntry }) {
  const styles = VARIANT_CLASSES[entry.variant];
  const full = entry.detail ? `${entry.text} · ${entry.detail}` : entry.text;
  return (
    <div
      role={entry.variant === "error" ? "alert" : undefined}
      data-testid="notification-line"
      style={{ height: 28 }}
      className={`flex items-center gap-2 border-t border-[var(--border-secondary)] px-3 text-xs transition-opacity duration-300 ${styles.text} ${
        entry.leaving ? "opacity-0" : "opacity-100"
      }`}
    >
      <Icon path={ICONS[entry.variant]} size={0.5} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1 truncate" title={full}>
        {full}
      </span>
      <ActionButton
        entry={entry}
        className="focus-ring shrink-0 rounded px-1 font-medium text-[var(--text-primary)] underline underline-offset-2"
      />
      <button
        type="button"
        onClick={() => notificationStack.dismiss(entry.id)}
        aria-label={dismissLabel()}
        title={dismissLabel()}
        className="focus-ring inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)]"
      >
        <Icon path={mdiClose} size={0.5} aria-hidden />
      </button>
    </div>
  );
}

export function NotificationStackHost() {
  const { entries, dock, stripShown } = useSyncExternalStore(notificationStack.subscribe, notificationStack.getSnapshot);
  if (dock) {
    const lines = entries.filter((e) => !(e.skipWhenStrip && stripShown));
    return createPortal(lines.map((e) => <DockedLine key={e.id} entry={e} />), dock);
  }
  return (
    <div
      className="fixed top-4 right-4 z-toast flex flex-col gap-2 pointer-events-none"
      aria-live="polite"
      data-testid="notification-stack"
    >
      {entries.map((e) => (
        <FloatingItem key={e.id} entry={e} />
      ))}
    </div>
  );
}

/**
 * Settings' dock: registers itself while mounted so banners dock here instead of floating. Render it
 * as the last child of the content column (below the Save Bar and the Add-ons strip).
 */
export function NotificationDock() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    return el ? notificationStack.registerDock(el) : undefined;
  }, []);
  return <div ref={ref} aria-live="polite" data-testid="notification-dock" className="shrink-0" />;
}
