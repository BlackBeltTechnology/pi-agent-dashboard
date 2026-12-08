/**
 * KbSettingsClaim — `shell-overlay-route` claim for `/folder/:encodedCwd/kb`.
 *
 * The KB page now lives in Folder settings (`folder-settings-page` claim `kb`, `KbFolderPage`). This claim only
 * keeps existing links and bookmarks working: it REPLACES the URL with the folder's Knowledge base page (so
 * Back does not return to the old route). A bad / empty path shows "Invalid folder path." instead.
 *
 * See change: add-kb-folder-slot; redesign-kb-folder-page-and-stale-resolver (design D1).
 */
import { SettingsNotice, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { Redirect } from "wouter";
import { kbSettingsUrl } from "./kb-api.js";

interface KbSettingsClaimProps {
  params: Record<string, string>;
  /** Decoded folder path of the route (host-provided). */
  cwd?: string;
  onBack: () => void;
}

export function KbSettingsClaim({ cwd: routeCwd }: KbSettingsClaimProps): React.ReactElement {
  const t = useT();
  const cwd = routeCwd ?? "";
  if (!cwd) {
    return (
      <div className="p-4" data-testid="kb-settings-bad-cwd">
        <SettingsNotice tone="error">{t("invalidFolderPath", undefined, "Invalid folder path.")}</SettingsNotice>
      </div>
    );
  }
  return <Redirect to={kbSettingsUrl(cwd)} replace />;
}
