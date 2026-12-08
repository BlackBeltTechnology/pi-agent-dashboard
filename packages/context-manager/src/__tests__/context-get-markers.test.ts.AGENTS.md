# context-get-markers.test.ts — index

`context_get` markers (E40): lesson `b.md` `## X`,`## Y` + unknown section → section-missing marker listing X,Y; `a.md` under both lessons roots → candidate list `details {found:false, candidates:2}`, candidate passes back; docs text+`details` byte-equal `kb_get`. Task 9.9c. See change: context-manager-kernel. `neighbors` with ambiguous/qualified/section-missing refs resolves like fetch (r3 B6).
