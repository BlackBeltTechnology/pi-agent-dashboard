// Part of the pi-blackhole fork; not upstream code.
/**
 * Global map of registered provider streams, renamed from upstream's
 * `Symbol.for("pi-blackhole:provider-streams")` so the fork never shares it
 * with an installed upstream (design B3). Lives in its own module because
 * `index.ts` and `om/provider-stream.ts` both read it, and upstream tests mock
 * `om/provider-stream.js` wholesale.
 */
export const PROVIDER_STREAMS_KEY = Symbol.for(
  "pi-dashboard.context-manager.blackhole.provider-streams.v1",
);
