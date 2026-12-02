/**
 * Shared fixture of `preview-path-lookup-forwarding.test.ts` and its `preview-path-lookup-forwarding.budget.test.ts`
 * sibling: a `PreviewPathStore` filled with `n` live tier-5 pids (8 principals × 32 pids = the server cap of 256).
 *
 * See change: migrate-budget-assertions (B-srv-94; design D3).
 */
import { PreviewPathStore } from "../../live-server/preview-path-store.js";

const MINT_POLICY = { egress: "restricted", scripts: false } as const;

export const stores = (n: number) => {
  const s = new PreviewPathStore();
  const live: string[] = [];
  for (let i = 0; i < n; i++) {
    // 8 principals × 32 pids = 256, the server cap
    const m = s.mint(`t${i}`, { kind: "device", tier: "control", deviceId: `dev-${i % 8}` }, { policy: MINT_POLICY });
    if (!m.ok) throw new Error(`mint ${i} refused: ${m.reason}`);
    live.push(m.pid);
  }
  return { s, live };
};
