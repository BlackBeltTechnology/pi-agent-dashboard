/**
 * Composer fixtures typed from shared `ModelInfo` / `CommandInfo`. Invented models and commands.
 * See change: add-welcome-tutorial (task 5.3).
 */
import type { CommandInfo, ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";

export interface ComposerFixture {
  /** Draft text in the box. */
  draft: string;
  sessionStatus: "idle" | "streaming";
  model: string;
  thinkingLevel: string;
  models: ModelInfo[];
  commands: CommandInfo[];
  contextUsage?: { tokens: number | null; contextWindow?: number };
}

const MODELS: ModelInfo[] = [
  { provider: "anthropic", id: "claude-sonnet-4", name: "Claude Sonnet 4", reasoning: true, vision: true, contextWindow: 200_000 },
  { provider: "anthropic", id: "claude-opus-4", name: "Claude Opus 4", reasoning: true, vision: true, contextWindow: 200_000 },
  { provider: "openai", id: "gpt-5", name: "GPT-5", reasoning: true, vision: true, contextWindow: 400_000 },
];

const COMMANDS: CommandInfo[] = [
  { name: "compact", description: "Summarise the conversation to free context", source: "builtin" },
  { name: "skill:review-code", description: "Review the working tree against the rubric", source: "skill" },
  { name: "opsx-apply", description: "Implement the tasks of an OpenSpec change", source: "prompt" },
];

export const COMPOSER_FIXTURES = {
  /** Ready for a prompt. */
  idle: {
    draft: "Add a coupon field to the checkout form",
    sessionStatus: "idle",
    model: "anthropic/claude-sonnet-4",
    thinkingLevel: "medium",
    models: MODELS,
    commands: COMMANDS,
    contextUsage: { tokens: 61_000, contextWindow: 200_000 },
  },
  /** Agent running: send becomes steer / stop. */
  streaming: {
    draft: "",
    sessionStatus: "streaming",
    model: "anthropic/claude-sonnet-4",
    thinkingLevel: "medium",
    models: MODELS,
    commands: COMMANDS,
    contextUsage: { tokens: 61_000, contextWindow: 200_000 },
  },
} satisfies Record<string, ComposerFixture>;
