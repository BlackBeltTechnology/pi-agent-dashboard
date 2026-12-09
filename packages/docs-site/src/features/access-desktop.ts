/**
 * Registry fragment: access-desktop. One author edits this file only (parallel authoring).
 * Each entry also needs its page `src/content/docs/<category>/<id>.mdx`.
 * See change: add-public-docs-animated-tutorials (task 8.1).
 */
import type { FeatureNode, Step } from "../docs-registry.ts";

/** Header connection chip → "Remote access" row → the landing of the Remote access dialog. */
const OPEN_REMOTE_ACCESS: Step[] = [
  { click: { testid: "connection-chip" } },
  { waitFor: { testid: "tunnel-btn" } },
  { click: { testid: "tunnel-btn" } },
  { waitFor: { testid: "remote-access-landing" } },
  { settle: 600 },
];

/** From the landing, start one of the four tasks and wait for its step list. */
const startTask = (id: string): Step[] => [
  ...OPEN_REMOTE_ACCESS,
  { click: { testid: `remote-access-task-${id}` } },
  { waitFor: { testid: "remote-access-wizard" } },
  { settle: 800 },
];

export const FEATURES: FeatureNode[] = [
  {
    id: "remote-access-dialog", title: "Remote access", category: "mobile-sharing-settings",
    specs: ["remote-access-wizard"],
    blurb: "See who can reach this computer and walk through sharing it, letting a device in, or connecting elsewhere.",
    shots: [
      {
        name: "remote-access-landing", kind: "dialog", route: "/", testid: "gateway-dialog", ready: { testid: "connection-chip" },
        openVia: OPEN_REMOTE_ACCESS, viewports: ["desktop"], covers: ["dialog:RemoteAccessDialog"],
      },
      {
        name: "remote-access-share", kind: "dialog", route: "/", testid: "gateway-dialog", ready: { testid: "connection-chip" },
        openVia: startTask("share"), viewports: ["desktop"],
      },
      {
        name: "remote-access-device", kind: "dialog", route: "/", testid: "gateway-dialog", ready: { testid: "connection-chip" },
        openVia: startTask("device"), viewports: ["desktop"],
      },
      {
        name: "remote-access-lan", kind: "dialog", route: "/", testid: "gateway-dialog", ready: { testid: "connection-chip" },
        openVia: startTask("lan"), viewports: ["desktop"],
      },
      {
        name: "remote-access-connect", kind: "dialog", route: "/", testid: "gateway-dialog", ready: { testid: "connection-chip" },
        openVia: startTask("connect"), viewports: ["desktop"],
      },
    ],
  },
  {
    id: "switch-servers", title: "Switch servers", category: "getting-started",
    specs: ["server-selector", "known-servers", "mdns-discovery"],
    blurb: "Pick which dashboard you are looking at, manage the saved ones and move a running session between dashboards.",
    shots: [
      {
        name: "server-menu", kind: "view", route: "/", ready: { testid: "connection-chip" },
        setup: [{ click: { testid: "connection-chip" } }, { waitFor: { css: '[role="menu"]' } }, { settle: 500 }], viewports: ["desktop"],
      },
      {
        name: "settings-other-dashboards", kind: "component", route: "/settings/other-dashboards", testid: "settings-content",
        ready: { text: "Look for dashboards on this network" }, viewports: ["desktop"], covers: ["settings:remote"],
      },
    ],
  },
  {
    id: "network-access-settings", title: "Security & access settings", category: "mobile-sharing-settings",
    specs: ["qr-device-pairing", "lan-knock-pairing", "access-settings-tab", "oauth-authentication", "trusted-networks"],
    blurb: "The Security & access pages in Settings: who can reach the dashboard, remote access and sign-in, paired devices and folder access.",
    shots: [
      {
        name: "settings-security-overview", kind: "component", route: "/settings/security-overview", testid: "settings-content",
        ready: { testid: "who-can-reach" }, viewports: ["desktop"], covers: ["settings:security"],
      },
      {
        name: "settings-remote-access", kind: "component", route: "/settings/remote-access", testid: "settings-content",
        ready: { testid: "remote-status" }, viewports: ["desktop"], covers: ["settings:gateway"],
      },
      {
        name: "settings-remote-access-advanced", kind: "component", route: "/settings/remote-access", testid: "settings-content",
        ready: { testid: "remote-status" }, viewports: ["desktop"],
        setup: [{ click: { css: '[data-testid="settings-advanced"] > button' } }, { waitFor: { testid: "signin" } }, { scrollIntoView: { testid: "signin" } }, { settle: 500 }],
      },
      {
        name: "settings-devices", kind: "component", route: "/settings/devices", testid: "settings-content",
        ready: { testid: "paired-devices" }, viewports: ["desktop"],
      },
      {
        name: "settings-folder-access", kind: "component", route: "/settings/folder-access", testid: "settings-content",
        ready: { text: "Stop asking for a while" }, viewports: ["desktop"], covers: ["settings:access"],
      },
    ],
  },
  {
    id: "tunnel-setup-guide", title: "Set up internet sharing", category: "mobile-sharing-settings",
    specs: ["zrok-tunnel", "zrok-install-guide"],
    blurb: "A guided page for installing and enabling the tunnel that makes your dashboard reachable from anywhere.",
    shots: [
      { name: "tunnel-setup-page", kind: "view", route: "/tunnel-setup", ready: { testid: "tunnel-setup-overlay" }, viewports: ["desktop"], covers: ["route:/tunnel-setup"] },
    ],
  },
  {
    id: "google-connect-dialog", title: "Connect a Google account", category: "mobile-sharing-settings",
    specs: ["google-connect"],
    blurb: "Choose which Google products the agent may use and sign in to your Google account.",
    shots: [
      {
        name: "google-connect-dialog", kind: "dialog", route: "/settings/plugins/google", testid: "google-connect-dialog",
        ready: { testid: "google-connect" }, openVia: [{ click: { testid: "google-connect" } }, { waitFor: { testid: "google-connect-dialog" } }, { settle: 500 }],
        viewports: ["desktop"], plugin: "google-plugin", covers: ["dialog:ConnectDialog"],
      },
    ],
  },
  {
    id: "desktop-app-tour", title: "Desktop app: tray, updates & remote dashboards", category: "getting-started",
    specs: ["electron-native-chrome", "electron-auto-update", "electron-doctor-diagnostics", "electron-remote-connect", "electron-window-state", "electron-shell"],
    blurb: "What the native app adds: a tray icon, update prompts, a built-in health check and a way to use another dashboard.",
    shots: [],
  },
];
