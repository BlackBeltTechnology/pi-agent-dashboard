/*
 * Walk player. External 'self' module, no dependencies, no inline script.
 *
 * Takes over every `.walk-fig[data-walk]` (rendered by Walk.astro): the page
 * already shows the first frame and the caption <ol> without JS; this adds
 *   - two stacked iframes (double buffer: the next frame loads hidden, then swaps),
 *   - a pointer, a ring and a caption bubble placed from the recorded focus box,
 *     scaled by wrapperRect.width / displayWidth,
 *   - Pause/Play, Previous step, Next step buttons,
 * and plays: 2.5 s per step, 4 s on the outcome frame (pointer travel included), loop.
 *
 * Theme: follows html[data-theme] (MutationObserver), same step, other theme's frame.
 * Reduced motion: starts paused, no pointer transitions, steps only on button use.
 * Narrow screens (< 768px): when the walk has a mobile still, the desktop player is
 * hidden by CSS and stays idle; otherwise it keeps playing the scaled desktop frames.
 *
 * See change: add-public-docs-animated-tutorials (design D5).
 */

const STEP_MS = 2500;
const OUTCOME_MS = 4000;
const NARROW = "(max-width: 767px)";

const el = (tag, cls, attrs) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};

function docsTheme() {
  const t = document.documentElement.dataset.theme;
  if (t === "light" || t === "dark") return t;
  return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

class WalkPlayer {
  constructor(fig) {
    this.fig = fig;
    this.data = JSON.parse(fig.dataset.walk);
    this.steps = this.data.steps;
    this.last = this.steps.length - 1; // the outcome frame
    this.stageBox = fig.querySelector(".walk-stage");
    this.desktop = fig.querySelector(".frame-vp-desktop");
    this.hasMobile = fig.classList.contains("frame-has-mobile");
    this.narrow = matchMedia(NARROW);
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)");
    this.ready = false;
    this.inView = false;
    this.paused = this.reduced.matches;
    this.idx = 0;
    this.token = 0;
    this.timer = 0;
    this.front = 0;
    this.placed = false;

    this.narrow.addEventListener("change", () => this.sync());
    this.reduced.addEventListener("change", () => this.applyMotion());
    new MutationObserver(() => this.onTheme()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => this.onTheme());

    if (typeof IntersectionObserver === "function") {
      new IntersectionObserver((entries) => {
        this.inView = entries[entries.length - 1].isIntersecting;
        this.sync();
      }, { rootMargin: "200px" }).observe(this.stageBox);
    } else {
      this.inView = true;
      this.sync();
    }
  }

  /** The desktop player is not shown (a mobile still replaces it). */
  get suspended() {
    return this.hasMobile && this.narrow.matches;
  }

  get running() {
    return this.ready && !this.paused && this.inView && !this.suspended;
  }

  /** Initialise on first need, then start/stop the clock to match the state. */
  sync() {
    if (!this.ready && this.inView && !this.suspended) this.init();
    if (!this.ready) return;
    if (this.running) {
      if (!this.timer) this.schedule();
    } else {
      this.stopClock();
    }
  }

  init() {
    this.ready = true;
    const model = this.stageBox.querySelector("iframe");
    const buffer = () => {
      const f = el("iframe", "frame-ifr walk-buf", {
        sandbox: "allow-same-origin",
        tabindex: "-1",
        title: model.getAttribute("title") || "",
        width: String(this.data.width),
        height: String(this.data.height),
      });
      f.url = "";
      f.promise = Promise.resolve();
      return f;
    };
    this.live = el("div", "walk-live");
    this.bufs = [buffer(), buffer()];
    for (const b of this.bufs) this.live.append(b);
    this.ring = el("div", "walk-ring", { "aria-hidden": "true" });
    this.pointer = el("div", "walk-pointer", { "aria-hidden": "true" });
    this.pointer.innerHTML =
      '<svg viewBox="0 0 14 20" width="14" height="20" focusable="false"><path d="M0 0 L0 17 L4.5 12.5 L8 20 L11 18.7 L7.7 11.5 L14 11.5 Z"/></svg>';
    this.caption = el("div", "walk-caption", { "aria-hidden": "true" });
    this.stageBox.append(this.live, this.ring, this.caption, this.pointer);
    this.fig.classList.add("walk-live-on");
    this.buildControls();
    new ResizeObserver(() => this.place(true)).observe(this.stageBox);
    this.applyMotion();
    void this.show(0);
  }

  buildControls() {
    const bar = el("div", "walk-controls", { role: "group", "aria-label": "Walk controls" });
    const button = (label, onClick) => {
      const b = el("button", "walk-btn", { type: "button" });
      b.textContent = label;
      b.addEventListener("click", onClick);
      return b;
    };
    this.playBtn = button(this.paused ? "Play" : "Pause", () => this.toggle());
    const prev = button("Previous step", () => this.go(this.idx - 1));
    const next = button("Next step", () => this.go(this.idx + 1));
    bar.append(this.playBtn, prev, next);
    this.desktop.append(bar);
  }

  applyMotion() {
    if (!this.ready) return;
    const d = this.reduced.matches ? "0s" : "";
    for (const node of [this.pointer, this.ring, this.caption]) node.style.transitionDuration = d;
  }

  url(i) {
    return this.steps[((i % this.steps.length) + this.steps.length) % this.steps.length][docsTheme()];
  }

  /** Load `url` into a buffer once; resolves when the frame document has loaded. */
  load(buf, url) {
    if (buf.url === url) return buf.promise;
    buf.url = url;
    buf.promise = new Promise((resolve) => {
      const done = () => {
        buf.removeEventListener("load", done);
        buf.removeEventListener("error", done);
        resolve();
      };
      buf.addEventListener("load", done);
      buf.addEventListener("error", done);
      buf.src = url;
    });
    return buf.promise;
  }

  /** Show step i: swap the (pre-loaded) back buffer in, place the overlay, start the hold. */
  async show(i) {
    const n = this.steps.length;
    const idx = ((i % n) + n) % n;
    const token = ++this.token;
    this.idx = idx;
    this.stopClock();
    const url = this.url(idx);
    const front = this.bufs[this.front];
    if (front.url === url) {
      await front.promise;
    } else {
      const back = this.bufs[1 - this.front];
      await this.load(back, url);
      if (token !== this.token) return;
      this.front = 1 - this.front;
      this.bufs.forEach((b, k) => b.classList.toggle("is-front", k === this.front));
    }
    if (token !== this.token) return;
    this.updateUi();
    this.place(!this.placed); // first placement jumps, later ones travel
    this.placed = true;
    if (this.running) this.schedule();
    // Prefetch the next frame into the hidden buffer so the next swap is instant.
    this.load(this.bufs[1 - this.front], this.url(idx + 1));
  }

  schedule() {
    this.stopClock();
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      void this.show(this.idx + 1);
    }, this.idx === this.last ? OUTCOME_MS : STEP_MS);
  }

  stopClock() {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = 0;
  }

  toggle() {
    this.paused = !this.paused;
    this.playBtn.textContent = this.paused ? "Play" : "Pause";
    this.sync();
  }

  go(i) {
    void this.show(i);
  }

  onTheme() {
    if (this.ready) void this.show(this.idx);
  }

  updateUi() {
    const outcome = this.idx === this.last;
    const text = this.steps[this.idx].caption;
    this.caption.classList.toggle("is-outcome", outcome);
    this.caption.replaceChildren();
    if (!outcome) {
      const n = el("span", "walk-caption-n");
      n.textContent = `${this.idx + 1}/${this.last}`;
      this.caption.append(n, " ");
    }
    const t = el("span", "walk-caption-t");
    t.textContent = text;
    this.caption.append(t);
    this.fig.querySelectorAll(".walk-captions > li").forEach((li, k) => {
      if (k === this.idx) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }

  /** Position pointer, ring and caption from the focus box, scaled to the wrapper's current width. */
  place(instant) {
    if (!this.ready) return;
    const rect = this.stageBox.getBoundingClientRect();
    if (rect.width === 0) return; // not displayed
    const s = rect.width / this.data.displayWidth;
    const crop = this.data.crop || { x: 0, y: 0 };
    const focus = this.steps[this.idx].focus;
    const nodes = [this.pointer, this.ring, this.caption];
    const restore = this.reduced.matches ? "0s" : "";
    if (instant) for (const node of nodes) node.style.transitionDuration = "0s";

    let box = null;
    if (focus) {
      box = { x: (focus.x - crop.x) * s, y: (focus.y - crop.y) * s, w: focus.w * s, h: focus.h * s };
      this.ring.style.opacity = "1";
      this.ring.style.width = `${box.w}px`;
      this.ring.style.height = `${box.h}px`;
      this.ring.style.transform = `translate(${box.x}px, ${box.y}px)`;
      this.pointer.style.opacity = "1";
      // Pointer tip lands on the centre of the target box.
      this.pointer.style.transform = `translate(${box.x + box.w / 2}px, ${box.y + box.h / 2}px)`;
    } else {
      this.ring.style.opacity = "0";
      this.pointer.style.opacity = "0";
    }

    const capW = this.caption.offsetWidth;
    const capH = this.caption.offsetHeight;
    const pad = 8;
    let x = (rect.width - capW) / 2;
    let y = rect.height - capH - 16;
    if (box) {
      x = box.x + box.w / 2 - capW / 2;
      y = box.y + box.h + 14;
      if (y + capH > rect.height - pad) y = box.y - capH - 14;
    }
    x = Math.max(pad, Math.min(x, rect.width - capW - pad));
    y = Math.max(pad, Math.min(y, rect.height - capH - pad));
    this.caption.style.transform = `translate(${x}px, ${y}px)`;

    if (instant) {
      void this.stageBox.offsetWidth; // flush so the transform jumps instead of animating
      for (const node of nodes) node.style.transitionDuration = restore;
    }
  }
}

for (const fig of document.querySelectorAll(".walk-fig[data-walk]")) new WalkPlayer(fig);
