// Mock-only shim: puts the PROPOSED ring where the real `SessionHeader` renders the shipped one.
// The header is real app code we must not edit in a mock, and it renders `ContextRing` / `ContextRingButton`
// itself. `RingSwap` (rendered inside the page's `part`) finds the shipped ring in ITS OWN page (nearest
// ancestor that contains it, so Current | Proposed panes never reach into each other), hides it and portals
// the replacement into the same flex slot. The replacement is the real component too (Current) or the
// proposed `BreakdownRing` (Proposed), so the header around it stays 100% real (fidelity R1).
// See change: add-context-breakdown-view.
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function RingSwap({ target, hide, children }: { target: string; hide?: (ring: HTMLElement) => HTMLElement; children: ReactNode }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    let scope: HTMLElement | null = marker.current?.parentElement ?? null;
    let ring: HTMLElement | null = null;
    while (scope && !(ring = scope.querySelector<HTMLElement>(target))) scope = scope.parentElement;
    if (!ring) return;
    const shipped = hide ? hide(ring) : ring;
    const slot = document.createElement("span");
    slot.className = "inline-flex";
    shipped.parentElement?.insertBefore(slot, shipped);
    const prev = shipped.style.display;
    shipped.style.display = "none";
    setHost(slot);
    return () => {
      shipped.style.display = prev;
      slot.remove();
      setHost(null);
    };
  }, [target, hide]);
  return (
    <>
      <span ref={marker} hidden />
      {host ? createPortal(children, host) : null}
    </>
  );
}
