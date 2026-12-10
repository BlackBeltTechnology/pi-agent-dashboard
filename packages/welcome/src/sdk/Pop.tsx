/**
 * `<Pop trigger>…</Pop>`: declarative popover using the HTML Popover API (`popovertarget`) — no
 * script, no same-origin, light-dismiss + Esc from the platform; works in the opaque-origin frame.
 * See change: add-welcome-tutorial (task 3.2, design spike 2).
 */
import { type ReactNode, useId } from "react";
import { useSdkLabels } from "./labels";

export interface PopProps {
  /** Content of the button that opens the popover. */
  trigger: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Pop({ trigger, children, className }: PopProps) {
  const id = useId();
  const labels = useSdkLabels();
  return (
    <span className="pop">
      <button type="button" className="pop-trigger" popoverTarget={id}>
        {trigger}
      </button>
      <div id={id} popover="auto" className={className ? `pop-panel ${className}` : "pop-panel"}>
        {children}
        <button type="button" className="pop-close" popoverTarget={id} popoverTargetAction="hide">
          {labels.popClose}
        </button>
      </div>
    </span>
  );
}
