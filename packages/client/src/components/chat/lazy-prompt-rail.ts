import { lazy } from "react";

/**
 * The prompt rail as its own chunk: it appears only beside a chat with two or
 * more prompts, so it stays off the entry chunk (`mdi-chunk-size.test.ts` cap).
 * Tests map it eager (`test-support/eager-lazy-dialogs.ts`).
 * See change: add-chat-prompt-rail.
 */
export const LazyPromptRail = lazy(() => import("./PromptRail.js").then((m) => ({ default: m.PromptRail })));
