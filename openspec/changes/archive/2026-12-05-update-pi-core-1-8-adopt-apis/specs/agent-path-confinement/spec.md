## MODIFIED Requirements

### Requirement: Some agent-directory paths are asked about even for reads

A read of `<agentDir>/sessions` itself or `<agentDir>/sessions/**` (not the session's own session directory: the directory pi reports through `getSessionDir()` and the folder holding the session's transcript file, which differ on pi ≥ 1.8.0 for a session resumed from outside its default or custom directory), `<agentDir>/models.json`, `<agentDir>/mcp.json` or a `<name>.*` sibling of either SHALL NOT be admitted by any root or grant. `<agentDir>` is each of `~/.pi/agent`, `PI_CODING_AGENT_DIR` (when set) and pi's reported agent directory (`path-gate/index.ts:132`). Such a read SHALL be asked about, marked sensitive wherever it lies, offering only `Allow once` and `Deny`.

#### Scenario: Another project's session transcript is asked about
- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `~/.pi/agent/sessions/--w-other--/2026-10-30_abc.jsonl`
- **THEN** the operator SHALL be asked first, with the location marked sensitive and no always-allow offered

#### Scenario: The sessions directory itself is asked about
- **WHEN** the agent lists or reads the directory `~/.pi/agent/sessions`
- **THEN** the operator SHALL be asked first, with the location marked sensitive and no always-allow offered

#### Scenario: The session's own session directory stays readable
- **WHEN** the agent reads a file inside the session directory of its own session
- **THEN** the tool SHALL run without a prompt

#### Scenario: Provider and MCP configuration is asked about
- **WHEN** the agent reads `~/.pi/agent/models.json` or `~/.pi/agent/mcp.json`
- **THEN** the operator SHALL be asked first, and a denial SHALL block the read

#### Scenario: Other agent-directory reads stay silent
- **WHEN** the agent reads `~/.pi/agent/settings.json` or a loaded skill under `~/.pi/agent/skills/`
- **THEN** the tool SHALL run without a prompt

#### Scenario: Override directory is treated alike
- **GIVEN** `PI_CODING_AGENT_DIR` is `/srv/pi-agent`
- **WHEN** the agent reads `/srv/pi-agent/mcp.json`
- **THEN** the operator SHALL be asked first and the prompt SHALL mark it sensitive

#### Scenario: Both agent directories are covered when they differ
- **GIVEN** `PI_CODING_AGENT_DIR` is `/srv/pi-agent` and pi reports a third agent directory
- **WHEN** the agent reads `~/.pi/agent/mcp.json`, `/srv/pi-agent/mcp.json` or that third directory's `models.json`
- **THEN** the operator SHALL be asked first for each

#### Scenario: A workspace root above the agent directory does not admit it
- **GIVEN** the session's working directory, or its checkout root, is `$HOME` or a dotfiles repository containing `~/.pi/agent`
- **WHEN** the agent reads `~/.pi/agent/sessions/--w-other--/a.jsonl` or `~/.pi/agent/mcp.json`
- **THEN** the operator SHALL be asked first, with the location marked sensitive

#### Scenario: A persisted grant does not admit it
- **GIVEN** the path-grant store holds a directory that contains `/srv/pi-agent`
- **WHEN** the agent reads `/srv/pi-agent/models.json`
- **THEN** the operator SHALL be asked first

#### Scenario: No grant can be created for it
- **WHEN** the operator is asked about `/srv/pi-agent/mcp.json` and the gate computes the offer
- **THEN** the grant subject SHALL be treated as not grantable and no grant admission SHALL be attempted

#### Scenario: A resumed transcript's own folder stays readable
- **GIVEN** pi 1.8.0 resumed `~/.pi/agent/sessions/--w-old--/2026-10-30_abc.jsonl` in a session whose working directory is `/w/repo`, so pi reports `~/.pi/agent/sessions/--w-repo--/` as its session directory
- **WHEN** the agent reads `~/.pi/agent/sessions/--w-old--/2026-10-30_abc.jsonl`
- **THEN** the tool SHALL run without a prompt
