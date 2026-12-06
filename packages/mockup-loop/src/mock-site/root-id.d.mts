// Types for root-id.mjs (see change: harden-mock-site-lifecycle).
export interface SiteProof { pid: number; port: number; startedAt: number; base: string; lan: boolean }
export declare const GENERATED_ROOT_DIR: string;
export declare function rootIdOf(root: string): string;
export declare function cacheDirOf(root: string): string;
export declare function pidAlive(pid: number): boolean;
export declare function readProofs(root: string): SiteProof[];
export declare function removeProof(root: string, port: number): void;
