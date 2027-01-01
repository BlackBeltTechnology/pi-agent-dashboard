# Pi Dashboard Dictation Plugin

Built-in Pi Dashboard plugin: dictate into the message composer.

Audio is captured in the browser and never passes through the dashboard server.
The recognised text goes into the draft when you stop; it is never sent by itself.

| Engine | Where | Notes |
|---|---|---|
| Soniox | cloud | Needs an API key. The browser only gets a single-use key that expires within a minute. |
| tinyasr | on this device | WebAssembly. The dashboard server downloads the speech model once, after you ask for it. |

Microphones need HTTPS or `localhost`.

An engine is a descriptor (`src/shared/engines/`), a client half (`src/client/engines/`)
and a server half (`src/server/engines/`), plus one line in each of the two engine lists.

`vendor/tinyasr/` holds the WebAssembly builds of [tinyasr](https://github.com/dkaraush/tinyasr)
(Apache-2.0); `PROVENANCE.json` names the commit and hashes.

> **Bundled plugin.** This package ships inside the dashboard and is discovered at
> build time by a scan of `packages/*`, *not* from `node_modules`. Installing it
> standalone from npm does not activate it in an existing dashboard install.

## License

MIT — part of [pi-agent-dashboard](https://github.com/BlackBeltTechnology/pi-agent-dashboard).
