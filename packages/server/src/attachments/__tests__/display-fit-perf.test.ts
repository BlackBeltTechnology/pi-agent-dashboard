import { describe, expect, it } from "vitest";
import { DEFAULT_MAX_EVENT_DATA_SIZE } from "../../persistence/memory-event-store.js";
import { buildFittedEvent } from "../attachment-ingest.js";
import { DISPLAY_MAX_BYTES } from "../display-fit.js";
import { createFitWorkerPool } from "../fit-worker-pool.js";
import { photoLikePng } from "./helpers/photo-like-png.js";

/** Default browser-gateway back-pressure ceiling (`browser-gateway.ts`). */
const MAX_WS_BUFFER = 4 * 1024 * 1024;

// The event-loop lag cases (P1/P2, E1/E2, X1/X2) and the transcript-recovery RSS case (P4) live in
// `display-fit-perf.budget.test.ts` (budget lane). See change: migrate-budget-assertions.

describe("display-fit perf — broadcast payload (P3)", () => {
  it("P3: a fitted resolution frame is far below both the event ceiling and MAX_WS_BUFFER", async () => {
    const pool = createFitWorkerPool({ useWorker: false });
    const data = await photoLikePng(2400, 1600);
    const { results } = await pool.fit({ blocks: [{ blockIndex: 0, data, mimeType: "image/png" }] });
    await pool.dispose();

    const event = buildFittedEvent({
      attachmentId: "a".repeat(64),
      data: results[0].data,
      mimeType: results[0].mimeType,
      state: "ready",
    });
    const frameBytes = Buffer.byteLength(JSON.stringify(event), "utf8");

    expect(frameBytes).toBeLessThanOrEqual(DISPLAY_MAX_BYTES + 4_096); // payload + envelope
    expect(frameBytes).toBeLessThan(DEFAULT_MAX_EVENT_DATA_SIZE);
    // "≪ MAX_WS_BUFFER" — an order of magnitude of headroom, so a fitted frame
    // can never be the thing that trips back-pressure shedding.
    expect(frameBytes * 10).toBeLessThan(MAX_WS_BUFFER);
  }, 120_000);
});
