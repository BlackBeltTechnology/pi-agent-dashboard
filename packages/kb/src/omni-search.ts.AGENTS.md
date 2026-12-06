# omni-search.ts — index

`kb omni-search`: `omniSearch` ranks one model's `chunk` + `media` vectors by cosine (filters `modality`, `set`; stale chunks dropped), `renderOmniHits` → `rank<TAB>path[#t=s-e] :: modality/label`. CLI only, no agent tool. See change: add-omni-embedding-retrieval.
