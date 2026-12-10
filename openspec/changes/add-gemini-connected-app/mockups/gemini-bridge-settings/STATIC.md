# Static board: gemini-bridge-settings

Exception (b) of the live-component rule applies. The surface is an Android Jetpack Compose app (`packages/gemini-bridge-android/`, planned). It has no React components the mock site could build, so this is a static HTML approximation of Material 3. On device, Material You dynamic colour replaces the baseline palette.

- `index.html` contains four phone frames: first run, server list, add server (http refused), and edit server (connection test: connected / rejected / unreachable). There is a Light/Dark switch.
- `style.css` holds the Material 3 baseline tokens (light + dark). It references `ui-contract.tokens.json` (`init_ui_contract{system:"material-3"}`).
- Serve with `serve_mockup{dir: "openspec/changes/add-gemini-connected-app/mockups/gemini-bridge-settings"}`.

Hostnames are placeholders (`tail1a2b3c.ts.net`). No real tailnet or token appears here.
