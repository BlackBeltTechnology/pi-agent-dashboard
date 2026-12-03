# plugin-lane-runtime.spec.ts — index

L3 runtime lane (`scripts/e2e-plugin-lane.sh runtime`; skips elsewhere). F1 state (both `pi-package` + `runtime`), F2 untrusted inert, F3 trust w/o reload (server trust → restart → groups → pin → claims), F8 dashboard update re-pin (lane npm shim), F9 (1440×900, both pinned) host sidebar not hidden by plugin CSS + flows dashboard padding/border styled (D12 layer), X2 terminal update → `pin-mismatch`. Each test restores baseline. Lane runs: `npm run test:e2e:lane:runtime` / `:absent`. See change: externalize-flows-and-subagents.
