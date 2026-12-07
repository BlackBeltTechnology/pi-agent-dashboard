// Types for client-errors.mjs (see change: harden-mock-site-lifecycle).
export declare const CLIENT_ERROR_MAX_BYTES: number;
export declare function redactPaths(text: string): string;
export interface ClientError { at: number; kind: string; message: string; status?: number; retry: boolean; source: "client-reported" }
export declare function createClientErrors(): { ring: ClientError[]; submit(key: string, raw: Buffer | string, now?: number): void };
