
Folder settings overlay passes `frame="window"` (no `opaqueBackdrop`), same window as Settings. See change: settings-fixes-r2. Wires `pipelineTrustStore.connect(onMessage, send)` eagerly (+ `clear()` when `ws === null`) and mounts lazy `PipelineTrustHost` as `pipelineTrustHost` beside `provisionPromptHost` in both returns. See change: dashboard-grant-pipeline-trust (task 4.1).
