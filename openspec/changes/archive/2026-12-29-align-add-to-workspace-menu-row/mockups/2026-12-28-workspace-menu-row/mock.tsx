// Folder actions menu: the add-to-workspace item as a bordered pill (Current) vs a normal menu row (Proposed).
// REAL `FolderActionsMenu` + `AddToWorkspaceMenu`; only the `node` the host passes differs between panes.
// `FolderActionsMenu` pads `node` items (`px-2 py-1`); Proposed cancels it with negative margins, the change removes it.
// Every frame has fixtures so each pane is its own document: the menu is portaled to the layer root.
import { FolderActionsMenu, type FolderMenuItem } from "@app/components/folder/FolderActionsMenu.tsx";
import { AddToWorkspaceMenu } from "@app/components/workspace/AddToWorkspaceMenu.tsx";
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import type { Workspace } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { mdiAccountGroup, mdiCog, mdiFolderRemoveOutline, mdiPlus, mdiSourceBranch, mdiViewGridPlus } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useRef, useState } from "react";

type Variant = "current" | "proposed";

const CWD = "/Users/dana/work/web-app";
const BTN = `add-to-workspace-btn-${CWD}`;
const TRIGGER = `folder-actions-menu-${CWD}`;
const noop = () => {};
const fixtures = (): Fixtures => ({ http: {} });
const workspaces = [
  { id: "w1", name: "Client work", folders: [], collapsed: false },
  { id: "w2", name: "Internal tools", folders: [], collapsed: false },
] as unknown as Workspace[];

// Today: SessionList.tsx `renderAddToWorkspaceButton`.
const PILL =
  "focus-ring text-xs px-2 py-1 min-h-[44px] md:min-h-0 rounded border inline-flex items-center gap-0.5 text-[var(--text-primary)] border-[var(--border-secondary)] hover:bg-[var(--bg-hover)]";
// Proposed: the exact class string of a neutral FolderActionsMenu row.
const ROW =
  "flex w-full min-h-[44px] items-center gap-3 px-3 py-2 text-left text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]";

function WorkspaceItem({ variant, ring, onDone }: { variant: Variant; ring: boolean; onDone: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const proposed = variant === "proposed";
  const button = (
    <button
      ref={ref}
      type="button"
      role="menuitem"
      aria-label={proposed ? undefined : "Add to workspace"}
      aria-haspopup="menu"
      aria-expanded={open}
      data-testid={BTN}
      onClick={(e) => {
        e.stopPropagation();
        setOpen(!open);
      }}
      className={proposed ? ROW : PILL}
    >
      <Icon path={mdiViewGridPlus} size={proposed ? 0.6 : 0.55} className={proposed ? "shrink-0" : undefined} />
      {proposed ? (
        <span className="truncate">Add to workspace…</span>
      ) : (
        <> Workspace</>
      )}
    </button>
  );
  const ringed = !ring ? button : proposed ? (
    <Fix n={1} tip="Same row as every other item" block>{button}</Fix>
  ) : (
    <Issue n={1} tip="Bordered pill, repeats the heading">{button}</Issue>
  );
  return (
    <div className={proposed ? "-mx-2 -my-1" : "relative inline-flex"}>
      {ringed}
      {open && (
        <AddToWorkspaceMenu
          workspaces={workspaces}
          currentWorkspaceId={null}
          triggerRef={ref}
          onPick={onDone}
          onNewWorkspace={onDone}
          onRemoveFromWorkspace={noop}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function FolderMenu({ variant, startOpen = false, ring = false }: { variant: Variant; startOpen?: boolean; ring?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const items: FolderMenuItem[] = [
    { id: "add-to-workspace", group: "workspace", label: "Add to workspace", icon: mdiViewGridPlus, onSelect: noop,
      node: <WorkspaceItem variant={variant} ring={ring} onDone={() => setOpen(false)} /> },
    { id: "remove-from-sidebar", group: "directory", label: "Remove from sidebar", icon: mdiFolderRemoveOutline, onSelect: noop },
    { id: "manage-worktrees", group: "directory", label: "Manage worktrees", icon: mdiSourceBranch, onSelect: noop },
    { id: "directory-settings", group: "directory", label: "Folder settings", icon: mdiCog, onSelect: noop },
    { id: "team-open", group: "create", label: "Start team", icon: mdiAccountGroup, onSelect: noop },
    { id: "new-automation", group: "create", label: "New automation", icon: mdiPlus, tone: "create", onSelect: noop },
  ];
  return <FolderActionsMenu cwd={CWD} items={items} open={open} onOpenChange={setOpen} />;
}

const Row = ({ variant, startOpen, ring }: { variant: Variant; startOpen?: boolean; ring?: boolean }) => (
  <div className="flex items-center justify-between rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-2">
    <span className="text-sm font-semibold text-[var(--text-primary)]">web-app</span>
    <FolderMenu variant={variant} startOpen={startOpen} ring={ring} />
  </div>
);

/** Desktop: the pane is >= 768px wide so `md:` rules apply, as in the real sidebar. */
const Desktop = (props: { variant: Variant; startOpen?: boolean; ring?: boolean }) => (
  <div className="flex h-[440px] bg-[var(--bg-primary)]">
    <aside className="w-[300px] border-r border-[var(--border-primary)] p-3"><Row {...props} /></aside>
  </div>
);

/** Phone: the real `MobileProvider` switches the menu to its bottom sheet. */
const Phone = (props: { variant: Variant; startOpen?: boolean; ring?: boolean }) => (
  <MobileProvider><div className="h-[640px] bg-[var(--bg-primary)] p-3"><Row {...props} /></div></MobileProvider>
);

const sessions = [locateSession("s1", "fix-login-redirect", CWD), locateSession("s2", "add-billing-export", CWD)];
const Page = ({ phone }: { phone?: boolean }) => (
  <DashboardPage
    phone={phone}
    sessions={sessions}
    part={null}
    folderSection={() => <div className="flex justify-end"><FolderMenu variant="proposed" /></div>}
  />
);
const walk = [
  { say: "Open the folder's actions menu", target: TRIGGER, act: "click" as const, expect: BTN },
  { say: "the add-to-workspace row", target: BTN, act: "spot" as const },
];
const pick = [
  { say: "Open the workspace list", target: BTN, act: "click" as const, expect: "add-to-workspace-menu" },
  { say: "Workspaces open below the row", target: "add-to-workspace-menu", act: "wait" as const },
];

const mock: Mock = {
  title: "Folder menu - workspace row",
  category: "Folders",
  change: "align-add-to-workspace-menu-row",
  locate: {
    page: <Page />,
    fixtures,
    script: walk,
    phone: { page: <MobileProvider><Page phone /></MobileProvider>, fixtures, script: walk },
  },
  frames: [
    { title: "Folder menu - desktop", width: 780, fixtures,
      why: "One row style for the whole menu; the label says what the item does.",
      current: <Desktop variant="current" startOpen ring />, proposed: <Desktop variant="proposed" startOpen ring /> },
    { title: "Folder menu - phone sheet", phone: true, fixtures,
      why: "The bottom sheet gets the same full-width touch row.",
      current: <Phone variant="current" startOpen ring />, proposed: <Phone variant="proposed" startOpen ring /> },
    { title: "Workspace list open", width: 780, fixtures,
      why: "The list itself is unchanged; it opens below the row, inside the menu's width.",
      proposed: <Desktop variant="proposed" startOpen />, script: pick },
  ],
};
export default mock;
