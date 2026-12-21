/**
 * Shut down team: the button, its gate (control and status in starting | active |
 * orphaned) and the confirmation through `ui:confirm-dialog`, with focus returned to the
 * button. Shared by the Team view header and the docked panel, so both offer it under
 * the same rule. See change: agent-teams-docked-panel (moved out of TeamHeader).
 */
import { useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { type ReactElement, type ReactNode, useCallback, useRef, useState } from "react";
import type { TeamUiSnapshot } from "../shared/ui-protocol.js";
import { useViewT } from "./view-kit.js";

const LIVE = new Set(["starting", "active", "orphaned"]);

export interface ShutdownButtonProps {
  snap: Pick<TeamUiSnapshot, "status" | "viewerCanControl">;
  pending: boolean;
  onShutdown: () => void | Promise<void>;
  className: string;
  testId: string;
  /** Accessible name when the content is an icon. */
  label?: string;
  children: ReactNode;
}

export function ShutdownButton({ snap, pending, onShutdown, className, testId, label, children }: ShutdownButtonProps): ReactElement | null {
  const t = useViewT();
  const ConfirmDialog = useUiPrimitive("ui:confirm-dialog");
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setConfirming(false);
    queueMicrotask(() => trigger.current?.focus());
  }, []);
  return (
    <>
      {snap.viewerCanControl && LIVE.has(snap.status) ? (
        <button ref={trigger} type="button" className={className} data-testid={testId} aria-label={label} title={label} disabled={pending} onClick={() => setConfirming(true)}>
          {children}
        </button>
      ) : null}
      {confirming ? (
        <ConfirmDialog
          message={t("confirm.message")}
          confirmLabel={t("confirm.confirm")}
          onConfirm={() => {
            close();
            void onShutdown();
          }}
          onCancel={close}
        />
      ) : null}
    </>
  );
}
