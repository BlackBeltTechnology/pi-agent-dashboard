# alias-registry.test.tsx — index

Browser alias registry: registry halves of A15 / C5 / C8 (no provider → `[]` + tab hidden; resolving before first snapshot; delivered snapshot renders the 1.11 `role-ref` golden; 50 identical notifications without snapshot warnings), ref-level precedence, one provider per prefix. See change: extract-roles-from-core (task 2.4).

P5: `aliasScope()` null without provider/scope, follows provider, scope-only change bumps version once, disabled plugin → null. See change: extract-roles-from-core (task 5.3).
