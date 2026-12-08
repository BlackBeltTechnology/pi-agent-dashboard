import { Icon } from "@mdi/react";
import type { ReactNode } from "react";
import { HelpTip } from "./HelpTip.js";
import { type MenuAction, OverflowMenu } from "./OverflowMenu.js";

/**
 * Entity row (provider, device, add-on, server, skill) (S4/S5): icon, title + ONE meta line,
 * ONE status pill (omitted when a switch already shows the state), one primary action, then ⋮.
 * Entity actions commit at once and never open the Save bar.
 */
export function ItemRow({ icon, title, meta, status, action, toggle, menu, help, testId }: {
  icon?: string;
  title: ReactNode;
  meta?: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
  toggle?: ReactNode;
  menu?: MenuAction[];
  help?: ReactNode;
  testId?: string;
}) {
  const label = typeof title === "string" ? title : "item";
  return (
    <div data-testid={testId} role="group" aria-label={typeof title === "string" ? title : undefined} className="flex min-h-[44px] items-center gap-3">
      {icon && <Icon path={icon} size={0.75} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</span>
          {help && <HelpTip label={label}>{help}</HelpTip>}
          {status}
        </div>
        {meta && <div className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">{meta}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {action}
        {toggle}
        {menu && menu.length > 0 && <OverflowMenu label={label} actions={menu} />}
      </div>
    </div>
  );
}
