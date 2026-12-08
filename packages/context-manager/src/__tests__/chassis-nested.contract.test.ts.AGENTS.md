# chassis-nested.contract.test.ts — index

Nested calls (E35) on the real AgentSession with pi's `createCodemodeExtension` + `tools:["+codemode"]`: recording consumers get the nested `echo` event once (`parentToolCallId`, `<parent>/1`) plus the `codemode` event. Task 5.5. See change: context-manager-kernel.
