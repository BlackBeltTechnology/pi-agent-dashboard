# __tests__/client-locality.test.ts — index

`clientLocality` predicate decision table (E3: forwarded / via-only / loopback+Host / foreign Host / `::1` / IPv4-mapped / `127.0.0.2` / own LAN + IPv6 alt spelling / neighbour / container gateway), unparsable peer (E4), unfiltered interface provider under a loopback bind + 1 read per 30 s window (E5, P1). See change: add-client-environment-detection.
