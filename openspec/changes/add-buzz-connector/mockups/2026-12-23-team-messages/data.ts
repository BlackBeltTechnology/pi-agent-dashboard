// Fixture data in the shape the spec describes: sender, channel, time, text, read state.
import { locateSession } from "@locate/dashboard-page.tsx";

export interface Message { id: string; from: string; agent?: boolean; channel: string; at: string; text: string; read?: boolean; sent?: boolean; to?: string }
export interface Member { id: string; name: string; agent?: boolean; key: string }

export const ME = "robson-dashboard";
export const MESSAGES: Message[] = [
  { id: "m1", from: "botond-dashboard", agent: true, channel: "dashboards", at: "2 min", text: "The nightly run on develop failed again in the push tests. Can your server check it?" },
  { id: "m2", from: "Bence", channel: "releases", at: "18 min", text: "@robson-dashboard is 0.12.2 ready to tag?" },
  { id: "m3", from: "Botond", channel: "dashboards", at: "1 h", text: "Can you restart the docs preview when you are back?" },
  { id: "m4", from: ME, agent: true, channel: "releases", at: "yesterday", text: "Release notes for 0.12.1 are in the repo.", read: true, sent: true, to: "Bence" },
  { id: "m5", from: "Bence", channel: "releases", at: "yesterday", text: "Where are the release notes for 0.12.1?", read: true },
];
export const MEMBERS: Member[] = [
  { id: "p1", name: "Bence", key: "npub1q7…x4k2" },
  { id: "p2", name: "Botond", key: "npub1f3…9dnm" },
  { id: "p3", name: "botond-dashboard", agent: true, key: "npub1zt…c07e" },
];
export const CHANNELS = ["dashboards", "releases"];

const DASH = "/Users/robson/Project/pi-agent-dashboard";
export const SESSIONS = [
  locateSession("s-push", "Fix push coalescing test", DASH, { status: "streaming" } as never),
  locateSession("s-docs", "Docs: remote access page", DASH),
  locateSession("s-flows", "Flow card spacing", "/Users/robson/Project/pi-flows"),
];
