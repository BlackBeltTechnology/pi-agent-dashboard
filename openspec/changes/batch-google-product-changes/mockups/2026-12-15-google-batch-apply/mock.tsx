// Settings → Google accounts, account card: access edits wait in a draft and Apply sends them as ONE product
// change (at most one Google sign-in). Current = the REAL shipped GoogleSettings over fixtures; Proposed = the
// mock-only forks in this dir (proposed-settings.tsx / proposed-card.tsx), identical except the draft.
// Native <select> cannot be driven by synthetic keys, so `pick()` sets the value + fires `change` (React onChange).
// See change: batch-google-product-changes.
import { UiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { GoogleSettings } from "@blackbelt-technology/pi-dashboard-google-plugin/src/client/GoogleSettings.tsx";
import type { AccountSummary, GoogleState } from "@blackbelt-technology/pi-dashboard-google-plugin/src/client/types.ts";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import type { Fixtures, Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { ProposedGoogleSettings } from "./proposed-settings.tsx";

const registry = createHostPrimitiveRegistry();
const Host = ({ children }: { children: ReactNode }) => (
  <UiPrimitiveProvider value={registry}>
    <div className="bg-[var(--bg-primary)] p-4 text-[var(--text-primary)]">{children}</div>
  </UiPrimitiveProvider>
);

const ACCT: AccountSummary = {
  sub: "sub-robson",
  email: "robson@semmi.se",
  client: "builtin",
  status: "ok",
  products: { gmail: { level: "send" } },
  addedAt: 1_760_000_000_000,
};

const STATE: GoogleState = {
  browser: "local",
  builtin: { available: true, ref: "builtin", clientId: "603220229616-bi.apps.googleusercontent.com" },
  clients: [],
  accounts: [ACCT],
  autoSetup: { available: false, local: true, reason: "service_missing" },
  disclosure: { version: 1, accepted: true },
} as GoogleState;

const FLOW = "/api/provider-auth/flow/f1";
const fixtures = (): Fixtures => ({
  http: {
    "GET /api/plugins/google/state": () => STATE,
    // Any raise starts a Google sign-in (the grant only covers Gmail).
    "POST /api/plugins/google/accounts/:sub/products": () => ({ flowId: "f1", path: "/oauth/start/f1", client: "builtin" }),
    [`GET ${FLOW}`]: () => ({ flowId: "f1", provider: "google", status: "pending", authUrl: "https://accounts.google.com/o/oauth2/v2/auth?client_id=x" }),
    [`DELETE ${FLOW}`]: () => ({}),
  },
});
const locateFixtures = (): Fixtures => ({ ...fixtures(), har });

/** Hover a level <select> and set it once (synthetic keys cannot open a native select). */
const pick = (product: string, value: string, say: string) => ({
  say,
  target: `google-level-${product}`,
  act: "hover" as const,
  expect: (d: Document) => {
    const el = d.querySelector<HTMLSelectElement>(`[data-testid="google-level-${product}"]`);
    if (!el) return false;
    if (el.dataset.mkPicked !== value) {
      el.dataset.mkPicked = value;
      const Sel = (el.ownerDocument.defaultView as unknown as { HTMLSelectElement: typeof HTMLSelectElement }).HTMLSelectElement;
      Object.getOwnPropertyDescriptor(Sel.prototype, "value")?.set?.call(el, value);
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    // A controlled select may snap back (today's card sends at once and waits for the refresh).
    return true;
  },
});
const expand = { say: "Open the account", target: "google-account-toggle", act: "click" as const, expect: "google-product-table" };

const mock: Mock = {
  title: "Google accounts - apply access changes together",
  category: "Settings",
  change: "batch-google-product-changes",
  locate: {
    page: <SettingsPage path="/settings/plugins/google" />,
    fixtures: locateFixtures,
    script: [
      { say: "Open robson@semmi.se", target: "google-account-toggle", act: "click", expect: "google-product-table" },
      { say: "What the agent may use in this account", target: "google-product-table", act: "spot" },
    ],
    phone: {
      page: <SettingsPage path="/settings/plugins/google" />,
      fixtures: locateFixtures,
      script: [
        { say: "Open robson@semmi.se", target: "google-account-toggle", act: "click", expect: "google-product-table" },
        { say: "What the agent may use in this account", target: "google-product-table", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Account card - the first dropdown change",
      why: "Today one change already opens the sign-in dialog (Calendar alone); Proposed keeps it as a pending edit.",
      width: 760,
      fixtures,
      side: "both",
      current: (
        <Host>
          <GoogleSettings />
        </Host>
      ),
      proposed: (
        <Host>
          <ProposedGoogleSettings />
        </Host>
      ),
      script: [
        expand,
        pick("calendar", "read", "Calendar → Read"),
        { say: "After one change", target: '[data-testid="google-products"], [data-testid="google-draft-bar"]', act: "spot" },
      ],
    },
    {
      title: "Account card - three products, one sign-in",
      why: "Calendar, Drive and Docs collected; Apply opens ONE sign-in dialog asking Google for all three.",
      width: 760,
      fixtures,
      proposed: (
        <Host>
          <ProposedGoogleSettings />
        </Host>
      ),
      script: [
        expand,
        pick("calendar", "read", "Calendar → Read"),
        pick("drive", "files", "Drive → Files I pick or create"),
        pick("docs", "read", "Docs → Read"),
        { say: "3 changes wait; nothing sent yet", target: "google-draft-bar", act: "spot" },
        { say: "Apply", target: "google-draft-apply", act: "click", expect: "google-products" },
        { say: "One sign-in dialog: Calendar, Drive and Docs together", target: "google-products", act: "spot" },
      ],
    },
    {
      title: "Draft bar - lowering and Discard",
      why: "Lowering waits for Apply too (no sign-in hint); Discard restores the stored levels, nothing sent.",
      width: 760,
      fixtures,
      proposed: (
        <Host>
          <ProposedGoogleSettings />
        </Host>
      ),
      script: [
        expand,
        pick("gmail", "readonly", "Gmail → Read only (lowering)"),
        { say: "1 change, no sign-in hint", target: "google-draft-bar", act: "spot" },
        { say: "Discard", target: "google-draft-discard", act: "click" },
        { say: "Back to the stored levels", target: "google-product-table", act: "spot", expect: (d) => !d.querySelector('[data-testid="google-draft-bar"]') },
      ],
    },
    {
      title: "Account card - phone",
      why: "375 px: the draft bar wraps; Apply and Discard stay full-size touch targets.",
      phone: true,
      fixtures,
      proposed: (
        <Host>
          <ProposedGoogleSettings />
        </Host>
      ),
      script: [expand, pick("calendar", "read", "Calendar → Read"), pick("tasks", "read", "Tasks → Read"), { say: "2 changes, Apply once", target: "google-draft-bar", act: "spot" }],
    },
  ],
};
export default mock;
