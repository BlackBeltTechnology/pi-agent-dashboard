/**
 * Mounts the pipeline-trust dialog for the whole app (change: dashboard-grant-pipeline-trust,
 * task 4.1). Sibling of `ProvisionPromptHost`; the capability comes from `GrantPromptHost`.
 *
 * The frames are applied by `pipelineTrustStore` (wired eagerly in App); this lazy host only
 * renders `queue[0]` and routes the answer back through the store. One dialog at a time, the rest
 * counted. `pipeline_trust_state` for the shown id removes it (settled by any path, any tab).
 */
import { useSyncExternalStore } from "react";
import { type PipelineTrustStore, pipelineTrustStore } from "../../lib/pipeline-trust/pipeline-trust-store.js";
import { PipelineTrustDialog } from "./PipelineTrustDialog.js";

export function PipelineTrustHost({ store = pipelineTrustStore }: { store?: PipelineTrustStore }) {
  const { queue, refusals } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const current = queue[0];
  if (!current) return null;
  return (
    <PipelineTrustDialog
      key={current.id}
      request={current}
      queued={queue.length - 1}
      refusal={refusals[current.id]}
      onAnswer={(decision, phrase) => store.answer(current.id, decision, phrase)}
      onDismiss={() => store.dismiss(current.id)}
    />
  );
}
