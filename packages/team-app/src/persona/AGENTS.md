# DOX — packages/team-app/src/persona

One row per file. See change: add-team-plugin.

| File | Purpose |
|------|---------|
| `PersonaEditor.tsx` | Create / edit / fork. Client mirrors the bounds (code points / bytes / ≥ 1 project), maps server field errors, slug retry on `slug_taken`, `full` only shared + single-user. Skills fieldset: catalog filtered by every ticked target (+ author on private), ineligible options disabled with `aria-describedby` reason, target change auto-unticks with announced note naming projects, empty catalog → admin hint linking `/skills`, member no field. See change: add-team-plugin, add-team-skill-access, upgrade-typescript-7. Constant / same-origin navigation sink carries a `client-sinks: allow — <reason>` annotation. See change: harden-client-sinks. |
