# frame-shortening.ts — index

Bridge frame cap (64 MiB). Exports `FRAME_CAP_BYTES`, `TEXT_PREFIX_CHARS`, `exceedsCap(data)`, `shortenCoreFrame(frame, originalBytes)`. Pure copy-on-write staged shortening of over-cap core `event_forward`: outside-`message.content` images → long strings → content images → content text → arrays; `imageTruncated:true`; envelope untouched; ≤ 2 serializations; else `withhold`. See change: bound-bridge-event-payloads.
