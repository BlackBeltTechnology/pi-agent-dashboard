/**
 * Security & access › Folder access, and Folder settings › Folder access (same module; the folder wraps
 * it in `FolderScopeProvider`). Order: Stop asking, Folders pi can use, Waiting for you, Recent
 * questions, Trusted in pi, Other grants, Advanced. Folder settings shows only that folder's rows, fixes
 * Where, and has no Waiting for you / Other grants / Advanced. Review-and-revoke: no control here creates
 * or widens a grant.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, spec access-settings-tab, mock 2026-12-01-settings-folder-access).
 */
import { FolderAccessAdvanced } from "./FolderAccessAdvanced.js";
import { useAccessEntries, usePromptsView } from "./FolderAccessData.js";
import { FolderGrantsSection, OtherGrantsSection, RecentQuestionsSection } from "./FolderAccessLists.js";
import { useFolderScope } from "./folder-scope.js";
import { useSettingsPage } from "./page-context.js";
import { StopAskingSection } from "./StopAskingSection.js";
import { TrustedInPiSection } from "./TrustedInPiSection.js";
import { WaitingSection } from "./WaitingSection.js";

/** `selectedCwd` is only known to the Settings shell; Folder settings never has one. */
function useSelectedCwd(): string | undefined {
  try {
    return useSettingsPage().selectedCwd ?? undefined;
  } catch {
    return undefined;
  }
}

export function FolderAccessPage() {
  const folder = useFolderScope();
  const selectedCwd = useSelectedCwd();
  const { entries, reload: reloadEntries } = useAccessEntries();
  const { view, reload: reloadView } = usePromptsView();
  const changed = () => { void reloadEntries(); void reloadView(); };
  const folderCwd = folder?.cwd;
  return (
    <>
      <StopAskingSection base={selectedCwd} fixedCwd={folderCwd} durations={view?.yolo.durationsMinutes ?? [15, 30, 60]} available={view?.yolo.available ?? true} />
      <FolderGrantsSection entries={entries} folderCwd={folderCwd} onChanged={changed} />
      {!folder && <WaitingSection view={view} onChanged={changed} />}
      <RecentQuestionsSection view={view} folderCwd={folderCwd} onChanged={changed} />
      <TrustedInPiSection entries={entries} folderCwd={folderCwd} onChanged={changed} />
      {!folder && <OtherGrantsSection entries={entries} onChanged={changed} />}
      {!folder && <FolderAccessAdvanced view={view} onChanged={changed} />}
    </>
  );
}
