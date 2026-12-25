// Injection helpers and the Settings window with a Workers entry. Copied from the mock of
// add-remote-worker-delegation (a mock never imports from outside its own folder).
import { SettingsPage } from "@locate/settings-page.tsx";
import { mdiServerNetwork } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Where = "before" | "after" | "prepend" | "append";
export function Inject({ anchor, where, as = "div", className = "", children }: { anchor: string; where: Where; as?: "div" | "span" | "li"; className?: string; children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const own = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const place = () => {
      if (own.current?.isConnected) return;
      const a = document.querySelector(anchor);
      if (!a) return;
      const h = document.createElement(as);
      h.className = className;
      if (where === "before") a.before(h);
      else if (where === "after") a.after(h);
      else if (where === "prepend") a.prepend(h);
      else a.append(h);
      own.current = h;
      setHost(h);
    };
    place();
    const mo = new MutationObserver(place);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); own.current?.remove(); own.current = null; };
  }, [anchor, where, as, className]);
  return host ? createPortal(children, host) : null;
}
export const id = (t: string) => `[data-testid="${t}"]`;
export const Css = ({ children }: { children: string }) => <style>{children}</style>;

/** The REAL Settings window with a Workers entry after "Other dashboards"; its page replaces the content column. */
export function SettingsWithWorkers({ start = false, children }: { start?: boolean; children: ReactNode }) {
  const [on, setOn] = useState(start);
  const col = `${id("settings-content")} [class*="max-w-[880px]"]`;
  return (
    <>
      {on ? <Css>{`${id("settings-page-header")}:not(${id("workers-page")} *),${id("other-dashboards")}{display:none !important}
${id("nav-other-dashboards")}{background:transparent !important;font-weight:400 !important;color:var(--text-secondary) !important}${id("nav-other-dashboards")}::before{display:none !important}
${id("settings-breadcrumb")}>:nth-last-child(2){display:none !important}
[data-workers-on]>:not([data-workers-host]){display:none !important}`}</Css> : null}
      <SettingsPage page="other-dashboards" />
      <Inject anchor={id("nav-other-dashboards")} where="after">
        <button type="button" data-testid="nav-workers" aria-current={on ? "page" : undefined} onClick={() => setOn(true)}
          className={`relative flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors ${on ? "bg-[var(--bg-tertiary)] font-semibold text-[var(--text-primary)] before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[3px] before:rounded-full before:bg-[var(--accent-primary)] before:content-['']" : "text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]"}`}>
          <Icon path={mdiServerNetwork} size={0.65} aria-hidden className="shrink-0" /><span>Workers</span>
        </button>
      </Inject>
      {on ? <Inject anchor={id("settings-breadcrumb")} where="append" as="span" className="order-last"><span className="font-semibold text-[var(--text-primary)]">Workers</span></Inject> : null}
      {on ? <ContentSwap anchor={col}>{children}</ContentSwap> : null}
    </>
  );
}
function ContentSwap({ anchor, children }: { anchor: string; children: ReactNode }) {
  useEffect(() => {
    const mark = () => {
      const h = document.querySelector("[data-workers-host]");
      if (h?.parentElement && !h.parentElement.hasAttribute("data-workers-on")) h.parentElement.setAttribute("data-workers-on", "");
    };
    mark();
    const mo = new MutationObserver(mark);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); document.querySelector("[data-workers-on]")?.removeAttribute("data-workers-on"); };
  }, []);
  return <Inject anchor={anchor} where="prepend"><HostMark>{children}</HostMark></Inject>;
}
/** Marks the injected host element so the swap CSS keeps it and hides its siblings. */
function HostMark({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.parentElement?.setAttribute("data-workers-host", ""); }, []);
  return <div ref={ref}>{children}</div>;
}
