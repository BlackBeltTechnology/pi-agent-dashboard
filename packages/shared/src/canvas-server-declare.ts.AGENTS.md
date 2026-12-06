# canvas-server-declare.ts — index

Shape rules for a bridge-announced server shared by bridge + server: `isValidAnnouncedPort` (int 1-65535), `isValidAnnouncedPath` (`/`-prefixed, ≤ 256, no `?`/`#`/control/`..`), `sanitizeAnnouncedTitle` (≤ 80, control chars stripped). See change: enable-remote-preview-origins-by-default.
