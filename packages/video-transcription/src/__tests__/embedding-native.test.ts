import { expect, it } from "vitest";
import { loadEmbedder } from "../embedding.js";

/**
 * Loads the REAL native binding; `embedding.test.ts` mocks it. The missing model
 * makes the native constructor itself refuse, which proves that the binding
 * loaded and still exports it. A missing or broken binding gives another message.
 * No skip when the package is absent: CI must notice that.
 *
 * See change: upgrade-media-libs (test-plan #X1).
 */
it("the installed native binding reaches the extractor constructor", async () => {
  await expect(loadEmbedder("/nonexistent/speaker.onnx")).rejects.toThrow(
    // sherpa-onnx-node 1.13 | 2.0
    /^(Please check your config!|Failed to create speaker identification)/,
  );
});
