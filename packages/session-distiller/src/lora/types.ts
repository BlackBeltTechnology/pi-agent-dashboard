/**
 * Types for the on-demand LoRA dataset export (change: add-lora-dataset-export-skill).
 * An example is ONE assistant turn (the target) plus its full prior context.
 */

export type LoraRole = "system" | "user" | "assistant" | "tool";

export interface LoraToolCall {
  id: string;
  name: string;
  arguments: unknown;
}

export interface LoraMessage {
  role: LoraRole;
  content: string;
  /** Assistant reasoning, capped. Rendered by the chat template when present. */
  thinking?: string;
  tool_calls?: LoraToolCall[];
  /** Set on `tool` messages: the call this result answers. */
  tool_call_id?: string;
  /** Set on `tool` messages: the tool name. */
  name?: string;
}

/** How the episode's terminal state was verified good. */
export type SuccessLabel = "recovery" | "user-confirmed" | "clean";

export interface ExampleMeta {
  episode: number;
  /** Index of the target turn within the (trimmed) episode. */
  turn: number;
  taskType: string;
  /** Tool names called by the target message. */
  tools: string[];
  label: SuccessLabel;
  score: number;
  /** Estimated tokens of the whole example (see `estimateTokens`). */
  tokens: number;
  model?: string;
}

export interface LoraExample {
  id: string;
  sessionId: string;
  project: string;
  messages: LoraMessage[];
  /** One flag per message; true = loss is computed on it (assistant target only). */
  loss_mask: boolean[];
  meta: ExampleMeta;
}

export type SplitName = "train" | "val" | "test";
