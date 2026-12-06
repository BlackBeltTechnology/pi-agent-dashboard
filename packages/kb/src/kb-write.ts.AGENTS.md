# kb-write.ts — index

Byte-preserving frontmatter writers for the annotation plane. `serializeKbSubtree` (canonical block style), `replaceKbSubtree` (replace only the `kb:` subtree or insert before the closing fence; CRLF/LF and BOM preserved), `setStatusLines` (`proposed` → approved/rejected on exact file lines), `addTopLevelType` (no-op when a `type` key exists). Pure string functions. See change: add-kb-semantic-annotation-plane.
