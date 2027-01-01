/**
 * Capture target types shared by the docs registry and the welcome tutorial's shot manifest
 * (`packages/welcome/capture/shots.manifest.ts`). A leaf module (no imports) so the manifest can
 * type-import it without pulling the registry's plain-node `.ts` import specifiers into the root typecheck.
 *
 * See change: add-end-user-docs; add-public-docs-animated-tutorials; add-welcome-tutorial.
 */

export type ViewportId = "desktop" | "mobile";
export type ThemeId = "dark" | "light";

export type Loc =
  | { testid: string }
  /** Escape hatch for surfaces without a testid (e.g. xterm). Playwright selector syntax. */
  | { css: string }
  | { text: string; regex?: boolean; within?: string }
  /** First visible wins. */
  | { anyOf: Loc[] };

export type Step =
  /** Route; placeholders `{fixtureGit}`, `{fixtureBoard}`, `{folder:<abs>:<sub>}`. */
  | { goto: string }
  | { click: Loc }
  | { fill: Loc; text: string }
  /** Focus + keyboard.type (e.g. xterm). */
  | { type: Loc; text: string }
  | { press: string }
  /** Optional `timeout` (ms) for slow transitions such as a session spawn; default 8 s. */
  | { waitFor: Loc; timeout?: number }
  /** Element text matches `pattern` (regex source). */
  | { waitForText: Loc; pattern: string }
  /** Click `open` only when `ensureOpen` is not visible — never a blind toggle. */
  | { ensureOpen: Loc; open: Loc }
  | { scrollIntoView: Loc }
  /** Fixed settle delay in ms for paint after an interaction. */
  | { settle: number }
  /** Idempotent: write a fixed marker into a tracked fixture file. */
  | { dirty: string };

/**
 * Seed state a harness boots into (design D3). `default` = today's 5 sessions;
 * `first-run*` start empty; `plugin:<id>` carries boot-time env for one plugin.
 */
export type SeedProfile = "default" | "first-run" | "first-run-project" | `plugin:${string}`;

/** One captioned step of a walk (design D2): record `target`, then run `do`. */
interface WalkStep {
  /** End-user caption; non-empty. Also rendered as a real `<li>`. */
  caption: string;
  /** The element the pointer moves to / the ring marks. */
  target: Loc;
  /** Interactions that perform the step; may be empty for an observation step. */
  do: Step[];
}

/** Animated walkthrough declared on a `view` target (design D2). */
interface Walk {
  /** Harness profile; default `default`. */
  seed?: SeedProfile;
  steps: WalkStep[];
  /** Caption of the final outcome frame; required. */
  outcome: string;
}

export interface ShotTarget {
  /** Unique across the registry; output filename stem. */
  name: string;
  kind: "view" | "component" | "dialog";
  /** Page the target lives on (navigated first). */
  route: string;
  /** Required for component | dialog. */
  testid?: string;
  /** Required positive readiness — a dead route renders the empty shell. */
  ready: Loc;
  setup?: Step[];
  /** Required for dialog; runs after setup. */
  openVia?: Step[];
  /**
   * Best-effort steps run after a successful record, to undo server state the target created (e.g. close
   * a dialog that holds a pending server request, so its modal does not cover the boot's later targets).
   * A failing cleanup never fails the target. See change: add-client-environment-detection.
   */
  cleanup?: Step[];
  /** Default: both. */
  viewports?: ViewportId[];
  /** Animated walk; `view` targets only. See change: add-public-docs-animated-tutorials. */
  walk?: Walk;
  /** Harness profile for a still target (a walk's own `seed` wins); default `default`. */
  seed?: SeedProfile;
  /** Inventory ids this target covers (routes, dialogs, settings, plugin pages, commands). */
  covers?: string[];
  /** Package directory name of the plugin that owns the surface (`flows-plugin`, never bare `flows`). */
  plugin?: string;
  /** Stubbed requests for state the harness cannot have (e.g. a running OBS); same tokens as `still.mock`. */
  mock?: StillMock[];
  /** Canvas test ids safe to record as a `data:` image; every other canvas becomes a placeholder. */
  safeCanvases?: string[];
  /**
   * WebP still (light + dark) instead of HTML frames: the welcome tutorial's shot set
   * (`capture --set welcome`, `packages/welcome/capture/shots.manifest.ts`; never in `REGISTRY`).
   * `crop` = element screenshot instead of the viewport; `mock` = stubbed requests (`$now` / `$now+<ms>` string
   * values become the fixture clock). See change: add-welcome-tutorial.
   */
  still?: { crop?: Loc; mock?: StillMock[] };
}

/** A stubbed request of a target: `url` is a glob over the full request URL, `json` the 200 body. */
export interface StillMock {
  url: string;
  json: unknown;
}
