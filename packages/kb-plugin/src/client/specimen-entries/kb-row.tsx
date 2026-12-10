/**
 * Specimen renderer: the KB state row of the folder card / session card (`FolderKbSection`, kb-plugin).
 * See change: add-welcome-tutorial (task 5.3).
 */
import { FolderKbSection } from "../FolderKbSection.js";
import type { KbRowFixture } from "./fixtures.js";

export default function KbRow({ fixture }: { fixture: KbRowFixture }) {
  return (
    <div className="w-[340px] max-w-full pt-3" data-testid="specimen-kb-row">
      <FolderKbSection folder={{ cwd: fixture.cwd, label: fixture.label }} placement={fixture.placement} />
    </div>
  );
}
