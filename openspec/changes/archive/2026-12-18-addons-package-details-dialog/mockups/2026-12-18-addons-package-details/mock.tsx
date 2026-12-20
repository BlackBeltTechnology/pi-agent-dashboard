// Add-ons Browse: a package row opens a canonical details form (GitHub #1360). No in-app README:
// relative README assets never resolve, so the form shows metadata and links out to npm / the repo.
// Real components: AddonsDiscoverTab (today's Browse tab, its rows and PackageReadmeDialog), the shared
// Dialog, InstallAction, PartChip, SettingsStatusPill, SettingsPanel (Locate). Mock code:
// PackageDetails.tsx (the proposed form + the row-click stand-in). Data: fixtures.json, trimmed from
// a live dashboard's /api/packages/{recommended,search,readme} (home rewritten to /Users/robson).
import { AddonsDiscoverTab } from "@app/components/packages/AddonsDiscoverTab.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import type { EnrichedRecommendedExtension } from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import type { NpmPackageResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useMemo } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import data from "./fixtures.json";
import { ClickToDetails, type Details, fromNpm, fromRecommended, type RegistryMeta, StillDialog } from "./PackageDetails.tsx";

const primitives = createHostPrimitiveRegistry();
const HOME = "/Users/robson";
const REC = data.recommended as unknown as EnrichedRecommendedExtension[];
const POPULAR = data.popular as unknown as NpmPackageResult[];

// -- Registry metadata (npm /<name>/latest, captured 2026-12-18) ---------------------------------------

const BB = (directory?: string): RegistryMeta => ({
  license: "MIT",
  repository: { url: "git+https://github.com/BlackBeltTechnology/pi-agent-dashboard.git", directory },
  homepage: "https://github.com/BlackBeltTechnology/pi-agent-dashboard#readme",
  bugs: "https://github.com/BlackBeltTechnology/pi-agent-dashboard/issues",
});
const META: Record<string, RegistryMeta> = {
  "@blackbelt-technology/pi-dashboard-openspec-pipeline": { ...BB("packages/openspec-pipeline"), parts: ["skills"] },
  "@blackbelt-technology/pi-dashboard-context-manager": { ...BB("packages/context-manager"), parts: ["extension"] },
  "@blackbelt-technology/pi-dashboard-obs-studio-plugin": { ...BB("packages/obs-studio-plugin"), parts: ["dashboard-ui", "skills"] },
  "@blackbelt-technology/pi-dashboard-omni-embed": { ...BB(), parts: ["extension"] },
  "@blackbelt-technology/pi-dashboard-skap": { ...BB(), parts: ["skills"] },
  "@blackbelt-technology/pi-dashboard-craft-web-plugin": { ...BB(), parts: ["dashboard-ui", "skills"] },
  "@blackbelt-technology/pi-untrusted-content-guard": { ...BB(), parts: ["extension"] },
  "@blackbelt-technology/pi-dashboard-document-converter": { ...BB("packages/document-converter"), parts: ["skills"] },
  "@blackbelt-technology/pi-dashboard-video-transcription": { ...BB("packages/video-transcription"), parts: ["skills"] },
  "@blackbelt-technology/pi-flows": {
    license: "MIT",
    repository: { url: "git+https://github.com/BlackBeltTechnology/pi-flows.git" },
    homepage: "https://github.com/BlackBeltTechnology/pi-flows#readme",
    bugs: "https://github.com/BlackBeltTechnology/pi-flows/issues",
    parts: ["extension", "skills"],
  },
  "pi-hermes-memory": {
    license: "MIT",
    repository: { url: "git+https://github.com/chandra447/pi-hermes-memory.git" },
    homepage: "https://github.com/chandra447/pi-hermes-memory#readme",
    bugs: "https://github.com/chandra447/pi-hermes-memory/issues",
    parts: ["extension"],
  },
  "@dietrichgebert/ponytail": {
    license: "MIT",
    repository: { url: "git+https://github.com/DietrichGebert/ponytail.git" },
    homepage: "https://github.com/DietrichGebert/ponytail",
    bugs: "https://github.com/DietrichGebert/ponytail/issues",
    parts: ["extension", "skills"],
  },
  "billion-context": {
    license: "MIT",
    repository: { url: "git+https://github.com/ranxianglei/billion-context.git" },
    homepage: "https://github.com/ranxianglei/billion-context#readme",
    bugs: "https://github.com/ranxianglei/billion-context/issues",
    parts: ["extension"],
  },
};
const npmName = (source: string) => source.replace(/^npm:/, "");
const BY_REC = new Map(REC.map((e) => [e.id, fromRecommended(e, META[npmName(e.source)])]));
const BY_NPM = new Map(POPULAR.map((p) => [p.name, fromNpm(p, META[p.name])]));

// -- Fixtures ---------------------------------------------------------------------------------------

const installedRow = (source: string, version: string, installedPath: string, extra: Record<string, unknown> = {}) => ({
  source, scope: "user", filtered: false, installedPath, version, packageName: npmName(source), ...extra,
});
const NPM_DIR = `${HOME}/.pi/agent/npm/node_modules`;
const INSTALLED = [
  installedRow("npm:@blackbelt-technology/pi-flows", "0.14.0", `${NPM_DIR}/@blackbelt-technology/pi-flows`, { isRecommended: true }),
  installedRow("npm:@blackbelt-technology/pi-dashboard-document-converter", "0.12.1", `${NPM_DIR}/@blackbelt-technology/pi-dashboard-document-converter`, { isRecommended: true }),
  installedRow("npm:@blackbelt-technology/pi-dashboard-video-transcription", "0.12.1", `${NPM_DIR}/@blackbelt-technology/pi-dashboard-video-transcription`, { isRecommended: true }),
];
const packages: Fixtures["http"] = {
  "GET /api/packages/recommended": () => ({ success: true, data: { recommended: REC } }),
  "GET /api/packages/search": () => ({ success: true, data: { packages: POPULAR, total: POPULAR.length } }),
  "GET /api/packages/installed": () => ({ success: true, data: INSTALLED }),
  "GET /api/packages/readme": () => ({ success: true, data: data.ponytailReadme }),
};
const fx = (): Fixtures => ({ http: packages, har: har as Fixtures["har"] });

// -- Surfaces -------------------------------------------------------------------------------------------

/** main.tsx's providers around a Browse tab, on the Settings surface colour. */
function Host({ children }: { children: ReactNode }) {
  const loc = useMemo(() => memoryLocation({ path: "/settings/add-ons" }), []);
  return (
    <UiPrimitiveProvider value={primitives}>
      <Router hook={loc.hook}>
        <ThemeProvider>
          <I18nProvider>
            <MobileProvider>
              <div className="min-h-full bg-[var(--bg-secondary)] p-4 text-[var(--text-primary)]">{children}</div>
            </MobileProvider>
          </I18nProvider>
        </ThemeProvider>
      </Router>
    </UiPrimitiveProvider>
  );
}
const today = (ring?: ReactNode) => <Host>{ring ?? <AddonsDiscoverTab />}</Host>;
const next = (
  <Host>
    <ClickToDetails byRec={BY_REC} byNpm={BY_NPM}>
      <AddonsDiscoverTab />
    </ClickToDetails>
  </Host>
);
const nextRinged = (
  <Host>
    <Fix n={1} tip="Whole row opens the details form" block>
      <ClickToDetails byRec={BY_REC} byNpm={BY_NPM}>
        <AddonsDiscoverTab />
      </ClickToDetails>
    </Fix>
  </Host>
);

const PIPELINE = "@blackbelt-technology/pi-dashboard-openspec-pipeline";
const recTarget = (id: string) => `[data-testid="rec-row-${id}"]`;

// -- States (still pictures of the form) -----------------------------------------------------------------

const rec = (id: string) => REC.find((e) => e.id === id) as EnrichedRecommendedExtension;
const pony = POPULAR.find((p) => p.name === "@dietrichgebert/ponytail") as NpmPackageResult;
const flows = rec("pi-flows");
/** Opened from the Installed tab: read-only, Installed mark (design D6). */
const installedView = (d: Details): Details => ({
  ...d,
  readOnly: true,
  removable: false,
  marks: [...d.marks.filter((m) => m.label !== "Installed"), { tone: "success", label: "Installed" }],
});
const S: Record<string, Details> = {
  notInstalled: BY_REC.get(PIPELINE) as Details,
  companion: BY_REC.get("@blackbelt-technology/pi-dashboard-obs-studio-plugin") as Details,
  update: installedView(fromRecommended({ ...flows, updateAvailable: true }, META["@blackbelt-technology/pi-flows"], {
    version: "0.15.0",
    installedVersion: "0.14.0",
    installedAt: `${NPM_DIR}/@blackbelt-technology/pi-flows`,
  })),
  requires: installedView(fromRecommended(rec("@blackbelt-technology/pi-dashboard-video-transcription"), META["@blackbelt-technology/pi-dashboard-video-transcription"], {
    installedAt: `${NPM_DIR}/@blackbelt-technology/pi-dashboard-video-transcription`,
  })),
  npm: fromNpm(pony, META["@dietrichgebert/ponytail"]),
  installing: fromNpm(pony, META["@dietrichgebert/ponytail"], { action: { state: "running", progress: "added 41 packages in 6s" } }),
  local: installedView({
    title: "pi-dashboard-kb-extension",
    name: `${HOME}/Projects/pi-agent-dashboard/packages/kb-extension`,
    source: `${HOME}/Projects/pi-agent-dashboard/packages/kb-extension`,
    marks: [{ tone: "neutral", label: "Global" }, { tone: "info", label: "Local folder" }],
    description: "Knowledge-base search over the repo's markdown (kb_search, kb_get, kb_neighbors).",
    version: "0.12.1",
    parts: ["extension"],
    installedAt: `${HOME}/Projects/pi-agent-dashboard/packages/kb-extension`,
    links: [],
    meta: "ready",
    action: { state: "done" },
    removable: true,
  }),
  git: installedView({
    title: "pi-terminal-notes",
    name: "git:github.com/marta-k/pi-terminal-notes",
    source: "git:github.com/marta-k/pi-terminal-notes",
    marks: [{ tone: "neutral", label: "Global" }, { tone: "info", label: "Git" }],
    description: "Pin short notes to a pi session and show them in the footer.",
    version: "0.3.0",
    parts: ["extension"],
    installedAt: `${HOME}/.pi/agent/git/github.com/marta-k/pi-terminal-notes`,
    links: [{ label: "Repository", href: "https://github.com/marta-k/pi-terminal-notes" }],
    meta: "ready",
    action: { state: "done" },
    removable: true,
  }),
  offline: fromRecommended(rec(PIPELINE), undefined, { meta: "failed" }),
};

// -- Mock -------------------------------------------------------------------------------------------------

const mock: Mock = {
  title: "Add-ons Browse - package details form",
  category: "Settings",
  change: "addons-package-details-dialog",
  locate: {
    page: <SettingsPage path="/settings/add-ons" />,
    fixtures: fx,
    script: [
      { say: "Open the Browse tab", target: "addons-tab-discover", act: "click", expect: "rec-section" },
      { say: "a Recommended row", target: recTarget(PIPELINE), act: "spot" },
    ],
    phone: {
      page: <SettingsPage path="/settings/add-ons" />,
      fixtures: fx,
      script: [
        { say: "Open the Browse tab", target: "addons-tab-discover", act: "click", expect: "rec-section" },
        { say: "a Recommended row", target: recTarget(PIPELINE), act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Browse - a row opens its details",
      width: 900,
      fixtures: fx,
      why: "Today a Recommended row does nothing on click; npm rows open a README only from the name. Proposed: the whole row opens one form.",
      current: today(
        <Issue n={1} tip="Row click does nothing" block>
          <AddonsDiscoverTab />
        </Issue>,
      ),
      proposed: nextRinged,
      script: [
        { say: "Click a Recommended row", target: recTarget(PIPELINE), act: "click", expect: "package-details-dialog" },
        { say: "What it provides", target: "details-provides", act: "spot" },
        { say: "Where it comes from, links out", target: "details-origin", act: "spot" },
        { say: "Esc closes", target: "package-details-dialog", act: "press", key: "Escape" },
      ],
    },
    {
      title: "npm row - README today, details form proposed",
      width: 900,
      fixtures: fx,
      why: "The in-app README breaks on relative images and links. The form shows metadata; npm / Repository open the real README.",
      current: today(),
      proposed: next,
      script: [
        { say: "Click an npm package name", target: '[data-name="@dietrichgebert/ponytail"] button', act: "click", expect: '[role="dialog"]' },
        { say: "What opens", target: '[role="dialog"]', act: "spot" },
      ],
      side: "both",
    },
    {
      title: "Details form - by source and state",
      width: 620,
      why: "One form for every source; empty fields are left out. From the Installed tab it is read-only (no footer).",
      steps: [
        { label: "recommended, not installed", proposed: <StillDialog d={S.notInstalled} /> },
        { label: "with a companion plugin", proposed: <StillDialog d={S.companion} /> },
        { label: "installed (Installed tab, read-only), update available", proposed: <StillDialog d={S.update} /> },
        { label: "requirements (Installed tab)", proposed: <StillDialog d={S.requires} /> },
        { label: "npm search result", proposed: <StillDialog d={S.npm} /> },
        { label: "installing", proposed: <StillDialog d={S.installing} /> },
        { label: "local folder (Installed tab)", proposed: <StillDialog d={S.local} /> },
        { label: "git source (Installed tab)", proposed: <StillDialog d={S.git} /> },
        { label: "npm unreachable", proposed: <StillDialog d={S.offline} /> },
      ],
    },
    {
      title: "Phone - details form",
      phone: true,
      fixtures: fx,
      why: "375 px: labels stack over values, links and copy buttons get 44 px targets; the Install footer sticks to the bottom.",
      proposed: next,
      script: [
        { say: "Tap a Recommended row", target: recTarget(PIPELINE), act: "click", expect: "package-details-dialog" },
        { say: "The form", target: "package-details-dialog", act: "spot" },
      ],
    },
  ],
};
export default mock;
