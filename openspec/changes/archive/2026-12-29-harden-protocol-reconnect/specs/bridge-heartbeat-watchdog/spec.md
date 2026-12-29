## ADDED Requirements

### Requirement: Time the process was not running is not silence

When a watchdog tick is late by at least one check interval, the watchdog SHALL exclude that lateness from the measured silence before it applies the threshold. Nothing could be received or answered while the host was suspended or the event loop was blocked. The threshold, check interval and reported `maxTickDriftMs` are unchanged. The reported `silentForMs` SHALL stay the real age of the last received frame.

#### Scenario: Laptop wakes with a healthy connection

- **GIVEN** an open connection and a host suspended for longer than the threshold
- **WHEN** the host resumes and the server answers the next heartbeat
- **THEN** the connection SHALL stay open and `onWatchdogFire` SHALL NOT be called

#### Scenario: The peer is gone after the wake

- **GIVEN** a host that was suspended
- **WHEN** no message arrives for the rest of the threshold with the process running
- **THEN** the watchdog SHALL force-close and reconnect, and `maxTickDriftMs` SHALL include the suspension
