# PromptRail.tsx — index

Prompt rail left of the transcript. Exports `PromptRail` (memoized), `PromptRailHandle` `{refresh}`. Marks (neighbours share one under 5px), previous/next, preview in `LayerPortal`, `listbox` + empty `option` per entry (`aria-label` only, so copy skips them). Owns position state via `getView`; wheel forwarded to the scroller. Test-ids `prompt-rail[-track|-mark|-preview|-previous|-next]`. See change: add-chat-prompt-rail.
