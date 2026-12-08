/**
 * Shared L1 harness for the KB page, the resolve confirm and the card button: host contexts the shipped
 * components need (ui primitives with a footer-rendering Dialog, plugin context with a stub `send`/`ws`/toast
 * sink, an in-memory wouter router, and a Folder-settings draft registry that captures the page's
 * `SettingsDraftSource` so a test can read the Save bar label and press Save).
 *
 * Not a test file (no `.test.` in the name): imported by the KB client tests only.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import {
  CurrentPluginLayer,
  FolderSettingsPageProvider,
  PluginContextProvider,
  type RegisteredSource,
  resolveSaveLabel,
  SettingsDraftProvider,
  type SettingsDraftRegistry,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { UiPrimitiveMap } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { render } from "@testing-library/react";
import type React from "react";
import { vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

/** `ui:dialog` stand-in that renders its footer buttons (unlike a null Footer). */
export const MockDialog = Object.assign(
  ({ open, onClose, title, children, testId }: { open: boolean; onClose: () => void; title?: string; children: React.ReactNode; testId?: string }) =>
    open ? (
      <div data-testid={testId} role="dialog" aria-label={title}>
        <h2>{title}</h2>
        <button type="button" data-testid={`${testId}-x`} onClick={onClose} aria-label="Close" />
        {children}
      </div>
    ) : null,
  {
    Footer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    Cancel: ({ onClick, children, testId, autoFocus }: { onClick: () => void; children?: React.ReactNode; testId?: string; autoFocus?: boolean }) => (
      <button type="button" data-testid={testId} onClick={onClick} autoFocus={autoFocus}>
        {children ?? "Cancel"}
      </button>
    ),
    Action: ({ onClick, children, testId, disabled }: { onClick: () => void; children: React.ReactNode; testId?: string; disabled?: boolean }) => (
      <button type="button" data-testid={testId} onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
  },
) as unknown as UiPrimitiveMap["ui:dialog"];

export const MockPicker: UiPrimitiveMap["ui:path-picker"] = ({ open, onSelect, onCancel }) =>
  open ? (
    <div data-testid="mock-picker">
      <button type="button" data-testid="mock-pick" onClick={() => onSelect("/repo/docs/api")}>
        pick
      </button>
      <button type="button" data-testid="mock-cancel" onClick={onCancel}>
        cancel
      </button>
    </div>
  ) : null;

export interface HarnessOptions {
  prims?: Partial<UiPrimitiveMap>;
  connection?: "connected" | "disconnected";
  /** Initial wouter path. */
  path?: string;
}

export interface Harness {
  /** `Shell` wraps any tree in every host context; `ui` is the element to render. */
  render: (ui: React.ReactElement) => ReturnType<typeof render>;
  history: string[];
  toast: ReturnType<typeof vi.fn<(t: { text: string; variant?: string; action?: { label: string; onClick: () => void }; noAutoDismiss?: boolean }) => void>>;
  send: ReturnType<typeof vi.fn<(message: unknown) => void>>;
  /** Draft sources registered by the page, by id. */
  drafts: Map<string, RegisteredSource>;
  /** The Save bar label while the registered sources are dirty (plain Save → undefined). */
  saveLabel: () => string | undefined;
  isDirty: () => boolean;
  /** Press the Save bar: commit every dirty source. */
  save: () => Promise<void>;
}

export function createHarness(o: HarnessOptions = {}): Harness {
  const prims = o.prims ?? { "ui:dialog": MockDialog, "ui:path-picker": MockPicker };
  const loc = memoryLocation({ path: o.path ?? "/", record: true });
  const drafts = new Map<string, RegisteredSource>();
  const registry: SettingsDraftRegistry = {
    upsert: (id, src) => void drafts.set(id, src),
    remove: (id) => void drafts.delete(id),
  };
  const toast = vi.fn<(t: { text: string; variant?: string; action?: { label: string; onClick: () => void }; noAutoDismiss?: boolean }) => void>();
  const send = vi.fn<(message: unknown) => void>();
  const ws = new EventTarget();
  return {
    render: (ui) =>
      render(
        withUiPrimitiveProvider(
          prims,
          <PluginContextProvider
            send={send}
            ws={ws as unknown as WebSocket}
            connectionStatus={o.connection ?? "connected"}
            showToast={toast}
          >
            <Router hook={loc.hook}>
              <SettingsDraftProvider registry={registry}>
                <FolderSettingsPageProvider pluginId="kb">
                  <CurrentPluginLayer pluginId="kb">{ui}</CurrentPluginLayer>
                </FolderSettingsPageProvider>
              </SettingsDraftProvider>
            </Router>
          </PluginContextProvider>,
        ),
      ),
    get history() {
      return loc.history ?? [];
    },
    toast,
    send,
    drafts,
    saveLabel: () => resolveSaveLabel(drafts.values()),
    isDirty: () => [...drafts.values()].some((d) => d.isDirty),
    save: async () => {
      for (const d of [...drafts.values()]) if (d.isDirty) await d.commit();
    },
  };
}
