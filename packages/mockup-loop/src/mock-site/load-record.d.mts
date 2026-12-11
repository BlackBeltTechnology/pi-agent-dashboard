// Types for load-record.mjs (plain-JS module; see change: mock-site-load-budget, move-mock-load-record-to-cache).
import type { LoadBudget } from "./options.mjs";
export interface LoadDocument { doc: string; requests: number; ms: number; pass: boolean }
export interface LoadRecord { budget: LoadBudget; documents: LoadDocument[]; pass: boolean; at: string; hash: string; files: string[] }
export declare function hashMockDir(dir: string): { hash: string; files: string[] };
export declare function loadDir(root: string): string;
export declare function loadRecordPath(root: string, id: string): string;
export declare function writeLoadRecord(root: string, id: string, mockDir: string, r: { budget: LoadBudget; documents: LoadDocument[]; pass: boolean }): LoadRecord;
export declare function loadRecordProblem(root: string, id: string, mockDir: string): string | null;
