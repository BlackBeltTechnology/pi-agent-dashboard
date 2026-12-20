# __tests__/plugin-bridge-roles-packages-env.test.ts — index

A35: `syncPluginBridges` (roles enabled) with `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1` → `packages[]` lacks roles bridge path, `dashboardPluginBridges["dashboard-roles"]` still written; unset → path present. Clean temp HOME. See change: extract-roles-from-core (8.10).
