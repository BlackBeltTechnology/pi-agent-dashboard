# plugin-core-hooks.ts — index

Plugin→core hook contracts over the host service registry: `PROJECT_CONFIG_FILE_KEY_PREFIX` (`project.configFile.<id>` → `{rel}`), `TRUST_ENTRIES_KEY_PREFIX` (`access.trustEntries.<field>` → read-only provider) + types. See change: decouple-kb-plugin-core-hooks.

Known limit: the client Access page still lists a fixed set of stores (`ACCESS_STORES`, labels, aggregation), so a trust list from a plugin other than kb reaches the snapshot but is not rendered. The registry does not enforce per-key provider ownership for these two prefixes (last write wins). See change: decouple-kb-plugin-core-hooks.
