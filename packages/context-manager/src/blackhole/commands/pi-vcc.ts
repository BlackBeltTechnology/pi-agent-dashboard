// Forked from pi-blackhole v0.5.20 src/commands/pi-vcc.ts (MIT, © 2026 k0valik).
/**
 * /context compact — triggers pi-vcc compaction (upstream pi-blackhole's manual compact command).
 *
 * Upstream: https://github.com/sting8k/pi-vcc (src/commands/pi-vcc.ts)
 * Modified by pi-vcc-om:
 * - Flushes pending OM state (observations/reflections/dropped/unanchored) when manual mode is active
 *   before triggering compaction, so the compaction summary includes all accumulated memory.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  formatCompactionStats,
  PI_VCC_COMPACT_INSTRUCTION,
} from "../hooks/before-compact.js";
import {
  OM_OBSERVATIONS_DROPPED,
  OM_OBSERVATIONS_RECORDED,
  OM_OBSERVATIONS_UNANCHORED,
  OM_REFLECTIONS_RECORDED,
} from "../om/ledger/index.js";
import { clearPendingState, hasPendingData, readPendingState } from "../om/pending.js";
import type { Runtime } from "../om/runtime.js";

/** Which of the host's two manual-compaction refusals a branch would hit. */
type CompactionIneligibility = "already_compacted" | "too_small";

/**
 * One message per host refusal, for the onError backstop. "info", not "error":
 * nothing failed — the session simply has nothing above the host's keep-recent
 * budget, which is the same state the auto-compaction trigger treats silently.
 * (The upstream pre-check probe `getCompactionIneligibility` needed pi's private
 * `prepareCompaction` and was dropped with the host monkeypatch module, design B2/B6;
 * pi's own refusal surfaces through `onError`.)
 */
const manualRefusalMessage = (reason: CompactionIneligibility): string =>
  reason === "already_compacted"
    ? "blackhole: already compacted — nothing new to compact since the last summary"
    : "blackhole: nothing to compact yet — Pi's keep-recent budget still covers this branch";

export const registerPiVccCommand = (pi: ExtensionAPI, runtime: Runtime) => {
  pi.registerCommand("context compact", {
    description:
      "Manual compact with structural summary. Usage: /context compact [follow-up prompt] " +
      "(the text, if any, is sent as a user message once compaction completes).",
    handler: async (args, ctx) => {
      // The manual path reads runtime.config below (and the flush depends on it),
      // but a command can be the first thing that runs in a session — load the
      // config before the first read so a configured `compaction: "manual"`
      // session does not fall back to DEFAULTS.
      runtime.ensureConfig(ctx.cwd ?? process.cwd(), (msg) => ctx.ui.notify(msg, "warning"));
      const sessionId = ctx.sessionManager.getSessionId();

      const trimmed = (typeof args === "string" ? args : "").trim();

      // Follow-up prompt: everything after `/context compact` is sent as a user
      // message once compaction completes.
      const followUpPrompt = trimmed ? trimmed : null;

      // If compaction is manual (or legacy noAutoCompact): flush pending OM entries
      // into the branch before compacting so the summary includes accumulated memory.
      if (runtime.config.compaction === "manual" && hasPendingData(sessionId)) {
        const pending = readPendingState(sessionId);
        // Write all accumulated observation batches (or latest single batch
        // as fallback for legacy pending.json without batch arrays).
        const obsBatches = pending.observationBatches?.length
          ? pending.observationBatches
          : pending.observation
            ? [pending.observation]
            : [];
        for (const batch of obsBatches) {
          pi.appendEntry(batch.customType ?? OM_OBSERVATIONS_RECORDED, batch.data);
        }
        // Write all accumulated reflection batches (or latest single batch
        // as fallback for legacy pending.json without batch arrays).
        const reflBatches = pending.reflectionBatches?.length
          ? pending.reflectionBatches
          : pending.reflection
            ? [pending.reflection]
            : [];
        for (const batch of reflBatches) {
          pi.appendEntry(OM_REFLECTIONS_RECORDED, batch.data);
        }
        // Write all accumulated dropper batches (or latest single batch
        // as fallback for legacy pending.json without batch arrays).
        const dropBatches = pending.droppedBatches?.length
          ? pending.droppedBatches
          : pending.dropped
            ? [pending.dropped]
            : [];
        for (const batch of dropBatches) {
          pi.appendEntry(OM_OBSERVATIONS_DROPPED, batch.data);
        }
        // Write all accumulated unanchored batches under their own key: kept
        // tail facts carry no coverage claim, so flushing them as recorded
        // entries would advance coverage markers over entries never proven.
        for (const batch of pending.unanchoredBatches ?? []) {
          pi.appendEntry(OM_OBSERVATIONS_UNANCHORED, batch.data);
        }
        clearPendingState(sessionId);
        ctx.ui.notify("Observational memory: pending entries flushed", "info");
      }

      ctx.compact({
        customInstructions: PI_VCC_COMPACT_INSTRUCTION,
        onComplete: () => {
          const stats = runtime.compactionStats;
          if (stats) {
            ctx.ui.notify(formatCompactionStats(stats), "info");
          } else {
            ctx.ui.notify("Compacted with blackhole", "info");
          }

          // Fire follow-up prompt after compaction completes
          if (followUpPrompt) {
            try {
              void Promise.resolve(pi.sendUserMessage(followUpPrompt)).catch(() => {});
            } catch {}
          }
        },
        onError: (err) => {
          const message = String(err?.message ?? err);
          // A host refusal is a refusal, not a failure.
          if (message.startsWith("Nothing to compact")) {
            ctx.ui.notify(manualRefusalMessage("too_small"), "info");
          } else if (message === "Already compacted") {
            ctx.ui.notify(manualRefusalMessage("already_compacted"), "info");
          } else if (message === "Compaction cancelled") {
            // Our own-cut guard already named the specific reason before
            // returning { cancel: true }, and Pi renders "Compaction cancelled"
            // itself for manual aborts. A second toast adds nothing.
          } else {
            ctx.ui.notify(`Compaction failed: ${message}`, "error");
          }
        },
      });
    },
  });
};
