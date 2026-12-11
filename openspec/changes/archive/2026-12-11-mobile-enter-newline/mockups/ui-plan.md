# UI plan: mobile-enter-newline

Live mocks (real `CommandInput`, shared `_composer/chat.tsx`): `2026-12-10-enter-key-phone/mock.tsx` (phone) and `2026-12-10-enter-key-desktop/mock.tsx` (desktop). Fixed rule, no setting.
Every value below is an existing token or a shipped class string. No new token.

| Surface | Part | Tokens / classes (shipped source) | States |
|---|---|---|---|
| Composer textarea (`CommandInput`) | Return on touch | unchanged classes; `enterKeyHint="enter"` on touch, `"send"` on desktop | desktop: Return sends · touch: Return = newline · list open: Return picks · composing (229): no send |
| Composer action cluster | mid-turn Send (every device) | send-button classes verbatim: `bg-[var(--text-primary)] text-[var(--bg-primary)]`, `min-w-[44px] min-h-[44px] rounded-lg`, glyph `mdiSendVariant`; `ml-1.5` extra gap from Stop; Stop stays filled | hidden: idle / empty draft / Stop escalated (aborting, force-stop) / no abort handler / `pendingIdle` · shown: working + Stop in first state + sendable draft (desktop and touch) |
| Composer footer hint (`composer-footer`) | first hint | `text-[11px] text-[var(--text-muted)]`, kbd `font-mono text-[10px] text-[var(--text-secondary)]` | desktop: `⏎ send · ⇧⏎ newline` · touch: `⏎ newline · ➤ send` |
| Side-thread composer (`BtwLane`) | Return | unchanged classes; `enterKeyHint` as the main composer | same rule as the main composer |

WCAG: targets stay 44×44 (2.5.5 / 2.5.8). Send and Stop differ by glyph and accessible name ("Send (steer)" / "Stop"), never colour alone (1.4.1).
