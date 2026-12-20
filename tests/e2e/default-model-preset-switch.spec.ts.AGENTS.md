# default-model-preset-switch.spec.ts — index

L3 (#C2, #1358 divergence 1): `defaultModel:"@planning"`; presets created in UI, "Use this preset" in embedded Roles section → Default model trigger shows the new preset's model in the same document (window marker); Sessions row raw `@planning`; `GET /api/config` unchanged; divergence id listed. `roles-ref-echo` read with the editor open (Save keeps it open), model token only. Cleanup over REST: presets deleted, prior roles/active preset restored. See change: extract-roles-from-core (task 5.16).
