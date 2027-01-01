# UI plan: command-line sign-in card

Surface: inline card in the session's chat, same shell as the other question cards (`ConfirmRenderer`). Tokens from root `ui-contract.md`; no new ones. Mock: `#2027-01-01-cli-sign-in-card`.

| Kind | Tools | Before the click | After the click |
|---|---|---|---|
| Code | `gh` | Code, "Copy code and open GitHub" | "Code copied. Paste it on GitHub's page." |
| Link | `npm` | "Open npm" | Waits; nothing to type |
| Code comes back | `gcloud` | "Open Google" | Field "Code from Google", Continue |
| Address comes back | `rclone`, `wrangler` | "Open Dropbox" | Explains the page that will not load; field "Address of the last page", Continue |

| State | Card says |
|---|---|
| Copy refused (common on plain HTTP) | "Couldn't copy. Type the code on GitHub's page." |
| Wrong code / wrong address | What is wrong and what to do, linked to the field |
| Under 2 minutes | time left in `--severity-warning-fg`, bold |
| Not sent (session disconnected) | "Not sent. Try again when the session is back." |
| Google login for apps | "This replaces the Google login that apps on <computer> share." |
| More access | "Allow more on GitHub" and the access by name |
| Signed in | "Signed in to <service> as <account> on <computer>"; without "as <account>" when the tool does not say |
| Tool gave up, agent still waits | "Time ran out." and "Get a new link" |
| Cancelled / failed | one line with the reason |
| Expired | one line with the reason and "Try again", which sends the agent a chat message |

## Rules

- **Nothing opens by itself.** The page opens only on a click, as a real link, so pop-up blockers and middle-click work.
- **One primary action at a time.** After it is used it becomes secondary; Continue takes over where something comes back.
- **The field appears after opening the page**, so nobody looks for a code they do not have yet.
- **Status in words**, never colour or spinner alone. Endings also have an icon.
- **Screen readers** hear status changes, not the countdown. (`OAuthFlowView` announces its countdown every second today; do not copy that.)
- **Touch:** 44 px targets on phones, 16 px text in fields so iOS does not zoom; the code can be selected by hand.
- **Motion:** the spinner stops with reduced motion.
- **No focus stealing** from a draft in the composer.

## Decided

2027-01-01, by the user: one button that copies the code and opens the page, not two numbered steps. The other three kinds (link, pasted code, pasted address) were accepted the same day. Also that day, after the spike: a sign-in that ran out of time can be retried (design.md D9).
