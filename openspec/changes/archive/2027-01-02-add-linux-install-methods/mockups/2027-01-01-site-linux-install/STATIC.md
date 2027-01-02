# Static board: Linux installs on the landing page

Exception (b) of the live-component rule applies: `site/index.html` is a hand-written static page, so there are no React components for the mock site to build.

- `today.html` and `linux-tab.html` hold the real `#download` and `#install` sections and the real stylesheet, copied from `site/index.html`.
- Decision: install commands get their own tab, not a box in the Desktop app tab. It started as "Linux RPM" and became "Linux" when .deb and AppImage were added.
- `?rpm=0` shows the page before the first signed RPM: every `data-needs="rpm"` element is hidden.
- Version 0.14.0 and the RPM sizes are examples.
