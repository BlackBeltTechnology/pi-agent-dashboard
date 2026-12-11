/**
 * Model-roles specimen fixtures (welcome tutorial). The plugin config blob has the shape the roles bridge broadcasts
 * (`roles`, `presets`, `activePreset`, `models`, `builtinRoleNames`); the plugin keeps that type private, so
 * it is mirrored here. Model ids are invented examples. See change: add-welcome-tutorial (task 5.3).
 */
export interface RolesConfigFixture {
  roles: Record<string, string>;
  presets: Array<{ name: string; roles: Record<string, string> }>;
  activePreset: string | null;
  models: Array<{ provider: string; id: string; supportedThinkingLevels?: string[] }>;
  builtinRoleNames: string[];
}

const LEVELS = ["off", "minimal", "low", "medium", "high"];

const MODELS: RolesConfigFixture["models"] = [
  { provider: "anthropic", id: "claude-opus-4", supportedThinkingLevels: LEVELS },
  { provider: "anthropic", id: "claude-sonnet-4", supportedThinkingLevels: LEVELS },
  { provider: "anthropic", id: "claude-haiku-4", supportedThinkingLevels: ["off"] },
  { provider: "openai", id: "gpt-5", supportedThinkingLevels: LEVELS },
];

const BUILTIN = ["planning", "coding", "review", "research", "fast", "compact", "vision"];

export const ROLES_FIXTURES = {
  /** Every built-in role assigned; review on a different vendor than coding. */
  assigned: {
    roles: {
      planning: "anthropic/claude-opus-4:high",
      coding: "anthropic/claude-sonnet-4:medium",
      review: "openai/gpt-5:high",
      research: "openai/gpt-5",
      fast: "anthropic/claude-haiku-4",
      compact: "anthropic/claude-haiku-4",
      vision: "openai/gpt-5",
    },
    presets: [],
    activePreset: null,
    models: MODELS,
    builtinRoleNames: BUILTIN,
  },
  /** Starting point: only the two roles most sessions need are assigned. */
  partial: {
    roles: { planning: "anthropic/claude-opus-4:high", coding: "anthropic/claude-sonnet-4:medium" },
    presets: [],
    activePreset: null,
    models: MODELS,
    builtinRoleNames: BUILTIN,
  },
} satisfies Record<string, RolesConfigFixture>;
