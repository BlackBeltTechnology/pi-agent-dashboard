/**
 * Thin pass-through to the runtime `StatusPillView` (the shared glyph + label pill
 * grammar). The caller passes the label, the `status-map.ts` entry supplies glyph and
 * pill state. Kept so the Team view and tool renderers import `PillView` unchanged.
 * See change: add-agent-teams-ui (design D12); add-agent-control-renderer (D2).
 */
import { StatusPillView, type StatusPillViewProps } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { ReactElement } from "react";
import type { StatusEntry } from "./status-map.js";

export const PillView = (props: Omit<StatusPillViewProps, "entry"> & { entry: StatusEntry }): ReactElement => <StatusPillView {...props} />;
