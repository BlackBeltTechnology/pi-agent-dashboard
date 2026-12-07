// @ts-nocheck — a classic browser script (DOM globals); not part of the Node type graph.
/* Mock-site boot guard (classic script, no imports/exports, ES2017-safe).
 * Served at <base>__mock/boot-guard.js, loaded ahead of the module entry.
 * Scope: FIRST LOAD only. Once #root has children, the guard goes silent.
 * Before that it detects module/preload load failures, early errors and a
 * stalled entry, shows ONE diagnostic panel, and reports to <base>__mock/client-error.
 * A load failure reloads once (?__mock_retry=1) when the optimizer just re-bundled
 * (or health is unreadable). Never touches sessionStorage/localStorage (opaque frames throw). */
(function () {
  "use strict";
  try {
    var w = window;
    var d = document;
    var WATCHDOG_MS = 10000;
    var started = Date.now();
    var mounted = false;
    var reloading = false;
    var loadHandled = false;
    var panel = null;
    var entrySettled = false;
    var watchdogDue = false;
    var entryFound = false;
    var observer = null;
    var poll = null;

    var base;
    try {
      base = new URL("../", d.currentScript.src).href;
    } catch {
      base = new URL("./", w.location.href).href;
    }
    var retry = false;
    try {
      retry = new URL(w.location.href).searchParams.get("__mock_retry") === "1";
    } catch {}

    function noop() {}

    // ---- report (best effort, CORS-simple request) ----
    function report(kind, message, status) {
      try {
        var payload = { kind: kind, message: String(message || "").slice(0, 500), retry: retry };
        if (status) payload.status = status;
        var body = JSON.stringify(payload);
        var url = `${base}__mock/client-error`;
        try {
          var p = w.fetch(url, {
            method: "POST",
            mode: "no-cors",
            keepalive: true,
            headers: { "content-type": "text/plain" },
            body: body,
          });
          if (p?.catch) p.catch(noop);
        } catch {
          if (w.navigator?.sendBeacon) {
            w.navigator.sendBeacon(url, new Blob([body], { type: "text/plain" }));
          }
        }
      } catch {}
    }

    // ---- panel ----
    function statusFor(url) {
      try {
        var list = w.performance.getEntriesByType("resource");
        for (var i = list.length - 1; i >= 0; i--) {
          if (list[i].name === url && typeof list[i].responseStatus === "number" && list[i].responseStatus > 0) {
            return list[i].responseStatus;
          }
        }
      } catch {}
      return 0;
    }

    function copyViaTextarea(text) {
      try {
        var ta = d.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
        d.body.appendChild(ta);
        ta.select();
        d.execCommand("copy");
        d.body.removeChild(ta);
      } catch {}
    }

    function copyText(text) {
      try {
        // A rejected clipboard write (permission denied, insecure context) falls back to the textarea route.
        w.navigator.clipboard.writeText(text).catch(function () { copyViaTextarea(text); });
        return;
      } catch {}
      copyViaTextarea(text);
    }

    function button(label, onClick) {
      var b = d.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText =
        "font:inherit;padding:6px 12px;margin:8px 8px 0 0;border-radius:4px;cursor:pointer;" +
        "border:1px solid #888;background:#333;color:#fff";
      b.addEventListener("click", onClick);
      return b;
    }

    function showPanel(message, status) {
      try {
        if (panel || mounted || reloading) return;
        var text = String(message || "A module failed to load");
        var details = JSON.stringify({ message: text, status: status || undefined, url: w.location.href, retry: retry });
        var el = d.createElement("div");
        el.id = "__mock_boot_panel";
        el.setAttribute("role", "alert");
        el.style.cssText =
          "position:fixed;left:8px;right:8px;bottom:8px;max-width:480px;box-sizing:border-box;" +
          "z-index:2147483647;padding:12px 16px;border-radius:8px;border:1px solid #888;" +
          "background:#1e1e1e;color:#f5f5f5;font:14px/1.4 system-ui,sans-serif;" +
          "box-shadow:0 4px 16px rgba(0,0,0,.4);overflow-wrap:anywhere";
        var h = d.createElement("strong");
        h.textContent = "Mock site failed to start";
        var m = d.createElement("p");
        m.style.margin = "8px 0 0";
        m.textContent = text;
        el.appendChild(h);
        el.appendChild(m);
        if (status) {
          var s = d.createElement("p");
          s.style.margin = "4px 0 0";
          s.textContent = `HTTP status: ${status}`;
          el.appendChild(s);
        }
        el.appendChild(button("Copy details", function () { copyText(details); }));
        el.appendChild(button("Reload", function () { w.location.reload(); }));
        (d.body || d.documentElement).appendChild(el);
        panel = el;
      } catch {}
    }

    // ---- failure handling ----
    function reloadOnce() {
      reloading = true;
      var u = new URL(w.location.href);
      u.searchParams.set("__mock_retry", "1");
      // Test seam: jsdom's location.replace cannot be spied.
      (w.__mockSiteReplace || function (url) { w.location.replace(url); })(u.href);
    }

    function loadFailure(message, resourceUrl) {
      if (mounted || loadHandled) return;
      loadHandled = true;
      var status = resourceUrl ? statusFor(resourceUrl) : 0;
      report("load", message, status);
      if (retry) return showPanel(message, status);
      var outdated = true; // unreadable health => assume stale optimizer, retry once
      var done = function () {
        if (mounted) return;
        if (outdated) reloadOnce();
        else showPanel(message, status);
      };
      try {
        // Bounded: a hung health request must not leave the page blank forever (no panel, no reload).
        var ctl = typeof w.AbortController === "function" ? new w.AbortController() : null;
        if (ctl) setTimeout(function () { ctl.abort(); }, 3000);
        void w
          .fetch(`${base}__mock/health`, ctl ? { cache: "no-store", signal: ctl.signal } : { cache: "no-store" })
          .then(function (r) {
            if (!r.ok) throw new Error(`health ${r.status}`);
            return r.json();
          })
          .then(function (j) {
            var v = j?.optimizer?.recentOutdated;
            if (typeof v === "boolean") outdated = v;
          })
          .catch(noop)
          .then(done);
      } catch {
        done();
      }
    }

    function earlyError(kind, message) {
      if (mounted) return;
      report(kind, message);
      showPanel(message);
    }

    // ---- mount detection ----
    function onMounted() {
      if (mounted) return;
      mounted = true;
      if (observer) observer.disconnect();
      if (poll) clearInterval(poll);
      if (panel && panel.parentNode) panel.parentNode.removeChild(panel); // an early error may have raised the panel; the app is up now
      panel = null;
      report("mounted", "");
    }

    function checkMounted() {
      try {
        var root = d.getElementById("root");
        if (!root) return;
        if (root.childNodes.length > 0) return onMounted();
        if (!observer && typeof MutationObserver === "function") {
          observer = new MutationObserver(checkMounted);
          observer.observe(root, { childList: true });
        }
      } catch {}
    }

    // ---- watchdog ----
    function evaluateWatchdog() {
      if (!mounted && entryFound && entrySettled && watchdogDue && Date.now() - started >= WATCHDOG_MS) {
        report("load", "The module entry loaded but the app did not mount");
        showPanel("The app did not start: the module entry finished loading but nothing rendered.");
      }
    }

    function startWatchdog() {
      try {
        var el = d.querySelector("script[type=module][src]");
        if (!el) return;
        entryFound = true;
        var settle = function () {
          entrySettled = true;
          evaluateWatchdog();
        };
        w.fetch(el.src, { mode: "no-cors" }).then(settle, settle);
      } catch {}
    }

    // ---- wiring ----
    w.addEventListener(
      "error",
      function (e) {
        try {
          if (mounted) return;
          var t = e.target;
          if (t && t !== w && t.nodeType === 1) {
            var tag = t.tagName;
            var isModule = tag === "SCRIPT" && t.type === "module";
            var isPreload = tag === "LINK" && /(^|\s)modulepreload(\s|$)/.test(t.getAttribute("rel") || "");
            if (isModule || isPreload) loadFailure(`A module failed to load: ${t.src || t.href || ""}`, t.src || t.href);
            return; // img and other resources are not our concern
          }
          earlyError("error", e.message || "Script error");
        } catch {}
      },
      true,
    );
    w.addEventListener("vite:preloadError", function () {
      try { loadFailure("A module failed to load (vite:preloadError)"); } catch {}
    });
    w.addEventListener("unhandledrejection", function (e) {
      try {
        var r = e.reason;
        earlyError("unhandledrejection", (r?.message) || String(r));
      } catch {}
    });

    setTimeout(function () {
      watchdogDue = true;
      evaluateWatchdog();
    }, WATCHDOG_MS);

    poll = setInterval(checkMounted, 250);
    var onReady = function () {
      checkMounted();
      startWatchdog();
    };
    if (d.readyState === "loading") d.addEventListener("DOMContentLoaded", onReady);
    else onReady();
  } catch {}
})();
