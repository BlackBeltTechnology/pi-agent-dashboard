/**
 * `<DashLink to>`: a link into the dashboard. The click sends the `navigate` verb (the parent
 * allowlists the route: `/`, `/settings/*`, the frame's own `/folder/:self/*`); the frame itself
 * never navigates. The `href` is kept for semantics / hover, the default action is always cancelled.
 * See change: add-welcome-tutorial (task 3.2).
 */
import type { AnchorHTMLAttributes } from "react";
import { getHomeClient } from "./client";

export interface DashLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  /** Absolute dashboard route, e.g. `/settings/providers`. */
  to: string;
}

export function DashLink({ to, onClick, children, ...rest }: DashLinkProps) {
  return (
    <a
      {...rest}
      href={to}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        e.preventDefault();
        getHomeClient().navigate(to);
      }}
    >
      {children}
    </a>
  );
}
