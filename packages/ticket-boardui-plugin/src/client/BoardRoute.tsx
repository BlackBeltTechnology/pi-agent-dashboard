/** `/folder/:encodedCwd/tickets/*?`: the board, or a notice when it is switched off for the folder (design D7). */
import { SettingsNotice, usePluginSectionVisibility, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { EmbeddedApp } from "@blackbelt-technology/dashboard-plugin-runtime/embedded-app";
import { decodeFolderPath, folderRouteHref } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import { mdiCardsOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useLocation } from "wouter";
import { BoardSkeleton, ticketBoardApp } from "./BoardApp.js";
import { SMALL_BUTTON } from "./parts.js";

function BoardOff({ cwd, onBack }: { cwd: string; onBack: () => void }) {
  const t = useT();
  const [, navigate] = useLocation();
  return (
    <div className="flex h-full flex-col" data-testid="ticket-board-off-page">
      <div className="flex items-center gap-2 border-b border-[var(--border-primary)] px-4 py-2.5 text-[13px]">
        <button type="button" onClick={onBack} className="focus-ring min-h-[44px] rounded px-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:min-h-0">
          ← {t("back", undefined, "Back")}
        </button>
        <span className="truncate text-[var(--text-secondary)]">{cwd.split(/[\\/]/).filter(Boolean).at(-1)} ›</span>
        <span className="font-semibold text-[var(--text-primary)]">{t("tickets", undefined, "Tickets")}</span>
      </div>
      <div className="p-6">
        <div className="mx-auto max-w-[560px]">
          <SettingsNotice tone="info" testId="ticket-board-off">
            <p className="m-0 font-semibold">{t("offTitle", undefined, "The ticket board is off for this folder")}</p>
            <p className="m-0">{t("offHint", undefined, "It was hidden in Directory Settings › Session cards (Tickets pill). Set it to Show or Global to bring it back.")}</p>
            <button type="button" data-testid="ticket-board-off-settings" onClick={() => navigate(folderRouteHref(cwd, "settings/cards"))} className={`${SMALL_BUTTON} mt-2`}>
              <Icon path={mdiCardsOutline} size={0.55} aria-hidden="true" />
              {t("offButton", undefined, "Open Session cards settings")}
            </button>
          </SettingsNotice>
        </div>
      </div>
    </div>
  );
}

export default function BoardRoute({ params, onBack }: { params: Record<string, string>; onBack: () => void }) {
  const folder = params.encodedCwd ?? "";
  const cwd = decodeFolderPath(folder) ?? "";
  const { visible, reason, ready } = usePluginSectionVisibility("pill", cwd);
  // Nothing is read before it is known whether the board is on.
  if (!ready) return <BoardSkeleton />;
  // Focus mode only tidies the sidebar; a bookmark still opens the board.
  if (!visible && reason !== "focus") return <BoardOff cwd={cwd} onBack={onBack} />;
  return <EmbeddedApp app={ticketBoardApp} basePath={`/folder/${folder}/tickets`} folderParam={folder} projectScope={{ type: "tix-tickets" }} onBack={onBack} />;
}
