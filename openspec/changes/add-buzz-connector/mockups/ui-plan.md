# UI plan - Buzz connector

User-facing name: **Team messages**. "Buzz" names the service, in settings and help only.

| Surface | Built from | Tokens / contract rows | States |
|---|---|---|---|
| Entry in the notification center | bell and panel of `centralize-notification-center` | icon button (header), severity info dot, menu row | none, unread, not connected |
| Page `/buzz` (`shell-overlay-route`) | card recipe, filter chip, primary / secondary button, status pill, empty panel | `--bg-secondary`, `--bg-tertiary`, `--border-secondary`, `--accent-solid`, `--severity-*` | unread, all read, first run, offline, older skipped |
| Message box | input row, `SettingsActionError` | input, chip, primary button | writing, member picker, sending, sent, failed, over limit |
| Popup | `NotificationStackHost` (shipped) | none new | single, summary |
| Settings section | `SettingsItem`, `SettingsNotice`, `SettingsStatusPill`, `SettingsCopyButton`, field kit | none new | not set up, waiting for admission, online, access lost |

## Rules applied

- Visibility of status (Nielsen 1): the connection state is on the page and in settings; a message says sent only once Buzz accepted it.
- Error prevention (Nielsen 5): the sender identity is next to Send; a mention is picked, never guessed from typed text.
- Error recovery (Nielsen 9): a failed message keeps its text and offers Retry in place.
- One dominant action per view (Von Restorff): New message, or Send while a message box is open.
- Colour is never the only signal (WCAG 1.4.1): unread has a dot, bold sender and a word for assistive technology.
- Targets: 44 px on phones (WCAG 2.5.8 floor is 24 px).

## Decided by the user (2026-12-23)

1. Entry point: a section in the bell. A separate icon was rejected.
2. Page layout: inbox. Chat by channel was rejected: with mentions only it shows conversations with gaps.
