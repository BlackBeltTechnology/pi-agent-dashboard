/**
 * Building blocks shared by the registry and its feature fragments (src/features/*.ts).
 * Kept free of registry imports so fragments can import it without a cycle.
 * See change: add-public-docs-animated-tutorials.
 */
import type { Loc, Step, StillMock } from "../docs-registry.ts";

export const FIXTURE_GIT = "/fixtures/sample-git";

/** Route into a folder sub-page of a fixture folder, e.g. `folder("openspec")`. */
export const folder = (sub: string, cwd: string = FIXTURE_GIT): string => `{folder:${cwd}:${sub}}`;

export const HEADER: Loc = { testid: "header-app-bar" };
export const CARD: Loc = { testid: "session-card-desktop" };
export const openFirstSession: Step[] = [{ click: CARD }];

/** One running OBS for the chip, popover and chat-group shots; the harness has no OBS. */
const OBS = { id: "obs", mode: "attached", state: "healthy" };
export const OBS_RUNNING: StillMock[] = [
  { url: "**/api/plugins/obs-studio/instances", json: { instances: [OBS] } },
  {
    url: "**/api/plugins/obs-studio/obs/live",
    json: { ...OBS, live: { scenes: ["Webcam", "Desktop", "Desktop + Webcam"], current: "Webcam", recording: true, virtualCam: false } },
  },
];
/** Two connected browser tabs for the browser chip. */
export const RELAY_TABS: StillMock[] = [
  {
    url: "**/api/browser/profiles",
    json: {
      profiles: {
        Default: {
          instances: [
            {
              instanceId: "browser-1",
              state: "connected",
              tabs: [
                { tabId: 1, title: "Project issues", url: "https://example.com/issues", state: "live" },
                { tabId: 2, title: "Release notes", url: "https://example.com/releases", state: "live" },
              ],
            },
          ],
        },
      },
    },
  },
];
/** Both speech engines set up, for the dictation shots; the harness has no key and no model. */
export const SPEECH_READY: StillMock[] = [
  { url: "**/api/plugins/dictation/status*", json: { engines: { soniox: { state: "ready", keySource: "store" }, tinyasr: { state: "ready" } } } },
];
