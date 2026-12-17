/**
 * Preview lane of the composer dock: the bound session's declared dev server (`CanvasState.chip`).
 *
 * Not expandable in rows: title (32ch cap, full title as tooltip), `127.0.0.1:<port><path>` (the
 * host never shrinks; the path, then the title, truncates) and **Open**. Open runs the same probe
 * the retired server chip ran (`useOpenServer`): no fetch before the human activation, disabled
 * while probing, "Server not running" / "Server not responding" in the row, no preview on failure.
 * In compact mode it is a normal chip whose sheet holds the row.
 *
 * Surfacing (D6): while the chip carries a declaration that is not settled, the lane requests the
 * `host:preview` surface (key `preview:<port>`, no time limit). The dock renders that surface with
 * THIS lane's row, so Open and the probe status are shared (D10). A successful Open settles the
 * declaration (ending the surface); a close settles it too (store `dismiss`); a failed probe keeps
 * the row. A chip expiry ends the surface but leaves the declaration as it is.
 *
 * A dock that is not live (frozen underlay, split bound elsewhere) gets no lane and no surface.
 *
 * See change: move-canvas-server-chip-to-dock-lane (D5, D6, D10).
 */
import type { ServerChip } from "@blackbelt-technology/pi-dashboard-shared/canvas-declare.js";
import { mdiOpenInNew, mdiServerNetwork } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useRef } from "react";
import { t } from "../../lib/i18n/i18n.js";
import { type DockSurfaceStore, dockSurfaces, useSurfaceSettled } from "../../lib/util/dock-surfaces.js";
import { serverChipLabel, serverDeclarationId } from "../canvas/server-chip-label.js";
import { useOpenServer } from "../canvas/useOpenCanvasTarget.js";
import { useOptionalSplitWorkspace } from "../split/SplitWorkspaceContext.js";
import { type DockLane, dockLaneLabel } from "./composer-dock-model.js";

const PREVIEW_SURFACE_SOURCE = "host:preview";

export interface PreviewLaneInput {
  chip: ServerChip | null | undefined;
  sessionId: string;
  /** The dock is live for the session the editor pane serves. */
  live: boolean;
  /** Test seam. */
  store?: DockSurfaceStore;
}

export function usePreviewLane({ chip, sessionId, live, store = dockSurfaces }: PreviewLaneInput): DockLane | null {
  const split = useOptionalSplitWorkspace();
  const active = live && !!chip && !!sessionId;
  const { openServer, serverStatus } = useOpenServer(active ? split : null);
  const declarationId = chip ? serverDeclarationId(chip) : null;
  const settled = useSurfaceSettled(sessionId, declarationId, store);
  const label = chip ? serverChipLabel(chip) : null;
  const titleRef = useRef(label?.title);
  titleRef.current = label?.title;
  const port = chip?.port;

  useEffect(() => {
    if (!active || port === undefined || !declarationId || settled) return;
    return store.request({
      sessionId,
      source: PREVIEW_SURFACE_SOURCE,
      key: `preview:${port}`,
      title: titleRef.current,
      settleId: declarationId,
    });
  }, [active, sessionId, port, declarationId, settled, store]);

  if (!active || !chip || !label || !declarationId) return null;

  const probing = serverStatus === "probing";
  const message =
    serverStatus === "not-running"
      ? t("canvas.serverNotRunning", undefined, "Server not running")
      : serverStatus === "not-responding"
        ? t("canvas.serverNotResponding", undefined, "Server not responding")
        : null;
  const onOpen = async () => {
    if (probing) return;
    if (await openServer(chip.port, chip.path)) store.settle(sessionId, declarationId);
  };
  const summaryText = t("dock.preview.summary", undefined, "1 preview server");

  return {
    key: "preview",
    label: dockLaneLabel("preview"),
    icon: <Icon path={mdiServerNetwork} size={0.7} className="text-[var(--accent-blue-text)]" />,
    title: (
      <span data-testid="composer-dock-preview-title" title={label.title} className="block max-w-[32ch] truncate">
        {label.title}
      </span>
    ),
    meta: (
      // Reserve the host's width (monospace: 1ch per char) so a narrow row truncates the path, never the host.
      <span
        data-testid="composer-dock-preview-address"
        className="flex min-w-0 font-mono text-[var(--text-tertiary)]"
        style={{ minWidth: `${label.host.length}ch` }}
      >
        <span className="shrink-0">{label.host}</span>
        {label.path && <span className="min-w-0 truncate">{label.path}</span>}
      </span>
    ),
    actions: (
      <>
        {message && (
          <span data-testid="composer-dock-preview-status" className="text-xs text-[var(--accent-red-text)]">
            {message}
          </span>
        )}
        <button
          type="button"
          data-testid="composer-dock-preview-open"
          data-port={chip.port}
          disabled={probing}
          onClick={() => void onOpen()}
          aria-label={label.fullName}
          title={label.fullName}
          className="focus-ring inline-flex min-h-6 items-center gap-1 rounded px-2 text-xs font-medium text-[var(--accent-blue-text)] hover:bg-[var(--bg-hover)] disabled:opacity-50 max-md:min-h-11 max-md:min-w-11"
        >
          {t("dock.preview.open", undefined, "Open")}
          <Icon path={mdiOpenInNew} size={0.5} aria-hidden="true" />
        </button>
      </>
    ),
    summary: "1",
    summaryText,
    expandable: false,
    testId: "composer-dock-lane-preview",
  };
}
