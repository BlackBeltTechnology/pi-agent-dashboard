/**
 * Mounts the non-modal "waiting for file access" toast for the whole app (both
 * layouts). Owns its OWN toast tray, because these banners mirror live state: they
 * leave when the wait ends and are not kept in Recent. See changes:
 * ask-agent-file-access-in-chat (session-attention-routing), centralize-notification-center.
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useFileAccessToasts } from "../../hooks/useFileAccessToasts.js";
import { Toast, useToast } from "../primitives/Toast.js";

export function FileAccessToastHost({
  sessions,
  selectedId,
  onOpen,
}: {
  sessions: ReadonlyMap<string, DashboardSession>;
  selectedId: string | undefined;
  onOpen: (sessionId: string) => void;
}) {
  const { messages, showToast, dismissToast, dismissToastByKey } = useToast();
  useFileAccessToasts(sessions, selectedId, { showToast, dismissToastByKey }, onOpen);
  return <Toast messages={messages} onDismiss={dismissToast} record={false} />;
}
