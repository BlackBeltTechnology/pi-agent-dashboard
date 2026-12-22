# scripts/jolteon-runtime/

cargo-about inputs used by `.github/workflows/jolteon-runtime.yml` (`cargo about generate` → `THIRD-PARTY-LICENSES.html` in each Jolteon archive).

| File | Purpose |
|------|---------|
| `about.hbs` | Handlebars HTML template: `overview` list + per-licence `used_by` crates + text. See change: add-sculta-modelling. |
| `about.toml` | `accepted` licence list (MIT, Apache-2.0, BSD-2/3, ISC, Unicode-3.0, Zlib, …). Unlisted licence fails the build → new upstream dep gets reviewed. See change: add-sculta-modelling. |
