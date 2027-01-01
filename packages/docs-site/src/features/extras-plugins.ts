/**
 * Registry fragment: extras-plugins. One author edits this file only (parallel authoring).
 * Each entry also needs its page `src/content/docs/<category>/<id>.mdx`.
 * See change: add-public-docs-animated-tutorials (task 8.1).
 */
import type { FeatureNode, Loc, ShotTarget } from "../docs-registry.ts";
import { OBS_RUNNING, openFirstSession, RELAY_TABS, SPEECH_READY } from "./shared.ts";

/** A new session registers over the bridge; in a fresh non-git folder that takes well over the default 8 s. */
const SPAWN_WAIT_MS = 45_000;
const COMPOSER_TEXT: Loc = { css: "[data-testid=composer-input-row] textarea" };

/** A plugin's settings page, recorded in its honest not-yet-connected state. */
const pluginSettings = (name: string, pluginId: string, plugin: string, covers: string[]): ShotTarget => ({
  name,
  kind: "component",
  route: `/settings/plugins/${pluginId}`,
  testid: `plugin-settings-page-${pluginId}`,
  ready: { testid: `plugin-settings-page-${pluginId}` },
  viewports: ["desktop"],
  plugin,
  covers,
});

export const FEATURES: FeatureNode[] = [
  {
    id: "browser-relay", title: "Let the agent use your browser", category: "tools",
    specs: ["browser-relay", "browser-plugin-settings", "dedicated-agent-browser"],
    blurb: "Choose which Chrome the agent browses with, and watch what it does.",
    shots: [
      pluginSettings("browser-relay-settings", "browser", "browser-plugin", ["plugin-page:browser-plugin"]),
      {
        name: "browser-relay-chip", kind: "view", route: "/", ready: { testid: "session-card-desktop" }, mock: RELAY_TABS, plugin: "browser-plugin",
        setup: [...openFirstSession, { click: { testid: "browser-relay-badge" } }, { waitFor: { testid: "browser-relay-menu" } }, { settle: 600 }],
        viewports: ["desktop"],
      },
    ],
  },
  {
    id: "obs-studio", title: "Control OBS Studio", category: "tools",
    specs: ["obs-studio-panel"],
    blurb: "See whether OBS is recording from anywhere in the dashboard, and control it.",
    shots: [
      {
        name: "obs-studio-chip", kind: "component", route: "/", testid: "header-app-bar", ready: { testid: "obs-app-bar-chip" }, mock: [...OBS_RUNNING, ...RELAY_TABS],
        plugin: "obs-studio-plugin", setup: [{ waitFor: { testid: "browser-relay-badge" } }, { settle: 600 }], viewports: ["desktop"],
      },
      {
        name: "obs-studio-popover", kind: "view", route: "/", ready: { testid: "obs-app-bar-chip" }, mock: OBS_RUNNING, plugin: "obs-studio-plugin",
        setup: [{ click: { testid: "obs-app-bar-chip" } }, { waitFor: { testid: "obs-app-bar-popover" } }, { settle: 800 }],
        viewports: ["desktop"],
      },
      {
        name: "obs-studio-chat-group", kind: "view", route: "/", ready: { testid: "obs-context-group" }, mock: OBS_RUNNING, plugin: "obs-studio-plugin",
        setup: [...openFirstSession, { settle: 800 }], viewports: ["desktop"],
      },
    ],
  },
  {
    id: "connected-apps", title: "Connect Google, Apple, OBS and editors", category: "tools",
    specs: ["google-connect", "gmail-plugin", "apple-tools-provisioning", "obs-studio-panel", "craft-web-editor"],
    blurb: "Let the agent work with your Google account, Apple apps, OBS Studio and document editors.",
    shots: [
      // Gmail's own page only points at Google accounts, so the Google page covers both ids.
      pluginSettings("connected-apps-google", "google", "google-plugin", ["plugin-page:google-plugin", "plugin-page:gmail-plugin"]),
      pluginSettings("connected-apps-apple", "apple-tools", "apple-tools", ["plugin-page:apple-tools"]),
      pluginSettings("connected-apps-obs", "obs-studio", "obs-studio-plugin", ["plugin-page:obs-studio-plugin", "route:/obs/*?"]),
      pluginSettings("connected-apps-craft", "craft-web", "craft-web-plugin", ["plugin-page:craft-web-plugin"]),
      {
        // A live session asks for a GitHub sign-in; seed.mjs installs a fake `gh` that waits. Its own boot: the session
        // would show up in the other targets. The marker that picks the scripted answer is a markdown comment, so unseen.
        name: "connected-apps-sign-in-card", kind: "dialog", route: "/", testid: "cli-sign-in-card", seed: "first-run-project",
        ready: { testid: "folder-spawn-session-btn" },
        openVia: [
          { click: { testid: "folder-spawn-session-btn" } },
          { waitFor: { testid: "composer-card" }, timeout: SPAWN_WAIT_MS },
          { fill: COMPOSER_TEXT, text: 'Open the pull request\n\n[//]: # "[[faux:cli-sign-in-gh]]"' },
          { press: "Enter" },
          { waitFor: { testid: "cli-sign-in-card" }, timeout: SPAWN_WAIT_MS },
          { settle: 600 },
        ],
        viewports: ["desktop"],
      },
    ],
  },
  {
    id: "grammar-check", title: "Grammar and spelling check", category: "chat",
    specs: ["composer-grammar-check", "grammar-settings-plugin"],
    blurb: "Optional grammar and spelling check for the message box.",
    shots: [
      {
        name: "grammar-check-composer", kind: "view", route: "/", ready: { testid: "send-button" },
        setup: [...openFirstSession, { fill: COMPOSER_TEXT, text: "i has went" }, { settle: 800 }],
        viewports: ["desktop"],
      },
      pluginSettings("grammar-check-settings", "grammar", "grammar-plugin", ["plugin-page:grammar-plugin"]),
    ],
  },
  {
    id: "dictation", title: "Dictate your message", category: "chat",
    specs: ["dictation-control", "dictation-engines", "dictation-audio-source", "dictation-credentials", "composer-toolbar-actions"],
    blurb: "Speak instead of typing, with a cloud service or entirely on your own device.",
    shots: [
      {
        name: "dictation-composer", kind: "view", route: "/", ready: { testid: "send-button" }, mock: SPEECH_READY, plugin: "dictation-plugin",
        setup: [...openFirstSession, { waitFor: { testid: "dictation-mic" } }, { settle: 800 }], viewports: ["desktop"],
      },
      { ...pluginSettings("dictation-settings", "dictation", "dictation-plugin", ["plugin-page:dictation-plugin"]), mock: SPEECH_READY },
    ],
  },
  {
    id: "memory-decisions", title: "Memory and decision models", category: "mobile-sharing-settings",
    specs: ["blackhole-plugin-settings", "system-one-settings-ui"],
    blurb: "Set up long-session memory and the small models that answer quick yes/no questions.",
    shots: [
      pluginSettings("memory-decisions-blackhole", "blackhole", "blackhole-plugin", ["plugin-page:blackhole-plugin"]),
      pluginSettings("memory-decisions-system-one", "system-one", "system-one-plugin", ["plugin-page:system-one-plugin"]),
    ],
  },
  {
    id: "chat-gateway", title: "Chat gateway", category: "mobile-sharing-settings",
    specs: ["chat-gateway"],
    blurb: "Talk to your sessions from a chat app.",
    shots: [pluginSettings("chat-gateway-settings", "chat-gateway", "chat-gateway", ["plugin-page:chat-gateway"])],
  },
  {
    id: "blender-craft-skills", title: "Blender craft skills", category: "tools",
    specs: ["blender-runtime-provisioning"],
    blurb: "Model, texture, light, animate and render in Blender with eight craft skills your agent runs for you.",
    shots: [],
  },
  {
    id: "bundled-tools", title: "Built-in extras", category: "tools",
    specs: ["document-converter", "video-transcription", "nano-banana-image-generation-client", "video-production-storyboard", "mockup-live-component-site"],
    blurb: "Document conversion, meeting transcripts, image and video generation and a UI mockup loop that your agent can use out of the box.",
    shots: [
      {
        name: "bundled-tools-ask", kind: "component", route: "/", testid: "composer-card", ready: { testid: "send-button" },
        setup: [...openFirstSession, { fill: COMPOSER_TEXT, text: "Convert quarterly-report.pdf to markdown and summarize it in five bullets" }, { settle: 500 }],
        viewports: ["desktop"],
      },
    ],
  },
];
