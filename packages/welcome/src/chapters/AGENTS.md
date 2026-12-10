# DOX — packages/welcome/src/chapters

One lazy module per chapter + the registry. Add a chapter: see header of `registry.ts` (id → `en.ts` title key + parity → `<id>.tsx` → `LOADERS` entry). Chapter files are placeholders (`<h1>` only) until tasks 3.4–3.12. One row per file.

| File | Purpose |
|------|---------|
| `chat.tsx` | Chapter placeholder: Chat & controlling agents (3.9). See change: add-welcome-tutorial. |
| `connect-provider.tsx` | Chapter placeholder: Connect a provider (3.5). See change: add-welcome-tutorial. |
| `everyday.tsx` | Chapter placeholder: Everyday features (3.10). See change: add-welcome-tutorial. |
| `extensions.tsx` | Chapter placeholder: Extensions & plugins (3.9). See change: add-welcome-tutorial. |
| `first-project.tsx` | Chapter placeholder: Start your first project (3.7). See change: add-welcome-tutorial. |
| `kb-dox.tsx` | Chapter placeholder: Knowledge base & DOX (3.8). See change: add-welcome-tutorial. |
| `model-roles.tsx` | Chapter placeholder: Model roles (3.6). See change: add-welcome-tutorial. |
| `registry.ts` | `CHAPTER_IDS` (TOC order = spec order), `CHAPTERS` (`{id,titleKey,Component:lazy,isVisible}`), `visibleChapters(status)`. `remote` visible only when `status.features.remoteAccessSafe===true`. See change: add-welcome-tutorial. |
| `remote.tsx` | Chapter placeholder: Use it from anywhere (3.11); gated by status. See change: add-welcome-tutorial. |
| `troubleshooting.tsx` | Chapter placeholder: Troubleshooting (3.12). See change: add-welcome-tutorial. |
| `welcome.tsx` | Chapter placeholder: Welcome & anatomy (3.4). See change: add-welcome-tutorial. |
