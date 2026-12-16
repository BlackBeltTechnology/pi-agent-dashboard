/**
 * Drift guard for `window.piDashboard.browserHost`. Electron owns the IPC
 * contract (`electron/src/lib/browser-host/contract.ts`: channels + types);
 * this plugin keeps a consumer-side copy of the API types (core cannot import a
 * plugin). The two must stay mutually assignable — a compile error here is the
 * signal. Type-only imports: nothing from Electron is loaded at runtime.
 * See change: decouple-browser-plugin-protocol.
 */
import { describe, expect, it } from "vitest";
import type * as Electron from "../../../electron/src/lib/browser-host/contract.js";
import type * as Plugin from "../browser-host-ipc.js";

// The failure branch is `false`, not `never`: `AssertTrue<never>` type-checks (`never extends true`).
type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AssertTrue<T extends true> = T;

export type _Bridge = AssertTrue<Mutual<Electron.BrowserHostBridge, Plugin.BrowserHostBridge>>;
export type _Identity = AssertTrue<Mutual<Electron.BrowserHostIdentity, Plugin.BrowserHostIdentity>>;
export type _ProfileRow = AssertTrue<Mutual<Electron.BrowserHostProfileRow, Plugin.BrowserHostProfileRow>>;
export type _ConnectRequest = AssertTrue<Mutual<Electron.BrowserHostConnectRequest, Plugin.BrowserHostConnectRequest>>;
export type _ConnectAnswer = AssertTrue<Mutual<Electron.BrowserHostConnectAnswer, Plugin.BrowserHostConnectAnswer>>;
export type _ExtEvent = AssertTrue<Mutual<Electron.BrowserHostExtEvent, Plugin.BrowserHostExtEvent>>;
export type _Frame = AssertTrue<Mutual<Electron.BrowserHostFrame, Plugin.BrowserHostFrame>>;
export type _ConsentRow = AssertTrue<Mutual<Electron.BrowserHostConsentRow, Plugin.BrowserHostConsentRow>>;

describe("browserHost bridge contract sync", () => {
  it("is enforced at compile time (see the Mutual<> assertions above)", () => {
    expect(true).toBe(true);
  });
});
