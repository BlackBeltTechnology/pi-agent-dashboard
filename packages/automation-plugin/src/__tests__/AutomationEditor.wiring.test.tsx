/**
 * Group 5 (wire-flow-inputs-in-automation) — the editor hosts the
 * `plugin:automation:action-editor` slot additively below ActionPayloadForm, and the
 * file-trigger config field round-trips to `on:`.
 *
 * api + ui-primitive mocked (mirrors AutomationEditor.test.tsx).
 */

import { applyPluginConfigUpdate, CurrentPluginLayer, createSlotRegistry, PluginContextProvider, type SlotRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { UiModelSelectorProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TriggerCategoryDescriptor } from "../shared/automation-types.js";

const { createAutomation, updateAutomation, listTriggerKinds, isGitCapable, listActions } = vi.hoisted(() => ({
  createAutomation: vi.fn(async (_b: any) => ({ ok: true as const })),
  updateAutomation: vi.fn(async (_b: any) => ({ ok: true as const })),
  listTriggerKinds: vi.fn(async (): Promise<TriggerCategoryDescriptor[]> => []),
  isGitCapable: vi.fn(async (_cwd?: string) => false),
  listActions: vi.fn(async (_cwd?: string) => [] as any[]),
}));
vi.mock("../client/api.js", () => ({ createAutomation, updateAutomation, listTriggerKinds, isGitCapable, listActions }));

import { AutomationEditor } from "../client/AutomationEditor.js";

/** The form is disabled until the git probe settles and the baseline freezes. */
const editorReady = () =>
  waitFor(() => expect(document.querySelector('[data-testid="editor-loading"]')).toBeNull());

const FLOWS_ACTION = {
  id: "flows.run",
  source: "flows",
  label: "Run a flow",
  available: true,
  payloadSchema: [
    { key: "flow", label: "Flow", type: "enum", options: ["invoicebot:process"] },
    { key: "task", label: "Task", type: "multiline" },
  ],
};

const CATEGORIES_WITH_FILE: TriggerCategoryDescriptor[] = [
  { category: "scheduled", label: "Scheduled", status: "enabled", events: [] },
  {
    category: "file",
    label: "File",
    status: "enabled",
    events: [
      { event: "created", label: "File created", status: "enabled" },
      { event: "changed", label: "File changed", status: "enabled" },
      { event: "deleted", label: "File deleted", status: "enabled" },
    ],
  },
];

function MockModelSelector({ models, onSelect }: UiModelSelectorProps) {
  return (
    <div>
      {(models ?? []).map((m) => {
        const label = `${m.provider}/${m.id}`;
        return (
          <button key={label} data-testid={`model-opt-${label}`} onClick={() => onSelect(label)}>
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Stub editor contributed into `plugin:automation:action-editor` for `flows.run`. */
function StubEditor({
  payload,
  onChange,
}: {
  payload: Record<string, unknown>;
  onChange: (p: Record<string, unknown>) => void;
}) {
  return (
    <button
      data-testid="stub-editor"
      onClick={() => onChange({ ...payload, inputs: { invoice: "${{trigger}}" } })}
    >
      wire invoice
    </button>
  );
}

function wrap(node: React.ReactNode, registry: SlotRegistry) {
  return withUiPrimitiveProvider(
    {
      "ui:model-selector": MockModelSelector,
      // Paired level control on the direct-model branch.
      // See change: add-default-thinking-level.
      "ui:thinking-level-selector": () => null,
    },
    <PluginContextProvider registry={registry} sessions={[]} send={() => {}}>
      <CurrentPluginLayer pluginId="automation">{node}</CurrentPluginLayer>
    </PluginContextProvider>,
  );
}

function seedRoles() {
  act(() => {
    applyPluginConfigUpdate({
      type: "plugin_config_update",
      id: "roles",
      config: {
        roles: { fast: "anthropic/claude-haiku-4-5", coding: "anthropic/claude-sonnet-4-5" },
        models: [{ provider: "anthropic", id: "claude-sonnet-4-5" }],
      },
    });
  });
}

function registryWithEditor(): SlotRegistry {
  const reg = createSlotRegistry();
  reg.addClaim({
    pluginId: "flows",
    priority: 100,
    slot: "plugin:automation:action-editor",
    config: { actionId: "flows.run" },
    Component: StubEditor as React.ComponentType<any>,
  });
  return reg;
}

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  listTriggerKinds.mockResolvedValue([{ category: "scheduled", label: "Scheduled", status: "enabled", events: [] }]);
  isGitCapable.mockResolvedValue(false);
  listActions.mockResolvedValue([
    { id: "core.prompt", source: "core", label: "Prompt", available: true, payloadSchema: [] },
    FLOWS_ACTION,
  ]);
  seedRoles();
});

describe("AutomationEditor — plugin:automation:action-editor slot (group 5)", () => {
  async function selectFlowsRun(getByTestId: (id: string) => HTMLElement) {
    await waitFor(() => expect(getByTestId("action-group-flows")).toBeTruthy());
    fireEvent.click(getByTestId("action-group-flows"));
    fireEvent.click(getByTestId("create-action-flows.run"));
    await waitFor(() => expect(getByTestId("action-payload-flow")).toBeTruthy());
  }

  it("renders a contributed editor for a matching action id (additive with ActionPayloadForm)", async () => {
    const { getByTestId } = render(wrap(<AutomationEditor cwd="/repo" onClose={() => {}} />, registryWithEditor()));
    await editorReady();
    await selectFlowsRun(getByTestId);
    // Both the generic form (flow/task) AND the contributed editor render.
    expect(getByTestId("action-payload-flow")).toBeTruthy();
    expect(getByTestId("stub-editor")).toBeTruthy();
  });

  it("falls back to ActionPayloadForm only when no editor is contributed", async () => {
    // Registry has no plugin:automation:action-editor claim.
    const { getByTestId, queryByTestId } = render(
      wrap(<AutomationEditor cwd="/repo" onClose={() => {}} />, createSlotRegistry()),
    );
    await editorReady();
    await selectFlowsRun(getByTestId);
    expect(getByTestId("action-payload-flow")).toBeTruthy();
    expect(queryByTestId("stub-editor")).toBeNull();
  });

  it("persists payload.inputs written by the contributed editor (coexists with flow/task)", async () => {
    const { getByTestId } = render(wrap(<AutomationEditor cwd="/repo" onClose={() => {}} />, registryWithEditor()));
    await editorReady();
    fireEvent.change(getByTestId("create-name"), { target: { value: "inv" } });
    await selectFlowsRun(getByTestId);
    fireEvent.change(getByTestId("action-payload-flow"), { target: { value: "invoicebot:process" } });
    fireEvent.click(getByTestId("stub-editor"));
    fireEvent.click(getByTestId("create-submit"));
    await waitFor(() => expect(createAutomation).toHaveBeenCalled());
    expect(createAutomation.mock.calls[0]![0]!.config.action).toEqual({
      kind: "flows.run",
      payload: { flow: "invoicebot:process", task: "", inputs: { invoice: "${{trigger}}" } },
    });
  });
});

// F4 — see change: add-automation-concurrent-spawn.
describe("AutomationEditor — multi-action fan-out editor", () => {
  it("a single entry submits `action:` (no `actions:`)", async () => {
    const { getByTestId } = render(wrap(<AutomationEditor cwd="/repo" onClose={() => {}} />, createSlotRegistry()));
    await editorReady();
    fireEvent.change(getByTestId("create-name"), { target: { value: "solo" } });
    fireEvent.click(getByTestId("create-submit"));
    await waitFor(() => expect(createAutomation).toHaveBeenCalled());
    const cfg = createAutomation.mock.calls[0]![0]!.config;
    expect(cfg.action).toEqual({ kind: "prompt", prompt: "./prompt.md" });
    expect(cfg.actions).toBeUndefined();
  });

  it("adding an entry with a count submits `actions:` with 2 entries", async () => {
    const { getByTestId } = render(wrap(<AutomationEditor cwd="/repo" onClose={() => {}} />, createSlotRegistry()));
    await editorReady();
    fireEvent.change(getByTestId("create-name"), { target: { value: "fan" } });
    // Add a second action entry, point it at flows.run, set count 3.
    fireEvent.click(getByTestId("add-action-entry"));
    await waitFor(() => expect(getByTestId("entry-action-0")).toBeTruthy());
    fireEvent.change(getByTestId("entry-action-0"), { target: { value: "flows.run" } });
    fireEvent.change(getByTestId("entry-count-0"), { target: { value: "3" } });
    fireEvent.click(getByTestId("create-submit"));
    await waitFor(() => expect(createAutomation).toHaveBeenCalled());
    const cfg = createAutomation.mock.calls[0]![0]!.config;
    expect(cfg.action).toBeUndefined();
    expect(cfg.actions).toEqual([
      { kind: "prompt", prompt: "./prompt.md" },
      { kind: "flows.run", payload: {}, count: 3 },
    ]);
  });
});

describe("AutomationEditor — file trigger config (group 5.3)", () => {
  it("renders the folder field and round-trips to on: { kind: file, path, events, settle }", async () => {
    listTriggerKinds.mockResolvedValue(CATEGORIES_WITH_FILE);
    const { getByTestId } = render(wrap(<AutomationEditor cwd="/repo" onClose={() => {}} />, createSlotRegistry()));
    await editorReady();
    await waitFor(() => expect(getByTestId("trigger-cat-file")).toBeTruthy());
    fireEvent.click(getByTestId("trigger-cat-file"));
    fireEvent.change(getByTestId("create-name"), { target: { value: "watch-spool" } });
    fireEvent.change(getByTestId("create-file-path"), { target: { value: "/spool/invoices" } });
    fireEvent.click(getByTestId("create-event-created"));
    fireEvent.click(getByTestId("create-submit"));
    await waitFor(() => expect(createAutomation).toHaveBeenCalled());
    expect(createAutomation.mock.calls[0]![0]!.config.on).toEqual({
      kind: "file",
      path: "/spool/invoices",
      events: ["created"],
      settle: "rename-only",
    });
  });

  it("blocks submission when the folder path is empty", async () => {
    listTriggerKinds.mockResolvedValue(CATEGORIES_WITH_FILE);
    const { getByTestId } = render(wrap(<AutomationEditor cwd="/repo" onClose={() => {}} />, createSlotRegistry()));
    await editorReady();
    await waitFor(() => expect(getByTestId("trigger-cat-file")).toBeTruthy());
    fireEvent.click(getByTestId("trigger-cat-file"));
    fireEvent.change(getByTestId("create-name"), { target: { value: "watch-spool" } });
    fireEvent.click(getByTestId("create-event-created"));
    fireEvent.click(getByTestId("create-submit"));
    await Promise.resolve();
    expect(createAutomation).not.toHaveBeenCalled();
  });
});
