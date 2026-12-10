/**
 * Wire types of the welcome tutorial's screenshot routes (`POST /api/welcome-shots/refresh|reset`): the
 * server's results (`server/src/welcome/shot-refresh.ts`) and the client's notices (`HomeFrame`) share them.
 * User-actionable outcomes are values (`ok: false` + a `code`), not HTTP errors.
 *
 * See change: add-welcome-tutorial (task 5.8).
 */
import type { HOME_MARKER_LANGS } from "./home-marker.js";

export type WelcomeLang = (typeof HOME_MARKER_LANGS)[number];

export interface WelcomeShotFailure {
  id: string;
  mode: string;
  error: string;
}

export type WelcomeShotsRefreshResult =
  | { ok: true; lang: WelcomeLang; produced: number; skipped: number; failed: number; failures: WelcomeShotFailure[] }
  | { ok: false; code: "no-driver"; message: string; agentBrowser: boolean }
  | { ok: false; code: "busy" | "not-installed" | "runner-missing" | "timeout" | "auth-refused" | "failed"; message: string };

export type WelcomeShotsResetResult =
  | { ok: true; restored: boolean; files: number }
  | { ok: false; code: "busy" | "not-installed" | "failed"; message: string };
