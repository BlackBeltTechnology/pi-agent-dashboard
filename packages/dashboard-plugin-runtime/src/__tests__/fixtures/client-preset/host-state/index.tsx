// Host-state preset fixture: a runtime plugin that reaches host layout/menu state, the host action list and the host
// gate slot ONLY through the UI primitive registry. It must pass the SDK singleton guard (no client-utils singleton).
// See change: externalize-flows-and-subagents (tasks 3.1, 3.6).
import { useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS as K } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";

const session = {
  uiDecorators: {
    "gate:ns:g1": { kind: "gate", namespace: "ns", id: "g1", payload: { flowId: "f1", available: false, reason: "blocked-by-host" } },
  },
} as never;

export function HostStateProbe({ onItem }: { onItem?: () => void }) {
  const useIsMobile = useUiPrimitive(K.useIsMobile);
  const useActionListMenu = useUiPrimitive(K.useActionListMenu);
  const ActionList = useUiPrimitive(K.actionList);
  const GateSlot = useUiPrimitive(K.gateSlot);
  const isMobile = useIsMobile();
  const menu = useActionListMenu();
  return (
    <div data-testid="host-state-probe">
      <span data-testid="probe-mobile">{String(isMobile)}</span>
      <span data-testid="probe-menu-open">{String(menu?.open)}</span>
      <ActionList actions={[{ label: "Probe item", onClick: onItem }]} />
      <GateSlot session={session} flowId="f1" />
    </div>
  );
}
