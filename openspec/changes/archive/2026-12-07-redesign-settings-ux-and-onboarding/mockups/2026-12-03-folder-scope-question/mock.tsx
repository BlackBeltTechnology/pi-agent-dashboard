// Decision board (static, no script): the way into a folder's settings.
// Decided 2026-12-03 (user): Settings is GLOBAL ONLY - no folder picker or switch in Settings (A and C
// rejected; today's "Global | <folder>" switch has room for one folder only). A folder's settings open
// from that folder (B): the way in is the first item of the folder ⚙ menu (I2). The header already has a
// folder-cog "Folder actions" menu, so a second cog is out.
import { FullSite } from "@locate/full-site.tsx";
import { NextSettings } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { mdiDotsHorizontal, mdiFolderCogOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { pages } from "../2026-12-01-settings-folder-scope/mock.tsx";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 640;
type P = Partial<Parameters<typeof NextSettings>[0]>;
const shell = (p: P) => <div style={{ height: H }}><NextSettings page="session-cards" setup={null} pages={pages} {...p} /></div>;
const PINNED = ["/Users/demo/Projects/pi-agent-dashboard", "/Users/demo/Projects/pi-kb-indexer", "/Users/demo/dotfiles"];
const ICON_BTN = "inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]";
/** I1 replaces today's menu trigger with two buttons. */
const HIDE_TRIGGER = 'button[data-testid^="folder-actions-menu-"][aria-haspopup="menu"] { display: none !important; }';
const menuCurrent = <Issue n="1" tip="Hidden in a menu, separate screen" block>{<div style={{ height: H }}><FullSite main={<div />} pinned={PINNED} openFolderMenu={PINNED[0]} /></div>}</Issue>;
const current = <Issue n="1" tip="Room for one folder only" block>{shell({ scopeUi: "switch" })}</Issue>;

const mock: Mock = {
  title: "Question: way into a folder's settings (I1 / I2)",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  fixtures,
  locate: {
    page: <SettingsPage page="general" />, fixtures, width: 1200, height: H,
    script: [{ say: "Today, folder settings are a separate screen", target: '[data-testid="settings-nav-rail"]', act: "spot" }],
  },
  frames: [
    {
      title: "Settings stays global only (decided); rows show which folders differ", width: 1200,
      why: "No scope control. A folder's own settings open from that folder (the folder ⚙ menu, first item: Folder settings).",
      current,
      proposed: <Fix n="1" tip="Differences shown on the row" block>{shell({ scopeUi: "overrides" })}</Fix>,
    },
    {
      title: "Way in I1 - the folder-cog icon opens Folder settings; other actions under ...", width: 1280,
      why: "No new icon: today's folder-cog already means folder settings. One click; the rest of the menu moves to ...",
      current: menuCurrent,
      proposed: (
        <Fix n="1" tip="Folder-cog = settings, ... = actions" block>
          <div style={{ height: H }}>
            <FullSite main={<div />} pinned={PINNED} css={HIDE_TRIGGER} folderAction={(cwd) => (
              <span className="inline-flex items-center">
                <button type="button" title="Folder settings" aria-label={`Folder settings: ${cwd.split("/").pop()}`} className={ICON_BTN}><Icon path={mdiFolderCogOutline} size={0.6} aria-hidden /></button>
                <button type="button" title="Folder actions" aria-label="Folder actions" className={ICON_BTN}><Icon path={mdiDotsHorizontal} size={0.6} aria-hidden /></button>
              </span>
            )} />
          </div>
        </Fix>
      ),
    },
    {
      title: "Way in I2 - one icon as today; Folder settings first in its menu", width: 1280,
      why: "Nothing new in the header. Two clicks, but Folder settings is the first, bold item.",
      current: menuCurrent,
      proposed: <Fix n="1" tip="First item, renamed" block>{<div style={{ height: H }}><FullSite main={<div />} pinned={PINNED} openFolderMenu={PINNED[0]} menuFirst="directory-settings" relabel={{ "directory-settings": "Folder settings" }} /></div>}</Fix>,
    },
    {
      title: "...and lands here: that folder's settings (folder pages only)", width: 1200,
      why: "Titled with the folder; only the folder pages.",
      proposed: shell({ scopeUi: "overrides", scope: "folder", folderId: "long" }),
    },
  ],
};
export default mock;
