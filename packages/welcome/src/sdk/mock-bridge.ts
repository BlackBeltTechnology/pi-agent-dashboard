/**
 * Mock parent for standalone development (`vite` + `?mock=1`): there is no dashboard around the
 * page, so this transport plays the parent — answers `ready` with `theme` / `lang` / `status`,
 * answers `asset` with a generated SVG (or `not-found` for `?missing=<substring>`), and logs the
 * other verbs. Query: `mock=1`, `mode=light|dark`, `lang=<tag>`, `status=0` (no status),
 * `remote=1` (`features.remoteAccessSafe`). Dev-only: `main.tsx` imports it behind `import.meta.env.DEV`.
 * See change: add-welcome-tutorial (task 3.2).
 */
import type {
  HomeParentMessage,
  HomeStatusSnapshot,
  HomeThemePayload,
} from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import type { WelcomeFrameMessage } from "./protocol";
import type { HomeTransport } from "./transport";

/** Base dark / light values of the dashboard tokens the page styles use (`client/src/index.css`). */
export const MOCK_THEMES: Record<"dark" | "light", HomeThemePayload> = {
  dark: {
    mode: "dark",
    name: "base",
    vars: {
      "--bg-primary": "#0a0a0a",
      "--bg-secondary": "#141414",
      "--bg-tertiary": "#1e1e1e",
      "--bg-surface": "#2a2a2a",
      "--bg-hover": "rgba(255, 255, 255, 0.06)",
      "--bg-code": "#1a1a1a",
      "--text-primary": "#e5e5e5",
      "--text-secondary": "#b0b0b0",
      "--text-tertiary": "#919191",
      "--text-muted": "#585858",
      "--border-primary": "#252525",
      "--border-secondary": "#333333",
      "--border-subtle": "rgba(255, 255, 255, 0.06)",
      "--accent-blue": "#3b82f6",
      "--accent-green": "#22c55e",
      "--accent-yellow": "#eab308",
      "--accent-red": "#ef4444",
      "--link": "#60a5fa",
      "--link-hover": "#93bbfd",
      "--shadow-card": "rgba(0, 0, 0, 0.4)",
    },
  },
  light: {
    mode: "light",
    name: "base",
    vars: {
      "--bg-primary": "#ffffff",
      "--bg-secondary": "#fafafa",
      "--bg-tertiary": "#f0f0f0",
      "--bg-surface": "#e0e0e0",
      "--bg-hover": "rgba(0, 0, 0, 0.04)",
      "--bg-code": "#f5f5f5",
      "--text-primary": "#1a1a1a",
      "--text-secondary": "#444444",
      "--text-tertiary": "#636363",
      "--text-muted": "#aaaaaa",
      "--border-primary": "#e0e0e0",
      "--border-secondary": "#cccccc",
      "--border-subtle": "rgba(0, 0, 0, 0.06)",
      "--accent-blue": "#3b82f6",
      "--accent-green": "#22c55e",
      "--accent-yellow": "#eab308",
      "--accent-red": "#ef4444",
      "--link": "#2563eb",
      "--link-hover": "#1d4ed8",
      "--shadow-card": "rgba(0, 0, 0, 0.08)",
    },
  },
};

export function mockStatus(remoteAccessSafe: boolean): HomeStatusSnapshot {
  return {
    providersConnected: 1,
    pinnedCount: 2,
    sessionCount: 3,
    plugins: { goal: true, flows: false },
    tunnel: { status: "inactive", provider: "zrok" },
    pairedDevices: 0,
    authConfigured: false,
    trustedHasLoopback: true,
    features: { remoteAccessSafe },
    models: [
      { id: "anthropic/claude-opus", family: "anthropic", input: ["text", "image"], reasoning: true, contextWindow: 200_000, maxOutput: 32_000, costIn: 15, costOut: 75 },
      { id: "anthropic/claude-sonnet", family: "anthropic", input: ["text", "image"], reasoning: true, contextWindow: 200_000, maxOutput: 64_000, costIn: 3, costOut: 15 },
      { id: "openai/gpt-5", family: "openai", input: ["text", "image"], reasoning: true, contextWindow: 400_000, maxOutput: 128_000, costIn: 1.25, costOut: 10 },
      { id: "openai/gpt-5-mini", family: "openai", input: ["text", "image"], reasoning: true, contextWindow: 400_000, maxOutput: 128_000, costIn: 0.25, costOut: 2 },
    ],
    roles: {},
  };
}

export interface MockTransportOptions {
  mode?: "light" | "dark";
  lang?: string;
  /** `null` = never send a status (a non-first-party frame). */
  status?: HomeStatusSnapshot | null;
  /** Assets whose path contains this substring answer `not-found` (exercises the placeholder). */
  missing?: string;
  /** Called for every frame → parent message (default: `console.info`). */
  onSend?: (msg: WelcomeFrameMessage) => void;
}

/** SVG stand-in for a screenshot: path + size, tinted by the path's light/dark segment. */
function mockSvg(path: string): ArrayBuffer {
  const dark = path.includes("/dark/");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">` +
    `<rect width="960" height="540" fill="${dark ? "#1e1e1e" : "#f0f0f0"}"/>` +
    `<text x="480" y="270" text-anchor="middle" font-family="sans-serif" font-size="24" fill="${dark ? "#e5e5e5" : "#1a1a1a"}">${path.replace(/[<>&"]/g, "")}</text></svg>`;
  return new TextEncoder().encode(svg).buffer as ArrayBuffer;
}

export function createMockTransport(opts: MockTransportOptions = {}): HomeTransport & { readonly sent: WelcomeFrameMessage[] } {
  const listeners = new Set<(m: HomeParentMessage) => void>();
  const sent: WelcomeFrameMessage[] = [];
  const emit = (m: HomeParentMessage): void => {
    for (const l of [...listeners]) l(m);
  };
  return {
    sent,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send(msg) {
      sent.push(msg);
      (opts.onSend ?? ((m) => console.info("[mock-bridge] frame →", m)))(msg);
      if (msg.type === "ready") {
        queueMicrotask(() => {
          emit({ type: "theme", payload: MOCK_THEMES[opts.mode ?? "dark"] });
          emit({ type: "lang", payload: { lang: opts.lang ?? "en" } });
          if (opts.status !== null) emit({ type: "status", payload: opts.status ?? mockStatus(false) });
        });
      } else if (msg.type === "asset" && msg.id) {
        const { id } = msg;
        const path = msg.payload.path;
        setTimeout(() => {
          if (opts.missing && path.includes(opts.missing)) {
            emit({ type: "assetResult", id, payload: { ok: false, path, error: "not-found" } });
          } else {
            emit({ type: "assetResult", id, payload: { ok: true, path, contentType: "image/svg+xml", buffer: mockSvg(path) } });
          }
        }, 30);
      }
    },
  };
}

/** Options from the page query (`?mock=1&mode=light&lang=hu&status=0&remote=1&missing=dark`). */
export function mockOptionsFromSearch(search: string): MockTransportOptions {
  const q = new URLSearchParams(search);
  const mode = q.get("mode") === "light" ? "light" : "dark";
  const status = q.get("status") === "0" ? null : mockStatus(q.get("remote") === "1");
  return { mode, lang: q.get("lang") ?? "en", status, ...(q.get("missing") ? { missing: q.get("missing") as string } : {}) };
}

export function isMockRequested(search: string): boolean {
  return new URLSearchParams(search).get("mock") === "1";
}
