# hidden-transcript-stream.spec.ts — index

Streams `coalesce-multiparagraph` into a subscribed session that is not on screen; waits for a frame with `coalescedFrom` (guard: the page declared what it shows and the server omitted snapshots); opens the session mid-stream, expects every paragraph once and no ghost live tail, then the same after a reload. See change: reduce-live-stream-bandwidth.
