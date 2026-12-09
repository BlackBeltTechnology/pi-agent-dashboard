/**
 * `SettingsDraftSource.saveLabel` (test-plan #E32): the Save bar action reads the label of the single dirty
 * source, and plain "Save" while another source is dirty too.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { createElement, Fragment, type ReactElement, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  FolderSettingsPageProvider,
  type RegisteredSource,
  resolveSaveLabel,
  SettingsDraftProvider,
  type SettingsDraftRegistry,
  useSettingsDraftSource,
} from "../settings-draft-context.js";

afterEach(cleanup);

/** Registry that mirrors what the shell's Save bar reads. */
function makeRegistry() {
  const sources = new Map<string, RegisteredSource>();
  const listeners = new Set<() => void>();
  const registry: SettingsDraftRegistry = {
    upsert: (id, s) => {
      sources.set(id, s);
      for (const l of listeners) l();
    },
    remove: (id) => {
      sources.delete(id);
      for (const l of listeners) l();
    },
  };
  return { sources, registry, listeners };
}

function Source({ id, dirty, saveLabel }: { id: string; dirty: boolean; saveLabel?: string }): null {
  useSettingsDraftSource({ id, isDirty: dirty, commit: async () => {}, reset: () => {}, saveLabel });
  return null;
}

/** The "Save bar": renders the resolved action label. */
function Bar({ h }: { h: ReturnType<typeof makeRegistry> }): ReactElement {
  const [, tick] = useState(0);
  h.listeners.add(() => tick((n) => n + 1));
  return createElement("button", { type: "button" }, resolveSaveLabel(h.sources.values()) ?? "Save");
}

describe("saveLabel", () => {
  it("reads 'Save' while two sources are dirty, then 'Save and reindex' once only KB is dirty", () => {
    const h = makeRegistry();
    const tree = (otherDirty: boolean) =>
      createElement(SettingsDraftProvider, {
        registry: h.registry,
        children: createElement(
          Fragment,
          null,
          createElement(Source, { id: "kb", dirty: true, saveLabel: "Save and reindex" }),
          createElement(Source, { id: "other", dirty: otherDirty }),
          createElement(Bar, { h }),
        ),
      });
    const { rerender } = render(tree(true));
    expect(screen.getByRole("button").textContent).toBe("Save");
    act(() => rerender(tree(false)));
    expect(screen.getByRole("button").textContent).toBe("Save and reindex");
  });

  it("resolveSaveLabel: none dirty / a label-less dirty source → undefined", () => {
    const mk = (isDirty: boolean, saveLabel?: string): RegisteredSource => ({ page: "p", isDirty, commit: async () => {}, reset: () => {}, saveLabel });
    expect(resolveSaveLabel([mk(false, "Save and reindex")])).toBeUndefined();
    expect(resolveSaveLabel([mk(true)])).toBeUndefined();
    expect(resolveSaveLabel([mk(true, "Save and reindex")])).toBe("Save and reindex");
  });

  it("files sources under addon/<pluginId> inside a FolderSettingsPageProvider", () => {
    const h = makeRegistry();
    render(
      createElement(SettingsDraftProvider, {
        registry: h.registry,
        children: createElement(FolderSettingsPageProvider, {
          pluginId: "kb",
          children: createElement(Source, { id: "kb-config", dirty: true }),
        }),
      }),
    );
    expect(h.sources.get("kb-config")?.page).toBe("addon/kb");
  });
});
