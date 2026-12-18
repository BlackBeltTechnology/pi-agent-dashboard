import { Icon } from "@mdi/react";
import type { MouseEvent, ReactNode } from "react";
import { HelpTip } from "./HelpTip.js";
import { type MenuAction, OverflowMenu } from "./OverflowMenu.js";

/** Clicks landing on (or inside) these never open the row: they are the row's own controls. */
const CONTROL_SELECTOR = "button, a, input, select, textarea, label, [role='menu'], [role='menuitem'], [role='tooltip']";

/**
 * Entity row (provider, device, add-on, server, skill) (S4/S5): icon, title + ONE meta line,
 * ONE status pill (omitted when a switch already shows the state), one primary action, then ⋮.
 * Entity actions commit at once and never open the Save bar.
 *
 * `onOpen` (optional): the title renders as a real `<button>` whose `after:` overlay is stretched
 * over the row, so a click anywhere on the row line opens it while the `help` / `action` /
 * `toggle` / `menu` slots (positioned, no z-index — they follow the title in DOM order) keep their
 * own action and their `z-40` popovers still paint above later rows. Without `onOpen` the output is
 * unchanged. See change: addons-package-details-dialog (design D2).
 */
export function ItemRow({ icon, title, meta, status, action, toggle, menu, help, testId, onOpen }: {
  icon?: string;
  title: ReactNode;
  meta?: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
  toggle?: ReactNode;
  menu?: MenuAction[];
  help?: ReactNode;
  testId?: string;
  onOpen?: () => void;
}) {
  const label = typeof title === "string" ? title : "item";
  // Fallback for a click the overlay does not cover (e.g. a positioned status pill).
  const onRowClick = onOpen
    ? (e: MouseEvent<HTMLDivElement>) => {
        if (!(e.target as Element).closest(CONTROL_SELECTOR)) onOpen();
      }
    : undefined;
  return (
    <div
      data-testid={testId}
      role="group"
      aria-label={typeof title === "string" ? title : undefined}
      onClick={onRowClick}
      className={`flex min-h-[44px] items-center gap-3${onOpen ? " relative cursor-pointer rounded-md hover:bg-[var(--bg-hover)]" : ""}`}
    >
      {icon && <Icon path={icon} size={0.75} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {onOpen ? (
            <button
              type="button"
              onClick={onOpen}
              data-testid="item-row-open"
              className="focus-ring rounded-sm text-left text-[13px] font-semibold text-[var(--text-primary)] after:absolute after:inset-0 after:content-['']"
            >
              {title}
            </button>
          ) : (
            <span className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</span>
          )}
          {help && <HelpTip label={label}>{help}</HelpTip>}
          {status}
        </div>
        {meta && <div className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">{meta}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {onOpen && action ? <span className="relative inline-flex">{action}</span> : action}
        {onOpen && toggle ? <span className="relative inline-flex">{toggle}</span> : toggle}
        {menu && menu.length > 0 && <OverflowMenu label={label} actions={menu} />}
      </div>
    </div>
  );
}
