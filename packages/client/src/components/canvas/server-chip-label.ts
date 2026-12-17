/**
 * Label / address helpers of a declared server (`ServerChip`), shared by the dock's Preview lane.
 *
 * - title: the declared title, else "Preview dev server" (the row caps it at 32ch).
 * - address: `127.0.0.1:<port>` + the declared path; a root `/` (or absent) path is omitted so the
 *   visible text and the accessible name agree. The host is the fixed probe host (S29: never
 *   agent-announced), not chip data.
 * - accessible name: `<title> — <host><path>. <probe hint>`.
 *
 * Moved out of the retired `CanvasServerChip`. See change: fix-ui-status-indicators (D4).
 * See change: move-canvas-server-chip-to-dock-lane (task 1.1, D5).
 */
import type { ServerChip } from "@blackbelt-technology/pi-dashboard-shared/canvas-declare.js";
import { t } from "../../lib/i18n/i18n.js";

export interface ServerChipLabel {
  title: string;
  /** `127.0.0.1:<port>` — never shrinks. */
  host: string;
  /** Declared path, `""` for a root or absent path. */
  path: string;
  /** `<title> — <host><path>. <probe hint>` (Open's accessible name and tooltip). */
  fullName: string;
}

export function serverChipLabel(chip: ServerChip): ServerChipLabel {
  const title = chip.title ?? t("canvas.serverChipLabel", undefined, "Preview dev server");
  const host = `127.0.0.1:${chip.port}`;
  const path = chip.path && chip.path !== "/" ? chip.path : "";
  const probeHint = t("canvas.serverChipHint", undefined, "Tap to probe 127.0.0.1 and open a restricted preview");
  return { title, host, path, fullName: `${title} — ${host}${path}. ${probeHint}` };
}

/** Declaration identity: the `canvas` declare's id, else `port:<n>` for a bridge announcement. */
export function serverDeclarationId(chip: ServerChip): string {
  return chip.declarationId ?? `port:${chip.port}`;
}
