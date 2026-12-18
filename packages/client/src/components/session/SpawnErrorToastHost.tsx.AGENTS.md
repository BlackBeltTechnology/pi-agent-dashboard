# SpawnErrorToastHost.tsx — index

App-level toast container for off-screen `spawn_error` events. Subscribes to `spawn-error-toast-bus` singleton on mount. Mounted in `App.tsx` next to existing `<Toast>`. Renders red toast cards top-right; dismiss button calls `dismissSpawnErrorToast(id)`. Testid `spawn-error-toast-host` + `spawn-error-toast-<id>`. See change: harden-worktree-spawn.

Now renders no DOM: pushes each bus item into `notificationStack` (owner `spawn-error`, key = request id else item id, sticky; the bus owns the 10 s timer). See change: addons-queue-strip-and-result-banners.
