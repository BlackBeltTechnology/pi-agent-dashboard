# retry-run.contract.test.ts — index

Manual Retry run kind (E50) on the real AgentSession: after a user prompt, `pi.sendMessage({customType:"pi-dashboard:retry"},{triggerTurn:true})` → `before_agent_start` `messageType: "custom"`, no `prompt`, `context` section byte-equal to the user turn's, no new `context-manager` message. See change: context-manager-kernel (task 7.5a).
