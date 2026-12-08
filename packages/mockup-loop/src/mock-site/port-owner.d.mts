// Types for port-owner.mjs (see change: harden-mock-site-lifecycle).
export interface PortOwner { pid?: number; command?: string }
export type ExecText = (file: string, args: string[], timeoutMs: number) => Promise<string | null>;
export declare function execText(file: string, args: string[], timeoutMs?: number): Promise<string | null>;
export declare function findPortOwner(port: number, deps?: { platform?: string; exec?: ExecText }): Promise<PortOwner | null>;
export declare function describeOwner(o: PortOwner | null): string;
