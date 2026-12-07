# chassis-reload.test.ts — index

Reload (E11): `/reload` twice on the fake runner → one entry per owner per hook, one reindex for a markdown write; kernel keeps one handler per hook; `session_shutdown` reaches consumers before entries drop. Task 5.3. See change: context-manager-kernel.
