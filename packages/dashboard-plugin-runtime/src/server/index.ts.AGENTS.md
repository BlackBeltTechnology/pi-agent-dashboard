# index.ts — index

Server-side barrel for `@blackbelt-technology/dashboard-plugin-runtime/server`. Re-exports `loader`, `server-context`, `ws-route-registry`, `plugin-status-store`, `config-validator`, `requirement-probes`, `service-probes/model-proxy`, plus pure-TS `../dependency-graph` (avoids pulling React-y main barrel). Also re-exports `client-registry-set`, `build-metadata`, `build-declaration-sdk` (the shared plugin-set selector + served-artifact declaration). See change: add-served-build-coherence-and-hash-parity. Re-exports `fixture-gate` + `loopback-callback`. See change: expose-plugin-credential-and-oauth-seams. Re-exports `first-party`. See change: promote-model-roles-settings. Re-exports `app-mount`. See change: add-plugin-capability-routes. Re-exports `file-validator-pool`, `file-validator-registry`. See change: add-editor-pane-file-handlers. → see `index.ts.AGENTS.md` Re-exports `plugin-service-registry`. See change: harden-git-terminal-plugin-boundaries (D16).
- Re-exports `workspace-declarations.js`. See change: externalize-flows-and-subagents (phase 7).

Also re-exports `alias-provider-registry.js` and `providers-file.js`. See change: extract-roles-from-core.
