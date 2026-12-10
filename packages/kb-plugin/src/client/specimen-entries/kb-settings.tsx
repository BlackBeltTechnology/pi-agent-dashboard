/**
 * Specimen renderer: the per-folder Knowledge base settings page (`KbFolderPage`, kb-plugin).
 * See change: add-welcome-tutorial (task 5.3).
 */
import { KbFolderPage } from "../KbFolderPage.js";
import type { KbSettingsFixture } from "./fixtures.js";

export default function KbSettings({ fixture }: { fixture: KbSettingsFixture }) {
  return (
    <div className="w-full max-w-[760px]" data-testid="specimen-kb-settings">
      <KbFolderPage cwd={fixture.cwd} />
    </div>
  );
}
