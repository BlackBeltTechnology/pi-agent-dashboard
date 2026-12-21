/**
 * Browser pane tab — the `editor-pane-tab` body for `browser:<instanceId>:<tabId>`
 * (change: add-browser-editor-pane-tab; successor of the `content-view`
 * LiveViewTile).
 *
 *  - subscribes to its relay tab's frames while mounted AND viewable, and
 *    unsubscribes on unmount / `detached` / the tab leaving the status list;
 *    leaving `detached` re-subscribes once without a remount;
 *  - renders the latest `browser_relay_frame` fitted (or 1:1), keeps the last
 *    frame visible while idle, and hides it when DevTools / no debugger session
 *    makes the tab non-viewable;
 *  - forwards Pointer Events (a tap is a click), wheel and keys as allowlisted
 *    `browser_relay_input`, with positions NORMALIZED to `[0,1]` of the frame;
 *  - offers a text-entry bridge so a phone's soft keyboard can type into the page;
 *  - asks the relay to size the remote viewport to the pane (≤ 2 req/s, 16 px
 *    dead-band) unless the agent owns emulation;
 *  - shows Done while a `browser-takeover` prompt for this instance is pending
 *    in the owning session, answering that same prompt;
 *  - in the Electron window registered as the instance's operator host (the
 *    carrier's "registered as H" and `instance.host === H`) every subscribe
 *    carries `local: true` and frames come from `browserHost.onFrame` (the tee
 *    in main), never from `browser_relay_frame`. A registration that lands (or
 *    ends) after the pane subscribed re-subscribes ONCE in the new mode, without
 *    an unsubscribe (the server keeps one subscription per socket+tab, mode =
 *    the latest subscribe). The server's `browser_host_tee` to the carrier — not
 *    this pane — drives `browserHost.tee`.
 *    See change: add-operator-browser-relay (D10).
 */
import {
  openExternalUrl,
  useClientEnvironment,
  usePluginMessage,
  usePluginSend,
  useSessionInteractiveRequests,
  useT,
} from "@blackbelt-technology/dashboard-plugin-runtime";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { EMBEDDED_BROWSER_PROFILE } from "../browser-host-ipc.js";
import type { BrowserRelayFrameMessage } from "../protocol.js";
import { reportPaneAction } from "./browser-api.js";
import { getBrowserHost } from "./browser-host.js";
import { useOperatorHostId } from "./operator-host-store.js";
import { findRelayTab, useRelayStatus } from "./relay-store.js";
import { parseBrowserTabPath } from "./tab-path.js";

export interface BrowserPaneTabProps {
  path: string;
  session: DashboardSession;
  isActive: boolean;
  onClose: () => void;
}

/** Resize requests: at most one per window, only past the dead-band. */
const RESIZE_THROTTLE_MS = 500;
const RESIZE_DEAD_BAND_PX = 16;
/** The idle strip shows only after the tab stayed `no-frames` this long (a static page stops repainting). */
const IDLE_NOTICE_DELAY_MS = 5000;

/** A position normalized to `[0,1]` of the given rect (the rendered image); `null` for a degenerate box. */
function normalize(rect: { left: number; top: number; width: number; height: number }, x: number, y: number) {
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height };
}

const BTN =
  "text-xs px-2 py-1 rounded border border-[var(--border-secondary)] hover:bg-[var(--bg-secondary)] disabled:opacity-50";

export function BrowserPaneTab({ path, session, isActive, onClose }: BrowserPaneTabProps): React.ReactElement {
  const t = useT();
  const send = usePluginSend();
  const status = useRelayStatus();

  const ref = parseBrowserTabPath(path);
  const found = ref ? findRelayTab(status, ref.instanceId, ref.tabId) : undefined;
  const tab = found?.tab;
  const registeredHostId = useOperatorHostId();
  // Native view + Pop out / Dock: only in the Electron shell (shared detection), and only for
  // an instance on THIS window's registered host (identity check below). Every other client
  // (browser tab, PWA, preload-less Electron document) gets the screencast viewer.
  // See change: add-electron-local-agent-browser (D3a, task 4.00).
  const { shell } = useClientEnvironment();
  const browserHost = shell === "electron" && registeredHostId !== null ? getBrowserHost() : undefined;
  const local = !!browserHost && !!found && found.instance.host === registeredHostId;
  const isEmbedded = local && found?.instance.profileDirectory === EMBEDDED_BROWSER_PROFILE;
  const [poppedOut, setPoppedOut] = useState(false);
  const localRef = useRef(local);
  localRef.current = local;
  const instanceId = ref?.instanceId ?? "";
  const tabId = ref?.tabId ?? -1;

  const [jpeg, setJpeg] = useState<string | null>(null);
  const [inputOn, setInputOn] = useState(true);
  const [fit, setFit] = useState(true);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const areaRef = useRef<HTMLDivElement | null>(null);

  usePluginMessage<BrowserRelayFrameMessage>("browser_relay_frame", (msg) => {
    if (!localRef.current && msg.instanceId === instanceId && msg.tabId === tabId) setJpeg(msg.jpegBase64);
  });

  // Local mode: frames arrive from main's tee, filtered to this (instance, tab).
  useEffect(() => {
    if (!local || !browserHost) return;
    return browserHost.onFrame((f) => {
      if (f.instanceId === instanceId && f.tabId === tabId && typeof f.jpegBase64 === "string") setJpeg(f.jpegBase64);
    });
  }, [local, browserHost, instanceId, tabId]);

  // Idle strip: shown only once `no-frames` has persisted; hidden at once on any other state.
  const noFrames = tab?.state === "no-frames";
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!noFrames) {
      setIdle(false);
      return;
    }
    const id = setTimeout(() => setIdle(true), IDLE_NOTICE_DELAY_MS);
    return () => clearTimeout(id);
  }, [noFrames]);

  const detached = tab?.state === "detached";
  const viewable = !!tab && !detached;
  const canInput = inputOn && viewable;
  const agentEmulation = tab?.agentEmulation === true;

  // Subscribe while active + viewable; cleanup = unsubscribe (unmount, detach,
  // tab gone). Leaving `detached` flips `viewable` → exactly one new subscribe.
  // `local` is read at subscribe time (ref) so a mode flip does not unsubscribe;
  // `subscribedLocal` is the mode of the live subscription (null = none).
  const subscribedLocal = useRef<boolean | null>(null);
  const subscribe = useCallback(
    (asLocal: boolean) => {
      subscribedLocal.current = asLocal;
      void send({ type: "browser_relay_subscribe", instanceId, tabId, ...(asLocal ? { local: true } : {}) });
    },
    [send, instanceId, tabId],
  );
  useEffect(() => {
    if (!viewable || !isActive) return;
    subscribe(localRef.current);
    return () => {
      subscribedLocal.current = null;
      void send({ type: "browser_relay_unsubscribe", instanceId, tabId });
    };
  }, [send, subscribe, instanceId, tabId, viewable, isActive]);
  // The carrier's registration ack landed (or ended) after we subscribed: once
  // more in the new mode, converging; never on mount (the effect above did it).
  useEffect(() => {
    if (subscribedLocal.current !== null && subscribedLocal.current !== local) subscribe(local);
  }, [local, subscribe]);

  const sendInput = useCallback(
    (payload: Record<string, unknown>) => {
      void send({ type: "browser_relay_input", instanceId, tabId, ...payload });
    },
    [send, instanceId, tabId],
  );

  // ── viewport follows the pane ────────────────────────────────────────────
  const resizeEnabled = canInput && !agentEmulation;
  // The viewport only follows the pane while resize is in effect; otherwise the
  // frame is scaled to the pane (Fit), whatever the 1:1 toggle says.
  const effectiveFit = fit || !resizeEnabled;
  const lastSent = useRef<{ w: number; h: number } | null>(null);
  const latest = useRef<{ w: number; h: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const el = areaRef.current;
    if (!resizeEnabled || !el || typeof ResizeObserver === "undefined") return;
    lastSent.current = null; // (re)entering resize mode re-asserts the size once
    const flush = () => {
      timer.current = null;
      const size = latest.current;
      if (!size) return;
      const prev = lastSent.current;
      if (prev && Math.abs(size.w - prev.w) < RESIZE_DEAD_BAND_PX && Math.abs(size.h - prev.h) < RESIZE_DEAD_BAND_PX) return;
      lastSent.current = size;
      sendInput({ kind: "resize", width: size.w, height: size.h });
    };
    const schedule = () => {
      if (timer.current === null) timer.current = setTimeout(flush, RESIZE_THROTTLE_MS);
    };
    const ro = new ResizeObserver((entries) => {
      const r = entries[entries.length - 1]?.contentRect;
      if (!r || r.width <= 0 || r.height <= 0) return;
      latest.current = { w: Math.round(r.width), h: Math.round(r.height) };
      schedule();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [resizeEnabled, sendInput]);

  // ── pointer / wheel / key ────────────────────────────────────────────────
  // Only the rendered image is a valid target: no image, or a position on the
  // letterbox (outside `[0,1]`), produces no input (the relay would refuse + audit it).
  const point = (clientX: number, clientY: number) => {
    const el = imgRef.current;
    const p = el ? normalize(el.getBoundingClientRect(), clientX, clientY) : null;
    return p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? p : null;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!canInput) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = point(e.clientX, e.clientY);
    if (p) sendInput({ kind: "mouse", x: p.x, y: p.y, action: "click", button: "left", clickCount: 1 });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!canInput || e.pointerType !== "mouse") return;
    const p = point(e.clientX, e.clientY);
    if (p) sendInput({ kind: "mouse", x: p.x, y: p.y, action: "move" });
  };
  const onWheel = (e: React.WheelEvent) => {
    if (!canInput) return;
    const p = point(e.clientX, e.clientY);
    if (p) sendInput({ kind: "scroll", x: p.x, y: p.y, deltaX: e.deltaX, deltaY: e.deltaY });
  };
  const onKey = (keyType: "keyDown" | "keyUp") => (e: React.KeyboardEvent) => {
    if (!canInput) return;
    // CDP inserts a character only when `text` is set. Ctrl+Alt is AltGr, so it keeps text.
    const typing = !e.metaKey && !(e.ctrlKey && !e.altKey);
    const text =
      keyType === "keyDown" && typing ? (e.key === "Enter" ? "\r" : [...e.key].length === 1 ? e.key : undefined) : undefined;
    sendInput({ kind: "key", keyType, key: e.key, code: e.code, ...(text !== undefined ? { text } : {}) });
  };

  // ── text-entry bridge (soft keyboards) ───────────────────────────────────
  const [bridgeValue, setBridgeValue] = useState("");
  const onBridgeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (canInput) for (const ch of Array.from(value)) sendInput({ kind: "key", keyType: "char", key: ch, text: ch });
    setBridgeValue(""); // never retained
  };
  const onBridgeKeyDown = (e: React.KeyboardEvent) => {
    if (!canInput) return;
    if (e.key === "Enter") sendInput({ kind: "key", keyType: "keyDown", key: "Enter", code: "Enter", text: "\r" });
    else if (e.key === "Backspace") sendInput({ kind: "key", keyType: "keyDown", key: "Backspace", code: "Backspace" });
    else if (e.key === "Tab") sendInput({ kind: "key", keyType: "keyDown", key: "Tab", code: "Tab" });
    else return;
    e.preventDefault();
  };

  // ── takeover Done ────────────────────────────────────────────────────────
  const requests = useSessionInteractiveRequests(session.id);
  const takeover = requests.find((r) => {
    const meta = r.params._pluginMeta;
    return r.status === "pending" && meta?.kind === "browser-takeover" && meta.instanceId === instanceId;
  });
  const [doneSent, setDoneSent] = useState<string | null>(null);
  const onDone = () => {
    if (!takeover || doneSent === takeover.requestId) return;
    setDoneSent(takeover.requestId);
    void send({
      type: "prompt_response",
      sessionId: session.id,
      promptId: takeover.requestId,
      answer: "true",
      source: "dashboard-browser-takeover",
    });
  };

  // ── render ───────────────────────────────────────────────────────────────
  // Embedded browser: show its native view over the frame area (it follows the pane's rect);
  // popped out / inactive / unmounted hands it back to its hidden window.
  const placeable = isEmbedded && !!tab && isActive && !poppedOut;
  useEffect(() => {
    const el = areaRef.current;
    if (!placeable || !browserHost || !el) return;
    let raf = 0;
    let last = "";
    const push = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const rect = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
      const key = JSON.stringify(rect);
      if (key === last || rect.width < 1 || rect.height < 1) return;
      last = key;
      void browserHost.embeddedPlace({ tabId, rect }).catch(() => undefined);
    };
    const sched = () => {
      if (!raf) raf = requestAnimationFrame(push);
    };
    const ro = new ResizeObserver(sched);
    ro.observe(el);
    window.addEventListener("resize", sched);
    window.addEventListener("scroll", sched, true);
    const poll = setInterval(sched, 400); // moves without a resize (split drag, layout shift)
    sched();
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(poll);
      ro.disconnect();
      window.removeEventListener("resize", sched);
      window.removeEventListener("scroll", sched, true);
      void browserHost.embeddedPlace({ tabId, rect: null }).catch(() => undefined);
    };
  }, [placeable, browserHost, tabId]);

  if (!ref || (status !== null && !tab)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-sm text-[var(--text-tertiary)]" data-testid="browser-pane-gone">
        <span>{t("paneTabGone", undefined, "This browser tab is no longer available")}</span>
        <button type="button" className={BTN} onClick={onClose}>
          {t("close", undefined, "Close")}
        </button>
      </div>
    );
  }

  const bringToFront = () => sendInput({ kind: "bringToFront" });
  const pageUrl = tab?.url ?? "";
  const canOpenExternal = /^https?:\/\//i.test(pageUrl);
  // Same URL only: the system browser gets no cookies or session from this view.
  const openExternal = () => {
    if (!canOpenExternal) return;
    openExternalUrl(pageUrl);
    reportPaneAction(instanceId, tabId, "open-external");
  };
  const togglePop = async () => {
    if (!browserHost) return;
    const r = await browserHost.embedded(poppedOut ? "dock" : "popOut").catch(() => null);
    if (!r?.ok) return;
    setPoppedOut(r.poppedOut === true);
    reportPaneAction(instanceId, tabId, r.poppedOut === true ? "pop-out" : "dock");
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="browser-pane-tab" data-instance={instanceId} data-tab={tabId}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border-primary)] px-2 py-1">
        <input
          readOnly
          aria-label={t("paneUrl", undefined, "Page address")}
          data-testid="browser-pane-url"
          value={tab?.url ?? ""}
          className="min-w-0 flex-1 rounded border border-[var(--border-secondary)] bg-transparent px-2 py-1 text-xs text-[var(--text-secondary)]"
        />
        <button type="button" data-testid="browser-pane-input-toggle" aria-pressed={inputOn} className={BTN} onClick={() => setInputOn((v) => !v)}>
          {inputOn ? t("inputOn", undefined, "Input: on") : t("inputOff", undefined, "Input: off")}
        </button>
        <button type="button" data-testid="browser-pane-fit-toggle" aria-pressed={effectiveFit} className={BTN} onClick={() => setFit((v) => !v)}>
          {effectiveFit ? t("fit", undefined, "Fit") : t("oneToOne", undefined, "1:1")}
        </button>
        <button type="button" data-testid="browser-pane-bring-to-front" className={BTN} disabled={!tab || detached} onClick={bringToFront}>
          {t("bringToFront", undefined, "Bring to front")}
        </button>
        {isEmbedded && (
          <button type="button" data-testid="browser-pane-pop" aria-pressed={poppedOut} className={BTN} onClick={() => void togglePop()}>
            {poppedOut ? t("dock", undefined, "Dock") : t("popOut", undefined, "Pop out")}
          </button>
        )}
        <button type="button" data-testid="browser-pane-open-external" className={BTN} disabled={!canOpenExternal} onClick={openExternal}>
          {t("openExternal", undefined, "Open in system browser")}
        </button>
        {takeover && (
          <button
            type="button"
            data-testid="browser-pane-done"
            className="text-xs px-2 py-1 rounded bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium disabled:opacity-50"
            disabled={doneSent === takeover.requestId}
            onClick={onDone}
          >
            {t("done", undefined, "Done ✓")}
          </button>
        )}
      </div>

      {idle && noFrames && (
        <div data-testid="browser-pane-idle" className="flex shrink-0 items-center gap-2 border-b border-[var(--border-primary)] px-2 py-0.5 text-[11px] text-[var(--text-tertiary)]">
          <span>{t("noFramesOverlay", undefined, "No repaints — tab may be idle or in the background")}</span>
          <button type="button" className={BTN} onClick={bringToFront}>
            {t("bringToFront", undefined, "Bring to front")}
          </button>
        </div>
      )}

      <div ref={areaRef} data-testid="browser-pane-frame-area" className={`relative min-h-0 flex-1 bg-black/5 ${effectiveFit ? "overflow-hidden" : "overflow-auto"}`}>
        <div
          ref={boxRef}
          tabIndex={0}
          data-testid="browser-pane-frame-box"
          className={`select-none outline-none ${effectiveFit ? "flex h-full w-full items-center justify-center" : "inline-block"}`}
          style={{ userSelect: "none", touchAction: "none" }}
          onPointerDown={(e) => {
            if (canInput) boxRef.current?.focus();
            if (e.pointerType === "mouse") e.preventDefault(); // no text selection / drag start
          }}
          onPointerUp={onPointerUp}
          onPointerMove={onPointerMove}
          onWheel={onWheel}
          onKeyDown={onKey("keyDown")}
          onKeyUp={onKey("keyUp")}
          onDragStart={(e) => e.preventDefault()}
        >
          {jpeg && viewable && (
            <img
              ref={imgRef}
              data-testid="browser-pane-frame"
              alt={t("frameAlt", undefined, "Live browser frame")}
              src={`data:image/jpeg;base64,${jpeg}`}
              className={`block select-none ${effectiveFit ? "max-h-full max-w-full object-contain" : ""}`}
              draggable={false}
            />
          )}
          {!jpeg && viewable && tab?.state !== "client-screencast-active" && (
            <div data-testid="browser-pane-waiting" className="p-3 text-[11px] text-[var(--text-tertiary)]">
              {t("waitingFrame", undefined, "Waiting for frames…")}
            </div>
          )}
          {viewable && tab?.state === "client-screencast-active" && !jpeg && (
            <div data-testid="browser-pane-agent-screencast" className="p-3 text-[11px] text-[var(--text-tertiary)]">
              {t("clientScreencast", undefined, "The agent is capturing this tab — no live view")}
            </div>
          )}
        </div>
        {detached && tab?.reason === "no-session" && (
          <div data-testid="browser-pane-nosession" className="absolute inset-0 flex items-center justify-center bg-[var(--bg-primary)]/90 p-3 text-center text-[11px] text-[var(--text-secondary)]">
            {t("noSessionOverlay", undefined, "Tab not viewable yet — the agent has not attached to it (extension pages cannot be viewed)")}
          </div>
        )}
        {detached && tab?.reason !== "no-session" && (
          <div data-testid="browser-pane-devtools" className="absolute inset-0 flex items-center justify-center bg-[var(--bg-primary)]/90 p-3 text-center text-[11px] text-[var(--text-secondary)]">
            {t("devtoolsOverlay", undefined, "DevTools open on this tab — close it to resume")}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--border-primary)] p-1">
        <input
          type="text"
          data-testid="browser-pane-text-bridge"
          aria-label={t("textBridge", undefined, "Type into the page")}
          placeholder={t("textBridge", undefined, "Type into the page")}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={!canInput}
          value={bridgeValue}
          onChange={onBridgeChange}
          onKeyDown={onBridgeKeyDown}
          className="w-full rounded border border-[var(--border-secondary)] bg-transparent px-2 py-1 text-xs"
        />
      </div>
    </div>
  );
}
