// Types for aliases.mjs (plain-JS module; see change: redesign-settings-ux-and-onboarding).
export declare function parseJsonc(text: string): any;
export declare function tsPathAliases(dir: string): { find: string | RegExp; replacement: string }[];
export declare function discoverWorkspaces(root: string): { name: string; dir: string }[];
export declare const workspaceOf: (pkgs: { name: string; dir: string }[], id: string) => { name: string; dir: string } | null;
export declare function workspaceFallback(pkgs: { name: string; dir: string }[], id: string): string | null;
