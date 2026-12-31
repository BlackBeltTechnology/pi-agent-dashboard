/**
 * Shared harness for the side-thread (`/btw`) tests. Not a test file.
 *
 * Wires what App wires: the dock accordion, `useBtwSurface`, the real lane hooks feeding a real
 * `ComposerDock`, and (optionally) the real `CommandInput`, minus the WebSocket: `ctl.sent` collects
 * every browser → server message (`btw_command`), `ctl.prompts` every `onSend` of the main composer.
 * `ctl.setState` / `ctl.delta` stand in for the `btw_state` / `btw_delta` messages.
 *
 * See change: add-btw-side-thread.
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { BtwCommandBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { BtwStateSnapshot, BtwThreadView, BtwTurn } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import type { DashboardSession, ImageContent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, render } from "@testing-library/react";
import { useState } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { applyBtwDelta } from "../../../lib/chat/btw-state.js";
import { createInitialState } from "../../../lib/chat/event-reducer.js";
import { OpenSpecMapContext } from "../../../lib/openspec/OpenSpecMapContext.js";
import { ThemeProvider } from "../../settings/ThemeProvider.js";
import type { ToolContext } from "../../tool-renderers/types.js";
import { CommandInput } from "../CommandInput.js";
import { ComposerDock } from "../ComposerDock.js";
import { type DockLaneKey, useDockAccordion } from "../composer-dock-model.js";
import { useBtwSurface } from "../useBtwSurface.js";
import { useComposerDockLanes } from "../useComposerDockLanes.js";
import { makeSession } from "./dock-harness.js";

export const turn = (id: string, over: Partial<BtwTurn> = {}): BtwTurn => ({
  turnId: id,
  question: `Q-${id}`,
  answer: `A-${id}`,
  status: "done",
  model: "m",
  at: "2026-01-01T00:00:00.000Z",
  sentToMain: false,
  ...over,
});

export const thread = (turns: BtwTurn[], over: Partial<BtwThreadView> = {}): BtwThreadView => ({
  threadId: "th1",
  seed: { copiedAtEntryId: "e1", copiedUserTurns: 14, mainTurnInProgress: false, truncated: false, at: "2026-01-01T00:00:00.000Z" },
  turns,
  handoffs: [],
  ...over,
});

export const snap = (over: Partial<BtwStateSnapshot> = {}): BtwStateSnapshot => ({
  thread: null,
  inFlight: null,
  draft: null,
  busy: false,
  staleness: null,
  ...over,
});

export const inFlight = (turnId: string, over: Partial<NonNullable<BtwStateSnapshot["inFlight"]>> = {}) => ({
  turnId,
  kind: "turn" as const,
  question: `Q-${turnId}`,
  partial: "",
  seq: 0,
  startedAt: 0,
  ...over,
});

const btwSession = (over: Partial<DashboardSession> = {}): DashboardSession =>
  makeSession({ capabilities: { btw: 1 }, ...over });

export interface BtwCtl {
  sent: BtwCommandBrowserMessage[];
  /** `onSend` calls of the main composer (the `send_prompt` path). */
  prompts: string[];
  setState: (next: BtwStateSnapshot | undefined) => void;
  delta: (d: { turnId: string; seq: number; delta: string }) => void;
  /** Latest controlled composer images (only when `images` was passed to `renderBtw`). */
  images: ImageContent[];
  accordion: { current: { openLane: DockLaneKey | null; setOpenLane: (k: DockLaneKey | null) => void } | null };
}

export function makeCtl(): BtwCtl {
  return { sent: [], prompts: [], images: [], setState: () => {}, delta: () => {}, accordion: { current: null } };
}

function Inner({
  initial,
  session,
  withComposer,
  ctl,
  columnEl,
  images: initialImages,
  toolContext,
}: {
  images?: ImageContent[];
  toolContext?: ToolContext;
  initial: BtwStateSnapshot | undefined;
  session: DashboardSession;
  withComposer: boolean;
  ctl: BtwCtl;
  columnEl?: HTMLElement | null;
}) {
  const [state, setState] = useState<BtwStateSnapshot | undefined>(initial);
  ctl.setState = (next) => act(() => setState(next));
  ctl.delta = (d) =>
    act(() => setState((prev) => applyBtwDelta({ ...createInitialState(), btw: prev }, d).btw));
  const [images, setImages] = useState<ImageContent[] | undefined>(initialImages);
  if (images) ctl.images = images;
  const accordion = useDockAccordion(session.id);
  ctl.accordion.current = accordion;
  const surface = useBtwSurface({
    sessionId: session.id,
    capable: session.capabilities?.btw === 1,
    state,
    toolContext,
    send: (msg) => ctl.sent.push(msg),
    openLane: accordion.openLane,
    setOpenLane: accordion.setOpenLane,
  });
  const lanes = useComposerDockLanes({ session, working: false, btw: surface.lane });
  return (
    <>
      <ComposerDock
        session={session}
        cwd={session.cwd}
        lanes={lanes}
        columnEl={columnEl}
        openLane={accordion.openLane}
        onOpenLaneChange={accordion.setOpenLane}
      />
      {withComposer && (
        <CommandInput
          commands={[]}
          sessionId={session.id}
          onSend={(text) => ctl.prompts.push(text)}
          btw={surface.composer}
          {...(images ? { images, onImagesChange: setImages } : {})}
        />
      )}
    </>
  );
}

export interface BtwHarnessOptions {
  initial?: BtwStateSnapshot;
  session?: DashboardSession;
  withComposer?: boolean;
  columnEl?: HTMLElement | null;
  /** Pre-attached composer images (controlled). */
  images?: ImageContent[];
  /** The session's file-link context, as App passes it. */
  toolContext?: ToolContext;
}

/** Render the dock (and optionally the main composer) wired like App. */
export function renderBtw(opts: BtwHarnessOptions = {}) {
  const ctl = makeCtl();
  const { initial, session = btwSession(), withComposer = false, columnEl, images, toolContext } = opts;
  const utils = render(
    <Router hook={memoryLocation({ path: "/" }).hook}>
      <OpenSpecMapContext.Provider value={new Map()}>
        <PluginContextProvider registry={createSlotRegistry()}>
          <ThemeProvider>
            <Inner initial={initial} session={session} withComposer={withComposer} ctl={ctl} columnEl={columnEl} images={images} toolContext={toolContext} />
          </ThemeProvider>
        </PluginContextProvider>
      </OpenSpecMapContext.Provider>
    </Router>,
  );
  return { ...utils, ctl };
}

export const lane = () => document.querySelector<HTMLElement>('[data-dock-lane="btw"]');
export const laneToggle = () => document.querySelector<HTMLButtonElement>('[data-dock-toggle="btw"]');
