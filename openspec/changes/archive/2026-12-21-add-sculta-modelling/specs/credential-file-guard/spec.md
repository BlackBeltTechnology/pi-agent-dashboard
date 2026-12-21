# Spec Delta

## MODIFIED Requirements

### Requirement: Text rules scan only command-bearing and path-like fields
The guard's text rules SHALL apply to every tool call, built-in, extension or MCP, but SHALL scan only string values, at any depth, held under a field named `command`, `script`, `code`, `args`, `url`, `path`, `paths`, `file`, `filePath`, `cwd`, `pattern`, `glob`, `out` or `input` (including strings in an array under such a field). String values under any other field name SHALL NOT be scanned.

#### Scenario: Non-command field of an extension tool not scanned
- **WHEN** an extension tool is called with a field `description` holding `~/.pi/dashboard/vault.json` and no scanned field naming a protected path
- **THEN** the credential guard does not block the call

#### Scenario: Output path list naming a credential file
- **WHEN** an MCP tool is called with `out: ["~/.pi/agent/auth.json"]`
- **THEN** the credential guard blocks the call
