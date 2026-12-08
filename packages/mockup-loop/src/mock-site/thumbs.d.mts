// Types for thumbs.mjs (plain-JS module; see change: redesign-settings-ux-and-onboarding).
export declare const thumbDir: (root: string) => string;
export declare const thumbName: (spec: string, theme: string) => string;
export declare function depsFromUrls(urls: string[], o: { base: string; root: string }): string[];
export declare function resolveThumbFile(dir: string, rawTail: string, io?: { lstat?: (p: string) => { isFile(): boolean } | null }): string | null;
type Io = { lstat?: (p: string) => { isFile(): boolean } | null; createReadStream?: (p: string) => import("node:stream").Readable };
export declare function thumbFileHandler(dirOf: () => string, io?: Io): (req: { url?: string }, res: any) => unknown;
export declare function createThumbIndex(o: { dir: string; themes: string[]; stat?: (p: string) => { mtimeMs: number } | null }): {
  get(id: string, widths?: Record<string, number>): Record<string, Record<string, { w: number; h: number; url: string }>>;
  invalidate(): void;
};
export declare function makeThumbs(o: { id: string; url: string; root: string; browser: any; sectionMs?: number }): Promise<string[]>;
