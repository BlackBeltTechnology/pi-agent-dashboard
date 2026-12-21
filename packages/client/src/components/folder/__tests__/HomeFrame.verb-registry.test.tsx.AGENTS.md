# HomeFrame.verb-registry.test.tsx — index

Home-verb registry via `HomeFrame`: C26 (handler tiers enforced before validate; first-party prefill = 1.12 golden, other tier refused once = golden), C27 (bad payload ×3 → one log per (dir, reason)), C28 at the bridge (no handler + no core branch → one log, no nav/prefill). See change: extract-roles-from-core (tasks 2.27-2.29).

P3: registration imported from the runtime root (public, host API 3.2.0); host validates then tier-checks. See change: extract-roles-from-core.
