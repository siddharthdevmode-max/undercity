# Systems Module

**Responsibility:** Game tick, nerve/energy regen, scheduled jobs, cooldowns.

**Owns:** tick state, regen timers, scheduled job definitions.

**Publishes:** `GAME_TICK`

**Subscribes to:** nothing (drives the clock, doesn't react to events).
