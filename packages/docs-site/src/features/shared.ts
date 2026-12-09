/**
 * Building blocks shared by the registry and its feature fragments (src/features/*.ts).
 * Kept free of registry imports so fragments can import it without a cycle.
 * See change: add-public-docs-animated-tutorials.
 */
import type { Loc, Step } from "../docs-registry.ts";

export const FIXTURE_GIT = "/fixtures/sample-git";
export const FIXTURE_BOARD = "/fixtures/openspec-board";

/** Route into a folder sub-page of a fixture folder, e.g. `folder("openspec")`. */
export const folder = (sub: string, cwd: string = FIXTURE_GIT): string => `{folder:${cwd}:${sub}}`;

export const HEADER: Loc = { testid: "header-app-bar" };
export const CARD: Loc = { testid: "session-card-desktop" };
export const openFirstSession: Step[] = [{ click: CARD }];
