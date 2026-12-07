// A filesystem without hard links cannot publish the cold-only lessons index (kb returns `{ status: "unsupported" }`, no
// database exists): the lessons search reports `failed` with the closed-set provider-error line, never `ok` with zero hits
// (review round 9, B5, K7). kb's install is stubbed to report `unsupported`.
// See change: context-manager-kernel (review r9 B5).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { searchScope } from "../scopes.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 20_000 });

const stub = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@blackbelt-technology/pi-dashboard-kb", async (importOriginal) => {
  const real = await importOriginal<typeof import("@blackbelt-technology/pi-dashboard-kb")>();
  return {
    ...real,
    runIndexAtomic: async () => {
      stub.calls++;
      return { status: "unsupported" };
    },
  };
});

const rig = useLessonsRig();
beforeEach(() => {
  stub.calls = 0;
  writeLesson(rig, "a.md", "hardlinkquark lesson on a filesystem without hard links");
  installRecordingHost();
});
afterEach(() => vi.restoreAllMocks());

describe("B5 (round 9): unsupported exclusive publication", () => {
  it("is a failed outcome with the provider-error line, not an ok search with zero hits; every search reports it again", async () => {
    for (let i = 0; i < 2; i++) {
      const r = await searchScope("lessons", { query: "hardlinkquark" }, call(rig, {}));
      expect(r.outcome).toBe("failed");
      expect(r.status).toBe("kb: retrieval failed (lessons provider error: filesystem without hard links)");
      expect(r.hits).toEqual([]);
    }
    expect(stub.calls).toBe(2); // no database exists: each search retries the build and reports the same outcome
  });
});
