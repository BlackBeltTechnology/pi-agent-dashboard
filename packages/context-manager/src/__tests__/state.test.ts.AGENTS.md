# state.test.ts — index

State machine (E3): start states `active`/`disabled`/`refused`; mid-session flag flips leave state, reload picks them up; `active→refused` only via identity; `disabled`/`refused` never recover (stub pi with vanishing package); lazy state on first event without `session_start`; on that path `active` registers + activates the tools, `disabled`/`refused` register none. Tasks 3.3, 9.9h. See change: context-manager-kernel.
