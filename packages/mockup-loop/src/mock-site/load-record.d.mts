// Types for load-record.mjs (plain-JS module; see change: mock-site-load-budget).
import type { LoadBudget } from "./options.mjs";
export interface LoadDocument { doc: string; requests: number; ms: number; pass: boolean }
export interface LoadRecord { budget: LoadBudget; documents: LoadDocument[]; pass: boolean; at: string; hash: string; files: string[] }
export declare function hashMockDir(dir: string): { hash: string; files: string[] };
export declare function writeLoadRecord(dir: string, r: { budget: LoadBudget; documents: LoadDocument[]; pass: boolean }): LoadRecord;
export declare function loadRecordProblem(dir: string): string | null;
