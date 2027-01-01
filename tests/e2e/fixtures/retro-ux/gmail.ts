import type { Page, Route } from "@playwright/test";
import type { UiState } from "../../helpers/ui-capture.js";
import { hold, stubApi } from "./stubs.js";

/**
 * Gmail's settings states. The Gmail page itself is a pointer; its accounts, organisation client and
 * guided/automatic Google Cloud setup live on Settings → Google accounts (change: add-google-connect), so
 * those states are reached there by stubbing the Google plugin's own `GET /api/plugins/google/state`, its
 * account/client/run routes and the provider-auth flow endpoint. See change: retro-ux-plugin-settings-forms.
 */

const POINTER = "/api/plugins/gmail/state";
const GMAIL_PATH = "/settings/plugins/gmail";
const STATE = "/api/plugins/google/state";
const ACCOUNTS = "/api/plugins/google/accounts";
const CLIENTS = "/api/plugins/google/clients";
const FLOW = "/api/provider-auth/flow/f1";
const PATH = "/settings/plugins/google";

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const CLIENT = {
  id: "blackbelt",
  ref: "own:blackbelt",
  label: "BlackBelt",
  type: "installed",
  clientId: "603-abc.apps.googleusercontent.com",
  projectId: "blackbelt-gmail-agent",
  domains: ["blackbelt.hu"],
  accounts: 3,
};
const ACCTS = [
  { sub: "s1", email: "anna@blackbelt.hu", alias: "work", client: CLIENT.ref, products: { gmail: { level: "send" } }, status: "ok", addedAt: 1 },
  { sub: "s2", email: "bence@gmail.com", client: CLIENT.ref, products: { gmail: { level: "readonly" } }, status: "reauth_required", addedAt: 2 },
  { sub: "s3", email: "dora@gmail.com", client: CLIENT.ref, products: { gmail: { level: "draft" } }, missing: ["drive"], status: "ok", testingHint: true, addedAt: 3 },
];

/** Stub `GET state`: organisation clients, accounts and (optional) the automatic-setup offer. */
const state =
  (clients: unknown[], accounts: unknown[], autoSetup: Record<string, unknown> = { available: false, reason: "service_missing", local: true }) =>
  (page: Page) =>
    stubApi(
      page,
      STATE,
      (route) =>
        json(route, {
          browser: "local",
          builtin: { available: true, ref: "builtin", clientId: "builtin.apps.googleusercontent.com" },
          clients,
          accounts,
          autoSetup,
          disclosure: { version: 1, accepted: true },
        }),
      "GET",
    );

const root = (page: Page) => page.getByTestId("google-settings");
const dialogRoot = (page: Page) => page.getByTestId("google-connect-dialog");
const goto = async (page: Page) => {
  await page.goto(PATH);
  await root(page).waitFor({ state: "visible", timeout: 30_000 });
};

/** Expand every connected account card. */
const gotoExpanded = async (page: Page) => {
  await goto(page);
  for (const toggle of await page.getByTestId("google-account-toggle").all()) await toggle.click();
};

/** Advanced: organisation sign-in → Add organisation sign-in (the client-file form). */
const gotoOrgForm = async (page: Page) => {
  await goto(page);
  // A run the server still holds opens both blocks by itself; otherwise open them.
  const form = page.getByTestId("google-add-client");
  if (!(await form.isVisible())) {
    await page.getByTestId("google-advanced-toggle").click();
    await page.getByTestId("google-add-client-open").click();
  }
  await form.waitFor({ state: "visible" });
};

/** …with the guided Google Cloud setup (automatic setup + manual wizard) unfolded. */
const gotoGuided = async (page: Page) => {
  await gotoOrgForm(page);
  await page.getByTestId("google-guided-toggle").click();
  await page.getByTestId("google-wizard").waitFor({ state: "visible" });
};

const waitingFlow = { flowId: "f1", provider: "google", status: "pending", authUrl: "https://accounts.google.com/o/oauth2/v2/auth?client_id=x" };

/** "Connect another Google account" with the flow endpoints stubbed. */
const startFlow = (reply: Record<string, unknown>) => async (page: Page) => {
  await state([CLIENT], [ACCTS[0]])(page);
  await stubApi(page, ACCOUNTS, (route) => json(route, { flowId: "f1", client: "builtin" }), "POST");
  await stubApi(page, FLOW, (route) => json(route, reply), "GET");
};

/** Open the connect dialog, tick one product, continue (the Google window stays inert) and wait for `testId`. */
const connectAndWait = (testId: string) => async (page: Page) => {
  await page.context().route("https://accounts.google.com/**", (route) => route.abort());
  await goto(page);
  await page.getByTestId("google-connect").click();
  await dialogRoot(page).getByTestId("google-product-check-calendar").check();
  await page.getByTestId("google-continue").click();
  await page.getByTestId(testId).waitFor({ state: "visible", timeout: 10_000 });
};

// ── add-gmail-auto-setup: "Set up automatically" entry, form, run progress, decisions, hand-off ──

const RUN = "/api/plugins/google/setup/run";
const RUN_VIEW = `${RUN}/r1`;
const AUTO = { available: true, local: true };
const STEP_IDS = ["project", "api", "branding", "publish", "client", "capture"] as const;

/** A secret-free run view with the steps before `step` done and `step` running (or handed off). */
const runView = (state: string, step: (typeof STEP_IDS)[number], extra: Record<string, unknown> = {}) => ({
  runId: "r1",
  state,
  step,
  steps: STEP_IDS.map((id, i) => ({
    id,
    status: i < STEP_IDS.indexOf(step) ? "done" : i === STEP_IDS.indexOf(step) ? (state === "handoff" ? "handoff" : "running") : "pending",
  })),
  created: { clients: [] },
  ownerEmail: "anna@gmail.com",
  ...extra,
});

/** Stub the run endpoints so a started run answers `view` forever. */
const withRun = (view: Record<string, unknown>, clients: unknown[] = []) => async (page: Page) => {
  await state(clients, [], AUTO)(page);
  await stubApi(page, RUN, (route) => json(route, { runId: "r1" }), "POST");
  await stubApi(page, RUN_VIEW, (route) => json(route, view), "GET");
};

/** Open settings, start a run through the form and wait for `testId` of the run panel. */
const startRunAndWait = (testId: string) => async (page: Page) => {
  await gotoGuided(page);
  await page.getByTestId("google-setup-entry").click();
  await page.getByTestId("google-setup-owner").fill("anna@gmail.com");
  await page.getByTestId("google-setup-start").click();
  await page.getByTestId(testId).waitFor({ state: "visible", timeout: 10_000 });
};

const RUN_STUBS = [STATE, RUN, RUN_VIEW];

const autoSetupStates: UiState[] = [
  {
    id: "auto-entry",
    label: "automatic setup offered (secondary entry beside the manual wizard)",
    stubs: [STATE],
    install: state([], [], AUTO),
    open: async (page) => {
      await gotoGuided(page);
      await page.getByTestId("google-setup-entry").waitFor({ state: "visible" });
    },
    root,
  },
  {
    id: "auto-remote",
    label: "remote dashboard: automatic setup explained, not offered",
    stubs: [STATE],
    install: state([], [], { available: false, reason: "remote_dashboard", local: false }),
    open: async (page) => {
      await gotoGuided(page);
      await page.getByTestId("google-setup-remote").waitFor({ state: "visible" });
    },
    root,
  },
  {
    id: "auto-form",
    label: "start form (new/existing project, project id, owner email)",
    stubs: [STATE],
    install: state([], [], AUTO),
    open: async (page) => {
      await gotoGuided(page);
      await page.getByTestId("google-setup-entry").click();
      await page.getByTestId("google-setup-form").waitFor({ state: "visible" });
    },
    root,
  },
  {
    id: "auto-start-error",
    label: "start refused (a run is already active)",
    stubs: [STATE, RUN],
    install: async (page) => {
      await state([], [], AUTO)(page);
      await stubApi(page, RUN, (route) => json(route, { error: "run_active" }, 409), "POST");
    },
    open: async (page) => {
      await gotoGuided(page);
      await page.getByTestId("google-setup-entry").click();
      await page.getByTestId("google-setup-owner").fill("anna@gmail.com");
      await page.getByTestId("google-setup-start").click();
      await page.getByTestId("google-setup-start-error").waitFor({ state: "visible" });
    },
    root,
  },
  {
    id: "auto-running",
    label: "run in progress (step chips)",
    stubs: RUN_STUBS,
    install: withRun(runView("running", "api")),
    open: startRunAndWait("google-setup-working"),
    root,
  },
  {
    id: "auto-sign-in",
    label: "waiting for the user to sign in to the dedicated browser",
    stubs: RUN_STUBS,
    install: withRun(runView("waiting_user", "project", { checkpoint: { kind: "sign_in" } })),
    open: startRunAndWait("google-setup-checkpoint"),
    root,
  },
  {
    id: "auto-policy",
    label: "waiting for the user to tick the User Data Policy box",
    stubs: RUN_STUBS,
    install: withRun(runView("waiting_user", "branding", { checkpoint: { kind: "policy" } })),
    open: startRunAndWait("google-setup-checkpoint"),
    root,
  },
  {
    id: "auto-audience",
    label: "audience decision (Internal offered for a Workspace organization)",
    stubs: RUN_STUBS,
    install: withRun(runView("waiting_decision", "branding", { decision: { kind: "audience", detected: "internal", org: "blackbelt.hu" } })),
    open: startRunAndWait("google-setup-audience"),
    root,
  },
  {
    id: "auto-links",
    label: "publishing links decision with explicit confirmation",
    stubs: RUN_STUBS,
    install: withRun(
      runView("waiting_decision", "publish", {
        decision: {
          kind: "links",
          links: {
            homePage: "https://github.com/BlackBeltTechnology/pi-agent-dashboard",
            privacyPolicy: "https://github.com/BlackBeltTechnology/pi-agent-dashboard",
            authorizedDomain: "github.com",
          },
        },
      }),
    ),
    open: async (page) => {
      await startRunAndWait("google-setup-links")(page);
      await page.getByTestId("google-setup-links-confirm").check();
    },
    root,
  },
  {
    id: "auto-busy",
    label: "dedicated browser held by an agent session (Take over)",
    stubs: RUN_STUBS,
    install: withRun(runView("busy", "project", { busy: { holder: "agent session 7" } })),
    open: startRunAndWait("google-setup-busy"),
    root,
  },
  {
    id: "auto-done",
    label: "run finished",
    stubs: RUN_STUBS,
    install: withRun(runView("done", "capture", { clientId: "603-abc.apps.googleusercontent.com", steps: STEP_IDS.map((id) => ({ id, status: "done" })) }), [{ ...CLIENT, accounts: 0 }]),
    open: startRunAndWait("google-setup-done"),
    root,
  },
  {
    id: "auto-handoff",
    label: "hand-off at the capture step: wizard step 4, created client named",
    stubs: RUN_STUBS,
    install: withRun(
      runView("handoff", "capture", {
        handoff: { step: "capture", wizardStep: 4, reason: "secret_capture_failed" },
        projectId: "pidashboard-510015",
        created: { projectId: "pidashboard-510015", clients: ["pi-dashboard-2"] },
      }),
    ),
    open: startRunAndWait("google-setup-handoff"),
    root,
  },
];

export const gmailStates: UiState[] = [
  {
    id: "pointer",
    label: "Gmail page: sign-in moved to Google accounts",
    stubs: [POINTER],
    install: (page) => stubApi(page, POINTER, (route) => json(route, { moved: true }), "GET"),
    open: async (page) => {
      await page.goto(GMAIL_PATH);
      await page.getByTestId("gmail-moved").waitFor({ state: "visible", timeout: 30_000 });
    },
    root: (page) => page.getByTestId("gmail-settings"),
  },
  {
    id: "pointer-google-off",
    label: "Gmail page: Google accounts is switched off",
    stubs: [POINTER],
    install: (page) => stubApi(page, POINTER, (route) => json(route, { moved: false, googleConnect: "unavailable" }), "GET"),
    open: async (page) => {
      await page.goto(GMAIL_PATH);
      await page.getByTestId("gmail-google-off").waitFor({ state: "visible", timeout: 30_000 });
    },
    root: (page) => page.getByTestId("gmail-settings"),
  },
  {
    id: "pointer-load-error",
    label: "Gmail page: state request fails",
    stubs: [POINTER],
    install: (page) => stubApi(page, POINTER, (route) => json(route, { error: "gmail unavailable" }, 500), "GET"),
    open: async (page) => {
      await page.goto(GMAIL_PATH);
      await page.getByTestId("gmail-load-error").waitFor({ state: "visible", timeout: 30_000 });
    },
    root: (page) => page.getByTestId("gmail-load-error"),
  },
  {
    id: "loading",
    label: "state request pending",
    stubs: [STATE],
    install: (page) => stubApi(page, STATE, hold, "GET"),
    open: async (page) => {
      await page.goto(PATH);
      await page.getByTestId("google-loading").waitFor({ state: "visible", timeout: 30_000 });
    },
    root: (page) => page.getByTestId("google-loading"),
  },
  {
    id: "load-error",
    label: "state request fails",
    stubs: [STATE],
    install: (page) => stubApi(page, STATE, (route) => json(route, { error: "google unavailable" }, 500), "GET"),
    open: async (page) => {
      await page.goto(PATH);
      await page.getByTestId("google-load-error").waitFor({ state: "visible", timeout: 30_000 });
    },
    root: (page) => page.getByTestId("google-load-error"),
  },
  { id: "not-configured", label: "no account, no organisation client: guided setup unfolded", stubs: [STATE], install: state([], []), open: gotoGuided, root },
  {
    id: "configured",
    label: "ok, re-auth needed and testing-mode accounts",
    stubs: [STATE],
    install: state([CLIENT], ACCTS),
    open: gotoExpanded,
    root,
  },
  {
    id: "upload-error",
    label: "a file without a Desktop or Web client",
    stubs: [STATE],
    install: state([], []),
    open: async (page) => {
      await gotoOrgForm(page);
      await page.getByTestId("google-client-upload").setInputFiles({
        name: "service_account.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify({ type: "service_account", project_id: "x" })),
      });
      await page.getByTestId("google-upload-error").waitFor({ state: "visible" });
    },
    root,
  },
  {
    // improve-gmail-plugin-setup-ux (test-plan F1): the display name typed instead of the id.
    id: "invalid-project-id",
    label: "project display name typed into the project id field",
    stubs: [STATE],
    install: state([], []),
    open: async (page) => {
      await gotoGuided(page);
      const input = page.getByTestId("google-project-id");
      await input.fill("PiDashboard");
      await input.blur();
      await page.getByTestId("google-project-error").waitFor({ state: "visible" });
    },
    root,
  },
  {
    id: "domain-taken",
    label: "add organisation sign-in refused: another client uses the domain",
    stubs: [STATE, CLIENTS],
    install: async (page) => {
      await state([CLIENT], [])(page);
      await stubApi(page, CLIENTS, (route) => json(route, { error: "domain_taken" }, 409), "PUT");
    },
    open: async (page) => {
      await gotoOrgForm(page);
      await page.getByTestId("google-org-domain").fill("blackbelt.hu");
      await page.getByTestId("google-client-upload").setInputFiles({
        name: "client_secret_other.json",
        mimeType: "application/json",
        buffer: Buffer.from(
          JSON.stringify({ installed: { client_id: "x.apps.googleusercontent.com", client_secret: "s", project_id: "other-project-123" } }),
        ),
      });
      await page.getByTestId("google-add-client-submit").click();
      await page.getByTestId("google-org-domain-error").waitFor({ state: "visible" });
    },
    root,
  },
  {
    id: "flow-waiting",
    label: "sign-in waiting on Google",
    stubs: [STATE, ACCOUNTS, FLOW],
    install: startFlow(waitingFlow),
    open: connectAndWait("google-waiting"),
    root: dialogRoot,
  },
  {
    id: "flow-error",
    label: "sign-in denied (access_denied)",
    stubs: [STATE, ACCOUNTS, FLOW],
    install: startFlow({ flowId: "f1", provider: "google", status: "error", error: "access_denied" }),
    open: connectAndWait("google-connect-error"),
    root: dialogRoot,
  },
  {
    id: "alias-error",
    label: "alias already used",
    stubs: [STATE, "/api/plugins/google/accounts/s1"],
    install: async (page) => {
      await state([CLIENT], ACCTS)(page);
      await stubApi(page, "/api/plugins/google/accounts/s1", (route) => json(route, { error: "alias_taken" }, 409), "PATCH");
    },
    open: async (page) => {
      await gotoExpanded(page);
      await page.getByRole("textbox", { name: "Alias for anna@blackbelt.hu" }).fill("bence");
      await page.getByRole("button", { name: "Save alias for anna@blackbelt.hu" }).click();
      await page.getByTestId("google-action-error").waitFor({ state: "visible" });
    },
    root,
  },
  {
    id: "draft",
    label: "access edits drafted, waiting for Apply",
    stubs: [STATE],
    install: state([CLIENT], [ACCTS[0]]),
    open: async (page) => {
      await gotoExpanded(page);
      await page.getByTestId("google-level-calendar").selectOption("read");
      await page.getByTestId("google-draft-bar").waitFor({ state: "visible" });
    },
    root,
  },
  ...autoSetupStates,
];
