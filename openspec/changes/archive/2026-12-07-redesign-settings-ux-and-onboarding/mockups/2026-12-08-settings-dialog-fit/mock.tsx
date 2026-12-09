// Fit check (2026-12-08): every REAL Settings page rendered inside the B window (1040 x 760) to find horizontal overflow.

import har from "@locate/settings.har.json";
import { SettingsPage } from "@locate/settings-page.tsx";
import type { Fixtures, Mock } from "mock-site/kit";

const fixtures = (): Fixtures => ({ http: {}, har });
const PAGES = ["providers", "default-model", "model-proxy", "add-ons", "library", "services", "openspec", "appearance", "chat", "session-cards", "sessions", "agent-instructions", "security-overview", "remote-access", "devices", "folder-access", "secrets", "pi", "server", "other-dashboards", "developer"];

const mock: Mock = {
  title: "Settings overview - every page in the 1040 px window",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  frames: PAGES.map((p) => ({
    title: `${p}`, width: 1040, fixtures,
    proposed: (<div style={{ width: 1040, height: 760 }} className="overflow-hidden rounded-xl border border-[var(--border-primary)]" data-testid="fit-window"><SettingsPage page={p} /></div>),
  })),
};
export default mock;
