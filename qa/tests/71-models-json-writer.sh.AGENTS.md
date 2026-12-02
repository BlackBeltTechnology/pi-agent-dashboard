# 71-models-json-writer.sh — index

L2 (#L01, #L02): store `writeModelsJsonBlock` via tsx in throwaway `PI_CODING_AGENT_DIR`; real `pi --list-models corp-llm` lists written added model; second process holds models.json lock 5 s → `provider_overrides.locked` < 3 s, sha256 unchanged. See change: add-provider-advanced-settings.
