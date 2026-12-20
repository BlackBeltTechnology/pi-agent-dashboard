# 78-alias-default-env-escape-hatch.sh — index

L2 (#A36): server started with `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1`, FP `planning:"faux/faux-1"`, config `defaultModel:"@planning"`; roles bridge absent from `packages[]`; `pi --mode rpc` (faux, no `--model`) `get_state` model ≠ `faux/faux-1`; exactly 1 `[default-model]` line naming `@planning`. Ports 18878/19878. Skips without pi / pi-dashboard / node. See change: extract-roles-from-core (task 8.11).
