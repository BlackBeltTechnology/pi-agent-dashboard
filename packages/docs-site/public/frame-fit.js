/*
 * Refines the scale of every recorded-frame wrapper: --s = wrapper width / display
 * width. The build already emits a per-capture @container ladder (right without
 * JS, a few px short between rungs); this makes it exact and follows resizes.
 * External 'self' script, no dependencies. See change: add-public-docs-animated-tutorials (design D1).
 */
(() => {
  const boxes = document.querySelectorAll(".frame-box[data-display-width]");
  const fit = (box) => {
    const dw = Number(box.dataset.displayWidth);
    const w = box.getBoundingClientRect().width;
    // A hidden wrapper (other viewport variant) measures 0: keep the ladder value.
    if (dw > 0 && w > 0) box.style.setProperty("--s", String(w / dw));
  };
  if (typeof ResizeObserver !== "function") {
    for (const box of boxes) fit(box);
    return;
  }
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) fit(e.target);
  });
  for (const box of boxes) ro.observe(box);
})();
