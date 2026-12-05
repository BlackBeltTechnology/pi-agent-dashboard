// Ambient declarations for pi runtime packages.
// The actual types are provided by whichever host loads this extension.
// tsconfig paths handles resolution when one of the packages is installed;
// these declarations serve as fallback when neither is available (e.g. CI, dev without pi).
declare module "@earendil-works/pi-coding-agent" {
  export interface ModelRegistry {
    getAvailable(): Array<{ provider: string; id: string }>;
    refresh(): void;
  }

  export interface EventBus {
    on(event: string, handler: (...args: any[]) => any): void;
    off(event: string, handler: (...args: any[]) => any): void;
    emit(event: string, ...args: any[]): void;
  }

  export interface ExtensionAPI {
    on(event: string, handler: (...args: any[]) => any): void;
    getCommands(): any[];
    sendMessage<T = unknown>(
      message: { customType: string; content: string; display: boolean; details?: T },
      options?: { triggerTurn?: boolean; deliverAs?: "steer" | "followUp" | "nextTurn" },
    ): void;
    sendUserMessage(message: string | any[]): void;
    setSessionName(name: string): void;
    getSessionName(): string | undefined;
    registerCommand(name: string, options: { description?: string; handler: (args: string, ctx: any) => Promise<void> }): void;
    registerTool(tool: any): void;
    registerProvider(name: string, config: any): void;
    unregisterProvider(name: string): void;
    /** Append a durable custom entry to the session record (not sent to the LLM). */
    appendEntry<T = unknown>(customType: string, data?: T): void;
    /** pi's `ExecResult` (dist/core/exec.d.ts): the exit status is `code`. */
    exec(
      command: string,
      args: string[],
      options?: { timeout?: number; signal?: AbortSignal },
    ): Promise<{ stdout: string; stderr: string; code: number; killed: boolean; truncated: boolean }>;
    /** Registered tools (throws while extensions are still loading). */
    getAllTools(): Array<{ name: string; sourceInfo?: { path?: string; source?: string } }>;
    events: EventBus;
  }

  /** Output truncation helpers (dist/core/tools/truncate.d.ts), used by the `browser` tool. */
  export const DEFAULT_MAX_BYTES: number;
  export const DEFAULT_MAX_LINES: number;
  export function formatSize(bytes: number): string;
  export function truncateHead(
    content: string,
    options?: { maxLines?: number; maxBytes?: number },
  ): { content: string; truncated: boolean; totalLines: number; totalBytes: number; outputLines: number; outputBytes: number };
}

declare module "@earendil-works/pi-ai" {
  export function StringEnum<T extends readonly string[]>(values: T, schema?: Record<string, unknown>): any;
  /** pi 1.5 tool-argument validation (pi-schema, coerce). Throws `Validation failed for tool "<name>":…`. */
  export function validateToolArguments(tool: { name: string; parameters: unknown }, toolCall: { name: string; arguments: unknown }): any;
}
