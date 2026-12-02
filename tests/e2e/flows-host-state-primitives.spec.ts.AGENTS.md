# flows-host-state-primitives.spec.ts — index

L3: runtime-delivered trusted flows plugin reads host state via UI primitives. #F4 flows menu item renders in menu mode (`ui:use-action-list-menu`), activation closes the host menu (skips when the project lists flows: item is flowless-only). #F5 at 390×844 flow dashboard shows `flow-dashboard-mobile-bar`, not `flow-dashboard`. Authored ahead of the phase-6 runtime plugin lane; NOT yet run; trust gate is a placeholder (`ensureCanaryState`). See change: externalize-flows-and-subagents.
