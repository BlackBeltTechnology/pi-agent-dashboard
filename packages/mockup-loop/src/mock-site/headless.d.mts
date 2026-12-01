// Types for headless.mjs (plain-JS module; see change: add-mock-site-exact-env).
export interface Health { completed: number; failed: number; errors?: string[]; loopMs?: number[] }
type Open = (url: string) => Promise<{ health: Health; close: () => Promise<void> }>;
/** What the site shows for `#<id>` (shown section id, Locate problems, runnable pane specs). */
export interface MockPage { checked: string | null; problems: string[]; panes: string[] }
type Inspect = (url: string, id: string) => Promise<MockPage>;
export declare const DEFAULT_LOOPS: number;
export declare function videoPath(root: string, spec: string, out?: string): string;
export declare function main(kind: "check" | "video", argv: string[], cwd?: string, deps?: { open?: Open; inspect?: Inspect }): Promise<{ code: number; out: string }>;
