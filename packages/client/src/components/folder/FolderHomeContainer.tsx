/**
 * Data-fetching shell for the folder home: owns the per-cwd hooks the
 * presentational `DirectoryHomeView` must not call itself (folder command list,
 * model catalogue), so any cwd — including a frozen overlay underlay — gets its
 * own data without App having to hold hooks per folder.
 *
 * Marker gate: when the directory holds a valid `.pi/home.json`, the marker page
 * (`HomeFrame`) replaces the centered prompt. Fails open: no marker, an invalid
 * marker, a failed read, or an entry that cannot be loaded all render today's
 * `DirectoryHomeView` unchanged. The pane stays blank (not the prompt) only while
 * the first marker read is in flight, so the prompt never flashes before a marker page.
 *
 * See changes: redesign-directory-home-split, add-welcome-tutorial.
 */
import { useCallback, useState } from "react";
import { useFolderCommands } from "../../hooks/useFolderCommands.js";
import { invalidateFolderHome, useFolderHome } from "../../hooks/useFolderHome.js";
import { useModelCatalogue } from "../../hooks/useModelCatalogue.js";
import { DirectoryHomeView, type DirectoryHomeViewProps } from "./DirectoryHomeView.js";
import { HomeFrame } from "./HomeFrame.js";

export type FolderHomeContainerProps = Omit<DirectoryHomeViewProps, "commands" | "commandsOrigin" | "models"> & {
  /** Home-frame `openDialog {id:"pin"}` hook (App's add-folders dialog). */
  onOpenPinDialog?: () => void;
  /** Home-frame `openDialog {id:"pairing-qr"}` hook (App opens Settings › Remote access). */
  onOpenRemoteAccessDialog?: () => void;
  /** Dashboard-wide counts for the first-party `status` snapshot. */
  pinnedCount?: number;
  totalSessionCount?: number;
};

function DirectoryHomeContainer(props: DirectoryHomeViewProps) {
  const folder = useFolderCommands(props.cwd);
  const catalogue = useModelCatalogue({ seedFromCache: true });
  return (
    <DirectoryHomeView
      {...props}
      commands={folder.commands}
      commandsOrigin={folder.origin}
      models={catalogue.models}
    />
  );
}

export function FolderHomeContainer({
  onOpenPinDialog,
  onOpenRemoteAccessDialog,
  pinnedCount = 0,
  totalSessionCount = 0,
  ...viewProps
}: FolderHomeContainerProps) {
  const { cwd, onSpawnSession } = viewProps;
  const home = useFolderHome(cwd);
  // The cwd whose marker entry failed to load: that folder falls back to the directory home.
  const [failedCwd, setFailedCwd] = useState<string | null>(null);
  const onLoadFailed = useCallback(() => {
    invalidateFolderHome(cwd);
    setFailedCwd(cwd);
  }, [cwd]);

  if (home === null) return <div className="flex-1" data-testid="folder-home-loading" />;
  if (home.state === "ok" && failedCwd !== cwd) {
    return (
      <HomeFrame
        cwd={cwd}
        dirId={home.dirId}
        marker={home.marker}
        firstParty={home.firstParty}
        onSpawnSession={onSpawnSession}
        onOpenPinDialog={onOpenPinDialog}
        onOpenRemoteAccessDialog={onOpenRemoteAccessDialog}
        statusInputs={{ pinnedCount, sessionCount: totalSessionCount }}
        onLoadFailed={onLoadFailed}
      />
    );
  }
  return <DirectoryHomeContainer {...viewProps} />;
}
