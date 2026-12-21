/**
 * `useClientEnvironment` on the plugin host API: the shell's hook when the host wires one,
 * the less-privileged unknown environment otherwise (never a throw).
 * See change: add-electron-local-agent-browser (task 4.00).
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { type ClientEnvironment, PluginContextProvider, useClientEnvironment } from "../plugin-context.js";

function Probe({ onRead }: { onRead: (env: ClientEnvironment) => void }): null {
  onRead(useClientEnvironment());
  return null;
}

const UNKNOWN: ClientEnvironment = { shell: "browser", serverLocality: "unknown", localityBasis: "none" };

describe("useClientEnvironment", () => {
  it("outside a provider: browser shell, unknown locality", () => {
    let seen: ClientEnvironment | undefined;
    render(<Probe onRead={(e) => (seen = e)} />);
    expect(seen).toEqual(UNKNOWN);
  });

  it("provider without a host hook: same unknown environment", () => {
    let seen: ClientEnvironment | undefined;
    render(
      <PluginContextProvider>
        <Probe onRead={(e) => (seen = e)} />
      </PluginContextProvider>,
    );
    expect(seen).toEqual(UNKNOWN);
  });

  it("returns what the host's hook reports", () => {
    const env: ClientEnvironment = { shell: "electron", serverLocality: "same-host", localityBasis: "electron-owned" };
    let seen: ClientEnvironment | undefined;
    render(
      <PluginContextProvider useClientEnvironment={() => env}>
        <Probe onRead={(e) => (seen = e)} />
      </PluginContextProvider>,
    );
    expect(seen).toBe(env);
  });
});
