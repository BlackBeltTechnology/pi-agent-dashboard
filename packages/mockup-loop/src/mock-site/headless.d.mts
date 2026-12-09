// Types for headless.mjs (plain-JS module; see change: add-mock-site-exact-env).
export interface Health { completed: number; failed: number; errors?: string[]; loopMs?: number[] }
type Open = (url: string) => Promise<{ health: Health; close: () => Promise<void> }>;
/** What the site shows for `#<id>` (shown section id, Locate problems, runnable pane specs). */
export interface MockPage { checked: string | null; problems: string[]; panes: string[] }
type Inspect = (url: string, id: string) => Promise<MockPage>;
export declare const DEFAULT_LOOPS: number;
export declare function videoPath(root: string, spec: string, out?: string): string;
export declare const THUMB_BUDGET_MS: number;
export declare function main(kind: "check" | "video" | "thumbs", argv: string[], cwd?: string, deps?: { open?: Open; inspect?: Inspect; thumbs?: (id: string) => Promise<string> }): Promise<{ code: number; out: string }>;
