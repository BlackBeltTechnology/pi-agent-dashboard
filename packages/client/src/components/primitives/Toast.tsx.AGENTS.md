# Toast.tsx — index

Canonical `ToastVariant = error\|warning\|success\|info\|neutral` (re-exported by `useAsyncAction`, referenced by `useMessageHandler`). `showToast(text, variant="neutral")` — default flipped error→neutral. `VARIANT_CLASSES` sources every tier from `--severity-*` triples; close (×) = variant `-fg`/70. See change: add-async-action-feedback, unify-message-severity-colors.

`ToastMessage.key` + `useToast().dismissToastByKey(key)`; a keyed `showToast` replaces an earlier toast with the same key. See change: ask-agent-file-access-in-chat.

`<Toast messages onDismiss>` is now a PASS-THROUGH: renders no DOM, mirrors `messages` into `notificationStack` under a per-instance owner (`noAutoDismiss` → `durationMs` 0, else 3000), routes × / timeout to `onDismiss`, removes its entries on unmount. 10 call sites unchanged. `VARIANT_CLASSES` moved to `NotificationStackHost.tsx`. `useToast` keyed `showToast` replaces in place (keeps the position). See change: addons-queue-strip-and-result-banners.

`useToast()` returns stable `showToast` / `dismissToast` / `dismissToastByKey`. See change: reduce-client-per-event-cost (D4).
