/**
 * Service state → the one thing an OBS chip says (design D10), and which instance
 * speaks when there are several. Pure. See change: add-app-bar-status-slot.
 */
import type { AppBarChipTone } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { MessageKey } from "../messages.js";
import type { InstanceStatus } from "./api.js";
import { isRunning } from "./obs-status-store.js";

/** In the order an instance wins the chip. */
const ORDER = ["recording", "vcam", "attention", "blocked", "connected", "stopped"] as const;
export type ObsCue = (typeof ORDER)[number];

export const CUE: Record<ObsCue, { tone: AppBarChipTone; key: MessageKey }> = {
  recording: { tone: "active", key: "cueRecording" },
  vcam: { tone: "active", key: "cueVirtualCam" },
  connected: { tone: "neutral", key: "cueConnected" },
  stopped: { tone: "off", key: "cueStopped" },
  blocked: { tone: "attention", key: "cueBlocked" },
  attention: { tone: "attention", key: "cueAttention" },
};

const NOT_RUNNING = new Set(["stopped", "stopping", "starting", "not-added"]);

export function obsCue(s: InstanceStatus): ObsCue {
  if (isRunning(s)) {
    if (s.liveError) return "attention";
    if (s.live?.recording) return "recording";
    return s.live?.virtualCam ? "vcam" : "connected";
  }
  if (s.state === "blocked") return "blocked";
  return NOT_RUNNING.has(s.state) ? "stopped" : "attention";
}

/** The instance the chip shows: the first in `ORDER`, then the first listed. */
export function leadingCue(instances: readonly InstanceStatus[]): { instance: InstanceStatus; cue: ObsCue } | undefined {
  const all = instances.map((instance) => ({ instance, cue: obsCue(instance) }));
  for (const cue of ORDER) {
    const hit = all.find((x) => x.cue === cue);
    if (hit) return hit;
  }
  return undefined;
}
