/** What a submodule returns. An error is a result, never a throw. */
export interface ToolResult {
  content: { type: "text"; text: string }[];
  details: Record<string, unknown>;
  isError?: boolean;
}

export const textResult = (text: string, details: Record<string, unknown> = {}): ToolResult => ({ content: [{ type: "text", text }], details });

export const errorResult = (text: string, details: Record<string, unknown> = {}): ToolResult => ({ ...textResult(text, details), isError: true });
