/**
 * Page id → page component (kept apart from the pure `registry.ts`). Each page is the old
 * `SettingsPanel` content for its concern, moved unchanged; later tasks redesign them in place.
 * See change: redesign-settings-ux-and-onboarding (task 8.2).
 */
import type { ComponentType } from "react";
import { AddOnsPage } from "./AddOnsPage.js";
import { AgentInstructionsPage } from "./AgentInstructionsPage.js";
import { AppearancePage } from "./AppearancePage.js";
import { ChatPage } from "./ChatPage.js";
import { DefaultModelPage } from "./DefaultModelPage.js";
import { DeveloperPage } from "./DeveloperPage.js";
import { DevicesPage } from "./DevicesPage.js";
import { FolderAccessPage } from "./FolderAccessPage.js";
import { LibraryPage } from "./LibraryPage.js";
import { ModelProxyPage } from "./ModelProxyPage.js";
import { OpenSpecPage } from "./OpenSpecPage.js";
import { OtherDashboardsPage } from "./OtherDashboardsPage.js";
import { PiPage } from "./PiPage.js";
import { ProvidersPage } from "./ProvidersPage.js";
import { RemoteAccessPage } from "./RemoteAccessPage.js";
import type { SettingsPageId } from "./registry.js";
import { SecretsPage } from "./SecretsPage.js";
import { SecurityOverviewPage } from "./SecurityOverviewPage.js";
import { ServerPage } from "./ServerPage.js";
import { ServicesPage } from "./ServicesPage.js";
import { SessionCardsPage } from "./SessionCardsPage.js";
import { SessionsPage } from "./SessionsPage.js";

export const SETTINGS_PAGE_COMPONENTS: Record<SettingsPageId, ComponentType> = {
  providers: ProvidersPage,
  "default-model": DefaultModelPage,
  "model-proxy": ModelProxyPage,
  "add-ons": AddOnsPage,
  library: LibraryPage,
  services: ServicesPage,
  openspec: OpenSpecPage,
  appearance: AppearancePage,
  chat: ChatPage,
  "session-cards": SessionCardsPage,
  sessions: SessionsPage,
  "agent-instructions": AgentInstructionsPage,
  "security-overview": SecurityOverviewPage,
  "remote-access": RemoteAccessPage,
  devices: DevicesPage,
  "folder-access": FolderAccessPage,
  secrets: SecretsPage,
  pi: PiPage,
  server: ServerPage,
  "other-dashboards": OtherDashboardsPage,
  developer: DeveloperPage,
};
