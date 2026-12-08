/**
 * Test helper: register the host-state UI primitives (mobile flag, menu state, extension-UI slots, action list) on a
 * test registry, backed by the REAL client-utils implementations the dashboard registers at startup. A test that
 * `vi.mock`s `client-utils/useMobile` still steers `ui:use-is-mobile`, because the primitive delegates to that module.
 * See change: externalize-flows-and-subagents (D6).
 */
import { registerUiPrimitive, type UiPrimitiveRegistry } from "@blackbelt-technology/dashboard-plugin-runtime";
import { ActionList } from "@blackbelt-technology/pi-dashboard-client-utils/ActionList";
import { ActionListMenuContext } from "@blackbelt-technology/pi-dashboard-client-utils/ActionListMenuContext";
import { AgentMetricSlot } from "@blackbelt-technology/pi-dashboard-client-utils/extension-ui/AgentMetricSlot";
import { BreadcrumbSlot } from "@blackbelt-technology/pi-dashboard-client-utils/extension-ui/BreadcrumbSlot";
import { aggregateGateState, GateSlot } from "@blackbelt-technology/pi-dashboard-client-utils/extension-ui/GateSlot";
import { useMobile } from "@blackbelt-technology/pi-dashboard-client-utils/useMobile";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { useContext } from "react";

const useActionListMenu = () => useContext(ActionListMenuContext) ?? undefined;

export function registerHostStatePrimitives(registry: UiPrimitiveRegistry): void {
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.actionList, ActionList);
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.useIsMobile, useMobile);
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.useActionListMenu, useActionListMenu);
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.gateSlot, GateSlot);
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.breadcrumbSlot, BreadcrumbSlot);
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.agentMetricSlot, AgentMetricSlot);
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.aggregateGateState, aggregateGateState);
}
