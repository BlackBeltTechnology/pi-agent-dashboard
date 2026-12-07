# chassis.test.ts — index

Composition (E8): orders 10/20 whatever the bind order, `details` = order-20 return, next consumer sees updated result, no change → `undefined`; `tool_call` first block stops; ties keep bind order; other hooks dispatched with event+ctx; replace-by-owner; bound-before-event snapshot; refused session dispatches nothing. Task 5.1. See change: context-manager-kernel.
