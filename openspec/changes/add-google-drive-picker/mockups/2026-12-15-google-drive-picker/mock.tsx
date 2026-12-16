// gdrive_pick prompt: Current = the REAL InputRenderer the prompt falls back to today (a free-text box: no
// PickerHost exists); Proposed = the google plugin's picker card + Google's picker (drawn in proposed.tsx).
// Split out of ship-google-builtin-app (its accepted mock, frames 2-3). TODO when this change is planned: Locate
// frame (session chat → pending prompt), Pending Question Stack and resolved-prompt frames (doubt-review finding 3).
// See change: add-google-drive-picker.
import { UiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { InputRenderer } from "@app/components/interactive-renderers/InputRenderer.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { Fix, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { GooglePicker, PickerCard } from "./proposed.tsx";

const registry = createHostPrimitiveRegistry();
const Host = ({ children }: { children: ReactNode }) => (
  <UiPrimitiveProvider value={registry}>
    <div className="bg-[var(--bg-primary)] p-4 text-[var(--text-primary)]">{children}</div>
  </UiPrimitiveProvider>
);

const pickParams = { title: "Google Drive: pick files", placeholder: "Waiting for the Google file picker in this dashboard tab…" };
const noop = () => {};

const mock: Mock = {
  title: "Google Drive - pick files for the agent",
  category: "Chat",
  change: "add-google-drive-picker",
  frames: [
    {
      title: "Agent asks for a Drive file",
      why: "gdrive_pick today lands in a free-text box nobody can answer; the card opens Google's picker.",
      width: 620,
      current: (
        <Host>
          <Issue n={1} tip="Text box; no picker opens" block>
            <InputRenderer requestId="mk-pick" method="input" params={pickParams} status="pending" onRespond={noop} onCancel={noop} />
          </Issue>
        </Host>
      ),
      proposed: (
        <Host>
          <Fix n={1} tip="Card opens Google's picker" block>
            <PickerCard state="ask" />
          </Fix>
        </Host>
      ),
    },
    {
      title: "Picking a Drive file - built-in account",
      why: "You choose in Google's own picker; the card confirms what the agent may now read.",
      width: 620,
      steps: [
        { label: "agent asks", proposed: <Host><PickerCard state="ask" tapPick /></Host> },
        { label: "Google's picker", proposed: <Host><GooglePicker /></Host> },
        { label: "picked", proposed: <Host><Fix n={2} tip="Readable summary, not raw JSON" block><PickerCard state="picked" /></Fix></Host> },
        { label: "through a tunnel", proposed: <Host><Fix n={3} tip="Explains why no picker" block><PickerCard state="unavailable" /></Fix></Host> },
      ],
    },
  ],
};
export default mock;
