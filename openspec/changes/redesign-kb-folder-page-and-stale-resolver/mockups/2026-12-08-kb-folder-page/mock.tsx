// DECISION: the per-folder Knowledge base page follows the redesigned Settings look
// (change redesign-settings-ux-and-onboarding: Folder settings shell, PageHeader, Section, Row, ItemRow, Advanced, Save bar).
//  - Current  = the SHIPPED `KbSettingsClaim` -> `KbSettingsPanel` (overlay `/folder/:cwd/kb`) on real fixtures.
//  - Proposed = Folder settings › Add-on settings › Knowledge base (`parts.tsx` KbFolderPage), opened from the same KB pill.
// Off-spec today (ui-contract.md / redesign ui-plan.md STYLE LOCK): own back-arrow header instead of the shell, palette
// classes (amber/indigo/green/red/teal-400) instead of severity tokens, own Save / Save and reindex buttons instead of the
// Save bar, row buttons for reorder/remove instead of the ⋮ menu, no page sentence, raw config keys in the rows.
// The stale-row resolver on this page is reviewed in mock 2026-12-08-kb-stale-resolve.
// See change: redesign-kb-folder-page-and-stale-resolver.
import { KbSettingsClaim } from "@kb/client/KbSettingsClaim.tsx";
import { kbSettingsUrl } from "@kb/client/kb-api.ts";
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { NextPhone } from "@locate/settings-next.tsx";
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import { Fix, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { useLocation } from "wouter";
import { CWD, kbFixtures } from "./data.ts";
import { Host, KbFolderPage, KbFolderSettings, ProposedKbSlot } from "./parts.tsx";

const SESSIONS = [
  locateSession("s-main", "Redesign KB folder page", CWD, { piVersion: "0.74.2" }),
  locateSession("s-docs", "Docs: composer dock", CWD, { piVersion: "0.74.2" }),
];
const H = 780;
const fx = (n: number, tip: string) => (el: ReactNode) => <Fix n={n} tip={tip} block>{el}</Fix>;

/** The proposed sidebar KB pill, navigating to the folder's KB page like the shipped pill does. */
function SidebarKb({ cwd }: { cwd: string }) {
  const [, navigate] = useLocation();
  if (cwd !== CWD) return null;
  return <ProposedKbSlot placement="sidebar" onOpenPage={() => navigate(kbSettingsUrl(cwd))} />;
}

/** Phone: the settings page drill-down (redesign P10) opened on the Knowledge base page. */
const PhoneKb = () => <NextPhone page="p-kb" setup={null} pages={{ "p-kb": <KbFolderPage /> }} />;

const current = (
  <div style={{ height: H }} className="bg-[var(--bg-primary)]">
    <Issue n={1} tip="Own header, palette colours, own save buttons, row buttons" block>
      <div style={{ height: H - 8 }}>
        <Host><KbSettingsClaim params={{}} cwd={CWD} onBack={() => {}} /></Host>
      </div>
    </Issue>
  </div>
);

const mock: Mock = {
  title: "Knowledge base - folder settings page",
  category: "Knowledge base",
  locate: {
    width: 1200,
    height: 720,
    page: (
      <DashboardPage
        sessions={SESSIONS}
        part={<div />}
        folderSection={(cwd) => <SidebarKb cwd={cwd} />}
        overlay={{ path: "/folder/:cwd/kb", part: <KbFolderSettings page={<KbFolderPage />} /> }}
      />
    ),
    script: [
      { say: "Click the folder's Knowledge base pill", target: "folder-kb-open-settings", act: "click", expect: "kb-settings-page" },
      { say: "the Knowledge base page in Folder settings", target: "kb-settings-page", act: "spot" },
    ],
    phone: {
      page: (
        <MobileProvider>
          <DashboardPage
            phone
            sessions={SESSIONS}
            part={<div />}
            folderSection={(cwd) => <SidebarKb cwd={cwd} />}
            overlay={{ path: "/folder/:cwd/kb", part: <PhoneKb /> }}
          />
        </MobileProvider>
      ),
      script: [
        { say: "Tap the folder's Knowledge base pill", target: "folder-kb-open-settings", act: "click", expect: "kb-settings-page" },
        { say: "the Knowledge base page", target: "kb-settings-page", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Knowledge base page",
      width: 1180,
      fixtures: kbFixtures(),
      why: "Own overlay, header, buttons and colours today. Proposed: a Folder settings page with the shared kit and Save bar.",
      current,
      proposed: (
        <div style={{ height: H }}>
          <Fix n={1} tip="Folder settings shell, Add-on settings › Knowledge base" block>
            <div style={{ height: H - 8 }}>
              <KbFolderSettings
                page={<KbFolderPage ring={{
                  status: fx(2, "Index state + Reindex now"),
                  stale: fx(3, "Stale rows + Resolve… (mock 2)"),
                  sources: fx(4, "Sources as item rows; reorder/remove in ⋮"),
                  advanced: fx(5, "Globs + index file under Advanced"),
                  search: fx(6, "Try a search, kit controls"),
                }} />}
              />
            </div>
          </Fix>
        </div>
      ),
    },
    {
      title: "Unsaved edits",
      width: 1180,
      why: "Source and glob edits go to the Save bar; a source or glob change saves as Save and reindex.",
      proposed: (
        <div style={{ height: H }}>
          <KbFolderSettings
            saveBar={{ kind: "dirty", count: 1, saveLabel: "Save and reindex" }}
            page={<KbFolderPage ring={{ sources: fx(1, "Edited: one source removed") }} />}
          />
        </div>
      ),
    },
    {
      title: "Worktree without its own settings",
      width: 1180,
      why: "A fresh worktree has no settings file. Copy from parent and Create settings stay, as one row at the top of the page.",
      proposed: (
        <div style={{ height: H }}>
          <KbFolderSettings page={<KbFolderPage bootstrap staleCount={0} ring={{ bootstrap: fx(1, "Copy from parent / Create settings") }} />} staleCount={0} />
        </div>
      ),
    },
    {
      title: "Try a search",
      width: 1180,
      why: "The test search keeps its query, lane and results, built from the kit's input, select and button.",
      proposed: (
        <div style={{ height: H }}>
          <KbFolderSettings page={<KbFolderPage />} />
        </div>
      ),
      script: [
        { say: "Type a question", target: 'input[aria-label="Search the knowledge base"]', act: "type", text: "stale row triage" },
        { say: "Search", target: "kb-search-submit", act: "click", expect: "kb-search-results" },
        { say: "the results", target: "kb-search-results", act: "hover" },
      ],
    },
    {
      title: "Phone",
      phone: true,
      why: "On a phone the page is the settings drill-down: back arrow, the same sections, one column.",
      proposed: <div style={{ height: 760 }}><PhoneKb /></div>,
    },
  ],
};
export default mock;
