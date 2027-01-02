/**
 * The runtime's `trustedWorkerUrl` seam, filled with the client's real policy.
 * See change: add-dictation-plugin (task 1.6).
 */
import { trustedWorkerUrl } from "@blackbelt-technology/dashboard-plugin-runtime";
import { registerWorkerUrlPolicy } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { afterEach, describe, expect, it } from "vitest";
import { trustedWorkerUrl as clientPolicy } from "../../security/trusted-types.js";

afterEach(() => registerWorkerUrlPolicy(null));

describe("plugin worker URLs", () => {
  it("refuses every URL until the host filled the seam", () => {
    expect(() => trustedWorkerUrl("/assets/worker-abc.js")).toThrow(/no host policy/);
  });

  it("accepts a built asset and refuses /api/ and other origins", () => {
    registerWorkerUrlPolicy(clientPolicy);
    expect(String(trustedWorkerUrl("/assets/worker-abc.js"))).toContain("/assets/worker-abc.js");
    for (const url of ["/api/plugins/dictation/worker.js", "https://evil.example/assets/worker.js", "blob:http://localhost/x", "data:text/javascript,1"]) {
      expect(() => trustedWorkerUrl(url), url).toThrow(TypeError);
    }
  });
});
