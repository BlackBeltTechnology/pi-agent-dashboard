# Static board: deck look

Exception (a) of the live-component rule applies: the surface is a rendered deck (three.js frames), not dashboard UI. There are no React components for the mock site to build.

- `index.html` shows eight fixture frames, three ways: today (`three` 0.160), the latest version untouched (0.188), and the latest version with the first tuning pass.
- Frames come from the planning spike: strategy-lab (dark, and forced light) and business-2031, 1280x720, `setTime(2)`.
- They show the direction only. The final frames are approved during implementation, before the golden images are committed (`design.md` D7).
