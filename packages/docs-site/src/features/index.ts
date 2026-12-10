/** Wave-2 registry fragments, concatenated in this order. See change: add-public-docs-animated-tutorials. */
import type { FeatureNode } from "../docs-registry.ts";
import { FEATURES as accessDesktop } from "./access-desktop.ts";
import { FEATURES as automationKnowledge } from "./automation-knowledge.ts";
import { FEATURES as extensionsOpenspec } from "./extensions-openspec.ts";
import { FEATURES as extrasPlugins } from "./extras-plugins.ts";
import { FEATURES as modelsSettings } from "./models-settings.ts";
import { FEATURES as sessionsChat } from "./sessions-chat.ts";
import { FEATURES as workspaceGit } from "./workspace-git.ts";

export const WAVE2: FeatureNode[] = [
  ...sessionsChat,
  ...workspaceGit,
  ...automationKnowledge,
  ...modelsSettings,
  ...extensionsOpenspec,
  ...accessDesktop,
  ...extrasPlugins,
];
