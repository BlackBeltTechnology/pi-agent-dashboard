/**
 * The shell's route-derived content region (design D1, option C).
 *
 * WHY THIS COMPONENT EXISTS. A route-backed overlay renders the launching
 * surface beneath it from a FROZEN path, via a nested wouter `<Router>`. That
 * only works if the branch selection re-derives *inside* that Router. While
 * every `useRoute` call lived in `App`'s body the selection was already fixed
 * against the live (overlay) URL before the subtree was handed down, so a
 * frozen Router underneath could not change it — the underlay fell through to
 * `LandingPage` no matter what the background was.
 *
 * So the route derivations move here, and `App` keeps the state and handlers,
 * passing them as `renderX` callbacks parameterised by the resolved route
 * params. `App` renders this once live; a `RouteBackedOverlay` renders the SAME
 * element again as its `backgroundContent`, where these hooks resolve against
 * the frozen location instead.
 *
 * `variant` exists because the desktop and mobile chains are NOT the same
 * chain: mobile carries `/session/:id/diff` as its own branch and desktop
 * reaches diff through `selectedId`, desktop guards several branches with
 * `!selectedId` and mobile does not, and desktop renders the folder editor from
 * a separate block above this region. That divergence is pre-existing and this
 * component reproduces it exactly rather than unifying it — unifying is a
 * behaviour change and does not belong in this refactor.
 *
 * Overlay surfaces (`/settings`, `/tunnel-setup`, plugin claims) are
 * deliberately NOT owned here; they render in the overlay layer above.
 *
 * See change: add-route-backed-overlay-dialogs.
 */
import type { ReactNode } from "react";
import { Redirect, useRoute, useSearchParams } from "wouter";
import { buildFolderSettingsUrl } from "../../lib/nav/route-builders.js";
import { useArchiveRoute } from "../../lib/nav/useArchiveRoute.js";
import { decodeFolderPath } from "../../lib/util/folder-encoding.js";
import { SessionResolving } from "../session/SessionNotFound.js";

/** Folder-settings pages the shell will honour; anything else falls back. */
const VALID_FOLDER_SETTINGS_PAGES = [
  "add-ons",
  "library",
  "session-cards",
  "agent-instructions",
  "folder-access",
  "addon",
  "instructions",
  "cards",
  "skills",
  "agents",
  "extensions",
  "prompts",
  "themes",
] as const;

// Not exported: only this module names it, and an unused export trips the
// knip ratchet. `ShellContentRenderers` still carries it structurally.
type FolderSettingsPage = (typeof VALID_FOLDER_SETTINGS_PAGES)[number];

export interface ShellContentRenderers {
  renderOpenSpecBoard: (cwd: string) => ReactNode;
  /** `deepLink` carries `:entry[/:artifact]` when the URL names one. */
  renderArchive: (cwd: string, deepLink?: { entry: string; artifact?: string }) => ReactNode;
  renderSpecs: (cwd: string) => ReactNode;
  renderDiff: (sessionId: string) => ReactNode;
  renderPiResourceFile: (path: string, title: string) => ReactNode;
  renderPiResourcesRedirect: (cwd: string) => ReactNode;
  renderFolderSettings: (cwd: string, page: FolderSettingsPage, sub: string | null) => ReactNode;
  renderOpenSpecPreview: (cwd: string, changeName: string, artifactId: string) => ReactNode;
  renderFilePreview: (cwd: string, path: string) => ReactNode;
  renderUrlPreview: (url: string) => ReactNode;
  renderFolderEditor: (cwd: string) => ReactNode;
  renderFolderHome: (cwd: string) => ReactNode;
  /** Session chat, or `null` when the id is not a known session. */
  /** `frozen` is true when this tree is a route-backed overlay UNDERLAY, so
   *  the renderer must not consult live route matches. */
  renderSession: (sessionId: string, frozen: boolean) => ReactNode;
  renderLanding: (frozen?: boolean) => ReactNode;
  /** The not-found / ambiguous state of an unresolved `/session/:id` URL.
   *  See change: add-session-ui-deep-links-for-agents. */
  renderSessionNotFound?: (info: { id: string; candidates?: string[]; lookupFailed?: boolean; onRetry: () => void }) => ReactNode;
}

/**
 * The resolved state of the live `/session/:id[/diff|/editor]` route, computed
 * by App's `useSessionRouteResolution`. `ok` carries the canonical held id;
 * every other status replaces the session surface. Ignored by a frozen underlay.
 */
export interface SessionRouteView {
  status: "none" | "pending" | "ok" | "ambiguous" | "notFound" | "vanished";
  canonicalId?: string;
  candidates?: string[];
  lookupFailed?: boolean;
  onRetry: () => void;
}

interface Props extends ShellContentRenderers {
  variant: "desktop" | "mobile";
  /**
   * True when this tree is the pinned UNDERLAY of a route-backed overlay.
   *
   * The underlay re-derives its branch from a FROZEN router, but any renderer
   * that still reads a live `useRoute` result would answer for the overlay's
   * URL instead. `renderSessionDetail` keeps such a chain (desktop reaches
   * /session/:id/diff and the pi-resources redirect through it), so it has to
   * be told to skip it. See change: add-route-backed-overlay-dialogs.
   */
  frozen?: boolean;
  /** Live-route resolution of the session id (see `SessionRouteView`). */
  sessionRoute?: SessionRouteView;
}

/**
 * Not-found / resolving replacement for a session surface whose route id is not
 * (yet) resolved. `null` when the route is resolved (`ok` / `none`).
 */
function renderGatedSession(
  gate: SessionRouteView,
  id: string,
  render: Pick<ShellContentRenderers, "renderSessionNotFound">,
): ReactNode {
  if (gate.status === "ok" || gate.status === "none") return null;
  if (gate.status === "notFound" || gate.status === "ambiguous") {
    return (
      <>
        {render.renderSessionNotFound?.({
          id,
          candidates: gate.candidates,
          lookupFailed: gate.lookupFailed,
          onRetry: gate.onRetry,
        }) ?? null}
      </>
    );
  }
  return <SessionResolving />;
}

/**
 * Resolves the shell's content branch from the AMBIENT wouter location — live
 * in the normal tree, frozen when rendered as a `RouteBackedOverlay` underlay.
 */
export function ShellContent({ variant, frozen = false, sessionRoute, ...render }: Props) {
  const [openspecPreviewMatch, openspecPreviewParams] = useRoute(
    "/folder/:encodedCwd/openspec/:changeName/:artifactId",
  );
  const [openspecBoardMatch, openspecBoardParams] = useRoute("/folder/:encodedCwd/openspec");
  const archiveRoute = useArchiveRoute();
  const [specsMatch, specsParams] = useRoute("/folder/:encodedCwd/openspec/specs");
  const [piResourcesMatch, piResourcesParams] = useRoute("/folder/:encodedCwd/pi-resources");
  const [folderSettingsMatch, folderSettingsParams] = useRoute<{ encodedCwd: string; page?: string; sub?: string }>("/folder/:encodedCwd/settings/:page?/:sub?");
  const [fileViewMatch, fileViewParams] = useRoute("/folder/:encodedCwd/view");
  const [urlViewMatch] = useRoute("/pi-view");
  const [piResourceFileMatch] = useRoute("/pi-resource");
  const [diffMatch, diffParams] = useRoute("/session/:id/diff");
  const [editorMatch, editorParams] = useRoute("/session/:id/editor");
  const [sessionMatch, sessionParams] = useRoute("/session/:id");
  const [folderHomeMatch, folderHomeParams] = useRoute("/folder/:encodedCwd");
  const [folderEditorMatch, folderEditorParams] = useRoute("/folder/:encodedCwd/editor");
  const [search] = useSearchParams();

  const urlViewUrl = urlViewMatch ? search.get("url") : null;
  const fileViewPath = fileViewMatch ? search.get("path") : null;
  const fileViewCwd = fileViewMatch && fileViewParams ? decodeFolderPath(fileViewParams.encodedCwd) : null;
  const piResourceFilePath = piResourceFileMatch ? search.get("path") : null;
  const piResourceFileTitle = search.get("title") ?? "";
  const openspecPreviewCwd =
    openspecPreviewMatch && openspecPreviewParams ? decodeFolderPath(openspecPreviewParams.encodedCwd) : null;
  const openspecBoardCwd =
    openspecBoardMatch && openspecBoardParams ? decodeFolderPath(openspecBoardParams.encodedCwd) : null;
  const specsCwd = specsMatch && specsParams ? decodeFolderPath(specsParams.encodedCwd) : null;
  const piResourcesCwd = piResourcesMatch && piResourcesParams ? decodeFolderPath(piResourcesParams.encodedCwd) : null;
  const folderSettingsCwd =
    folderSettingsMatch && folderSettingsParams ? decodeFolderPath(folderSettingsParams.encodedCwd) : null;
  const folderHomeCwd = folderHomeMatch ? decodeFolderPath(folderHomeParams?.encodedCwd ?? "") : null;
  const folderEditorCwd = folderEditorMatch ? decodeFolderPath(folderEditorParams?.encodedCwd ?? "") : null;

  const folderSettingsPageRaw = folderSettingsMatch ? folderSettingsParams?.page : undefined;
  const folderSettingsPage: FolderSettingsPage =
    folderSettingsPageRaw && (VALID_FOLDER_SETTINGS_PAGES as readonly string[]).includes(folderSettingsPageRaw)
      ? (folderSettingsPageRaw as FolderSettingsPage)
      : "add-ons";

  // `selectedId` mirrors App's derivation: the diff and editor routes are
  // session surfaces too, so they select the same session.
  const selectedId =
    (sessionMatch ? sessionParams?.id : undefined) ??
    (diffMatch ? diffParams?.id : undefined) ??
    (editorMatch ? editorParams?.id : undefined);

  // Desktop guards a run of branches with `!selectedId`; mobile does not.
  const free = variant === "mobile" || !selectedId;

  // Session surfaces: the resolved route replaces the raw id. A frozen underlay
  // keeps the raw id (its URL was canonicalized before the overlay opened).
  const gate = !frozen && sessionRoute && selectedId ? sessionRoute : null;
  const sessionId = gate?.status === "ok" && gate.canonicalId ? gate.canonicalId : selectedId;

  if (openspecBoardMatch && openspecBoardCwd) return <>{render.renderOpenSpecBoard(openspecBoardCwd)}</>;
  if (archiveRoute)
    return <>{render.renderArchive(archiveRoute.cwd, archiveRoute.entry ? { entry: archiveRoute.entry, artifact: archiveRoute.artifact } : undefined)}</>;
  if (specsMatch && specsCwd) return <>{render.renderSpecs(specsCwd)}</>;
  // Desktop reaches diff through `selectedId` -> session chat, so it has no
  // diff branch of its own here.
  const gated = gate && renderGatedSession(gate, selectedId as string, render);
  if (gated) return gated;
  if (variant === "mobile" && diffMatch && diffParams?.id) return <>{render.renderDiff(sessionId ?? diffParams.id)}</>;
  if (piResourceFileMatch && piResourceFilePath)
    return <>{render.renderPiResourceFile(piResourceFilePath, piResourceFileTitle)}</>;
  if (piResourcesMatch && piResourcesCwd && free) return <>{render.renderPiResourcesRedirect(piResourcesCwd)}</>;
  // Legacy `packages` page id → `add-ons` (replace). See change: addons-hub-declutter.
  if (folderSettingsMatch && folderSettingsCwd && free && folderSettingsPageRaw === "packages")
    return <Redirect to={buildFolderSettingsUrl(folderSettingsCwd, "add-ons")} replace />;
  if (folderSettingsMatch && folderSettingsCwd && free)
    return <>{render.renderFolderSettings(folderSettingsCwd, folderSettingsPage, folderSettingsMatch ? folderSettingsParams?.sub ?? null : null)}</>;
  if (openspecPreviewMatch && openspecPreviewCwd && openspecPreviewParams && openspecPreviewParams.changeName !== "archive" && free)
    return (
      <>
        {render.renderOpenSpecPreview(
          openspecPreviewCwd,
          decodeURIComponent(openspecPreviewParams.changeName),
          decodeURIComponent(openspecPreviewParams.artifactId),
        )}
      </>
    );
  if (fileViewMatch && fileViewCwd && fileViewPath && free)
    return <>{render.renderFilePreview(fileViewCwd, fileViewPath)}</>;
  if (urlViewMatch && urlViewUrl && free) return <>{render.renderUrlPreview(urlViewUrl)}</>;
  // Desktop renders the folder editor from its own block above this region.
  if (variant === "mobile" && folderEditorCwd) return <>{render.renderFolderEditor(folderEditorCwd)}</>;
  if (folderHomeCwd && free) return <>{render.renderFolderHome(folderHomeCwd)}</>;

  const session = sessionId ? render.renderSession(sessionId, frozen) : null;
  return <>{session ?? render.renderLanding(frozen)}</>;
}
