/**
 * Specimen renderer: the Model roles grid (`BuiltInRolesSettings`, roles-plugin) with its model picker.
 * Saving writes nothing (the WS `send` is the mock store's recorder). See change: add-welcome-tutorial (task 5.3).
 */
import { BuiltInRolesSettings } from "../RolesSettingsSection.js";
import type { RolesConfigFixture } from "./fixtures.js";

export default function RolesSettings(_props: { fixture: RolesConfigFixture }) {
  return (
    <div className="w-full max-w-[760px]" data-testid="specimen-roles">
      <BuiltInRolesSettings />
    </div>
  );
}
