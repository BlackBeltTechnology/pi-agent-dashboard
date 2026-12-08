import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — plain ESM script without type declarations
import { harvestInventory } from "../check-inventory.mjs";

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "inv-"));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return root;
}

const REGISTRY = `
export const PLUGIN_REGISTRY = [
  {
    manifest: { "id": "goal" },
    claims: [
      { pluginId: "goal", priority: 100, slot: "shell-overlay-route", path: "/folder/:encodedCwd/goals", depth: 2, Component: X },
      { pluginId: "goal", priority: 100, slot: "shell-overlay-route", path: "/api/plugins/x", Component: X },
      { pluginId: "demo-plugin", priority: 100, slot: "shell-overlay-route", path: "/demo/page", Component: X },
      { pluginId: "goal", priority: 100, slot: "settings-section", Component: X },
    ],
  },
];
`;

describe("harvestInventory (E21)", () => {
  it("keeps archive and overlay routes, drops API and demo routes", () => {
    const root = tree({
      "packages/client/src/lib/nav/useArchiveRoute.ts":
        'const [m] = useRoute("/folder/:encodedCwd/openspec/archive");\n',
      "packages/client/src/generated/plugin-registry.tsx": REGISTRY,
    });
    const ids: string[] = harvestInventory(root);
    expect(ids).toContain("route:/folder/:encodedCwd/openspec/archive");
    expect(ids).toContain("route:/folder/:encodedCwd/goals");
    expect(ids).not.toContain("route:/api/plugins/x");
    expect(ids).not.toContain("route:/demo/page");
  });

  it("harvests multi-line useRoute and <Route path>, ignoring test files", () => {
    const root = tree({
      "packages/client/src/App.tsx":
        'const a = useRoute(\n  "/a/:id",\n);\nconst j = <Route path="/b" />;\nconst k = <Route path={"/c"}>x</Route>;\n',
      "packages/client/src/__tests__/t.tsx": 'useRoute("/test-only");',
      "packages/client/src/Foo.test.tsx": 'useRoute("/test-only-2");',
    });
    const ids: string[] = harvestInventory(root);
    expect(ids).toEqual(expect.arrayContaining(["route:/a/:id", "route:/b", "route:/c"]));
    expect(ids.some((i) => i.includes("test-only"))).toBe(false);
  });

  it("harvests dialogs (tests excluded), settings sections, bundled plugin pages and commands", () => {
    const root = tree({
      "packages/client/src/components/NewThingDialog.tsx": "export {}",
      "packages/client/src/components/NewThingDialog.test.tsx": "export {}",
      "packages/client/src/components/__tests__/FakeDialog.tsx": "export {}",
      "packages/client/src/components/settings/SettingsPanel.tsx":
        '        { id: "network", label: t("a"), items: [\n        { id: "remote", label: t("b", undefined, "Remote"), icon: mdiWeb },\n',
      "packages/server/package.json": JSON.stringify({ piDashboard: { bundledPlugins: ["goal-plugin", "quiet-plugin"] } }),
      "packages/goal-plugin/package.json": JSON.stringify({
        "pi-dashboard-plugin": { id: "goal", claims: [{ slot: "shell-overlay-route" }, { slot: "command-route", command: "cost" }] },
      }),
      "packages/quiet-plugin/package.json": JSON.stringify({
        "pi-dashboard-plugin": { id: "quiet", claims: [{ slot: "tool-renderer" }] },
      }),
      "packages/extension/src/bridge.ts": 'pi.registerCommand("dashboard-connect", {});\n',
      "packages/extension/src/bridge.test.ts": 'pi.registerCommand("test-cmd", {});\n',
    });
    const ids: string[] = harvestInventory(root);
    expect(ids).toContain("dialog:NewThingDialog");
    expect(ids).not.toContain("dialog:FakeDialog");
    expect(ids).toContain("settings:remote");
    expect(ids).not.toContain("settings:network");
    expect(ids).toContain("plugin-page:goal-plugin");
    expect(ids).not.toContain("plugin-page:quiet-plugin");
    expect(ids).toContain("command:/dashboard-connect");
    expect(ids).toContain("command:/cost");
    expect(ids).not.toContain("command:/test-cmd");
  });

  it("returns a sorted, de-duplicated list and tolerates a missing tree", () => {
    const root = tree({
      "packages/client/src/A.tsx": 'useRoute("/x"); useRoute("/x");',
    });
    expect(harvestInventory(root)).toEqual(["route:/x"]);
    expect(harvestInventory(mkdtempSync(join(tmpdir(), "inv-empty-")))).toEqual([]);
  });
});
