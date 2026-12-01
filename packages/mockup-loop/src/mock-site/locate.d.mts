// Types for locate.mjs (plain-JS module; see change: add-mock-locate-frame).
/** Any mock shape: `frames[].phone`, `locate.script[]`, `locate.phone.script[]` are read. */
export declare function locateProblems(mock: { frames?: readonly object[]; locate?: object }): string[];
