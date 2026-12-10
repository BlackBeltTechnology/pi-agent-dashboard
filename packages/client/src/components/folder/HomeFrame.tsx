/**
 * Marker home page host: renders a folder's `.pi/home.json` page in an opaque-origin
 * iframe (`sandbox="allow-scripts"`, never `allow-same-origin`) and runs the v1
 * postMessage bridge to it.
 *
 *  - The PARENT fetches the entry document with its own credentials (cookie or
 *    paired-device bearer) and sets it as `srcdoc`; the frame is never pointed at a
 *    dashboard URL and cannot authenticate anything itself.
 *  - `{lang}` in the marker entry resolves from the app language; a missing language file
 *    (404) retries with the marker's `fallback`; nothing loadable → `onLoadFailed()` so the
 *    caller fails open to the directory home.
 *  - Frame → parent verbs go through `createHomeBridge` (source / envelope / schema / tier
 *    gating). Parent → frame: `theme` + `lang` (initial after `ready`, then live) and, for a
 *    first-party frame only, the allowlisted `status` snapshot.
 *  - Other-tier frames carry a persistent "Content from <dir>" label; their `spawn` is
 *    confirmed by the user first.
 *  - First-party `refreshShots` re-captures the tutorial's screenshots (or, with `reset`, restores the shipped
 *    ones) through `POST /api/welcome-shots/*`, shows the outcome as a notice, and remounts the frame so the new
 *    files are fetched.
 *
 * See change: add-welcome-tutorial (home-frame-bridge, directory-home-page specs).
 */
import { Confirm } from "@blackbelt-technology/pi-dashboard-client-utils/Confirm";
import {
  HOME_ASSET_MAX_BYTES,
  type HomeDialogId,
  type HomeParentMessage,
  type HomeStatusSnapshot,
  homeEnvelope,
  validateHomeAssetPath,
} from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import type { HomeMarker } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { publishRolesPrefill } from "@blackbelt-technology/pi-dashboard-shared/roles-prefill.js";
import { type FormEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type HomeStatusInputs, useHomeStatus } from "../../hooks/useHomeStatus.js";
import { fetchHomeFile } from "../../lib/api/folder-home-api.js";
import { refreshWelcomeShots, resetWelcomeShots } from "../../lib/api/welcome-shots-api.js";
import { createHomeBridge } from "../../lib/home/home-bridge.js";
import { withHomeFrameCsp } from "../../lib/home/home-frame-csp.js";
import { readHomeTheme, THEME_MUTATION_ATTRIBUTES } from "../../lib/home/home-theme.js";
import { describeRefreshResult, describeResetResult } from "../../lib/home/welcome-shots-notice.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import { useTrackedNavigate } from "../../lib/nav/useTrackedNavigate.js";
import { assignHomeSrcDoc } from "../../lib/security/trusted-types.js";
import { encodeFolderPath } from "../../lib/util/folder-encoding.js";
import type { SpawnFromHomeOpts } from "./DirectoryHomeView.js";

/** Entry documents are single-file builds with inlined JS/CSS; same ceiling as the server route. */
const ENTRY_MAX_BYTES = 20 * 1024 * 1024;

export interface HomeFrameProps {
  /** Marker directory (the folder route's cwd). */
  cwd: string;
  /** Server-issued id for `/api/home/:dirId/*`. */
  dirId: string;
  marker: HomeMarker;
  /** Server verdict: shipped welcome dir with a matching copy manifest. */
  firstParty: boolean;
  /** `handleSpawnSession`, called `(cwd, undefined, opts)` like the directory home. */
  onSpawnSession: (cwd: string, attachProposal?: string, opts?: SpawnFromHomeOpts) => string | undefined | void;
  /** `openDialog {id:"pin"}` hook (App's add-folders dialog). */
  onOpenPinDialog?: () => void;
  /** `openDialog {id:"pairing-qr"}` hook (App opens Settings › Remote access, which hosts QR pairing). */
  onOpenRemoteAccessDialog?: () => void;
  /** Dashboard-wide counts for the `status` snapshot. */
  statusInputs?: HomeStatusInputs;
  /** The entry (and its fallback) could not be loaded: render the directory home instead. */
  onLoadFailed: () => void;
}

function resolveEntries(marker: HomeMarker, language: string): string[] {
  if (!marker.entry.includes("{lang}")) return [marker.entry];
  const out = [marker.entry.replace("{lang}", language)];
  if (marker.fallback && marker.fallback !== language) out.push(marker.entry.replace("{lang}", marker.fallback));
  return out;
}

function Notice({ text }: { text: string | null }) {
  return text ? (
    <p role="status" data-testid="home-frame-notice" className="shrink-0 border-t border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
      {text}
    </p>
  ) : null;
}

/** Mounted for first-party frames only: owns the `status` data reads so other folders cost no requests. */
function HomeStatusPusher({ inputs, onStatus }: { inputs: HomeStatusInputs; onStatus: (s: HomeStatusSnapshot) => void }) {
  const status = useHomeStatus(inputs);
  useEffect(() => {
    if (status) onStatus(status);
  }, [status, onStatus]);
  return null;
}

function CompactPrompt({ cwd, onStart }: { cwd: string; onStart: (prompt: string) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onStart(text);
    setDraft("");
  };
  return (
    <form
      data-testid="home-frame-prompt"
      onSubmit={submit}
      className="flex shrink-0 items-center gap-2 border-t border-[var(--border-subtle)] px-3 py-2"
    >
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        aria-label={t("homeFrame.promptLabel", { dir: cwd }, `Prompt for a new session in ${cwd}`)}
        placeholder={t("homeFrame.promptPlaceholder", undefined, "Ask pi something in this folder…")}
        className="focus-ring min-w-0 flex-1 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
      />
      <button
        type="submit"
        disabled={draft.trim().length === 0}
        className="focus-ring rounded-lg bg-[var(--accent-blue)] px-3 py-1.5 text-sm text-white disabled:opacity-50"
      >
        {t("homeFrame.promptStart", undefined, "Start session")}
      </button>
    </form>
  );
}

export function HomeFrame({
  cwd,
  dirId,
  marker,
  firstParty,
  onSpawnSession,
  onOpenPinDialog,
  onOpenRemoteAccessDialog,
  statusInputs = { pinnedCount: 0, sessionCount: 0 },
  onLoadFailed,
}: HomeFrameProps) {
  const { t, language } = useI18n();
  const navigate = useTrackedNavigate();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [srcDoc, setSrcDoc] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<HomeStatusSnapshot | null>(null);
  // The one pending spawn confirmation of this frame. The ref is the source of truth (read synchronously by the
  // bridge handler), the state only renders it; a second request never replaces an open one.
  const [confirm, setConfirm] = useState<{ prompt: string; cwd: string } | null>(null);
  const confirmRef = useRef<{ prompt: string; cwd: string } | null>(null);
  const droppedSpawnLogged = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Bumped after a screenshot refresh / reset: remounts the frame (a new frame starts with an empty asset cache).
  const [frameNonce, setFrameNonce] = useState(0);
  const shotsBusy = useRef(false);
  const tier = firstParty ? "first-party" : "other";

  // Latest props for the long-lived bridge handlers.
  const latest = useRef({ onSpawnSession, onOpenPinDialog, onOpenRemoteAccessDialog, navigate, t, language });
  latest.current = { onSpawnSession, onOpenPinDialog, onOpenRemoteAccessDialog, navigate, t, language };

  const post = useCallback((msg: HomeParentMessage, transfer?: Transferable[]) => {
    const win = iframeRef.current?.contentWindow;
    // The frame has an opaque origin, so "*" is the only targetOrigin that reaches it; the
    // window is the one we created and only theme / lang / allowlisted status / asset bytes go out.
    if (win) win.postMessage(homeEnvelope(msg), "*", transfer ?? []);
  }, []);

  // Load the entry: language file, else the marker fallback, else fail open.
  const entriesKey = resolveEntries(marker, language).join("\u0000");
  // The entry files this page may resolve to: the `asset` verb is confined to their directories + `shots/`.
  const assetEntries = useMemo(() => entriesKey.split("\u0000"), [entriesKey]);
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    void (async () => {
      for (const entry of entriesKey.split("\u0000")) {
        const safe = validateHomeAssetPath(entry);
        if (!safe) continue;
        const res = await fetchHomeFile(dirId, safe, ENTRY_MAX_BYTES);
        if (cancelled) return;
        if (res.ok) {
          setSrcDoc(new TextDecoder("utf-8").decode(res.buffer));
          return;
        }
      }
      console.warn(`[home-frame] could not load the home page of ${cwd}; showing the directory home`);
      onLoadFailed();
    })();
    return () => {
      cancelled = true;
    };
  }, [dirId, cwd, entriesKey, onLoadFailed]);

  // Assign `srcdoc` as a property (React would stringify a TrustedHTML into a raw-string sink hit). A remount
  // (`frameNonce`) gets a fresh element, so it is re-assigned.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `frameNonce` re-runs this for the remounted frame element.
  useLayoutEffect(() => {
    const frame = iframeRef.current;
    if (!frame || srcDoc === null) return;
    // The no-network meta CSP goes first; `assignHomeSrcDoc` asserts the sandbox is exactly `allow-scripts`.
    assignHomeSrcDoc(frame, withHomeFrameCsp(srcDoc));
  }, [srcDoc, frameNonce]);

  // One refresh / reset at a time (the server enforces it too); the notice tells the user what happened.
  const runShots = useCallback(async (reset: boolean): Promise<void> => {
    if (shotsBusy.current) return;
    shotsBusy.current = true;
    const { t: tt, language: lang } = latest.current;
    setNotice(
      reset
        ? tt("homeFrame.shots.resetting", undefined, "Restoring the shipped screenshots…")
        : tt("homeFrame.shots.working", undefined, "Refreshing screenshots… this can take a minute or two."),
    );
    try {
      let changed: boolean;
      if (reset) {
        const result = await resetWelcomeShots();
        setNotice(describeResetResult(tt, result));
        changed = result.ok;
      } else {
        const result = await refreshWelcomeShots(lang);
        setNotice(describeRefreshResult(tt, result));
        changed = result.ok && result.produced > 0;
      }
      if (changed) {
        setReady(false);
        setFrameNonce((n) => n + 1);
      }
    } finally {
      shotsBusy.current = false;
    }
  }, []);

  const closeConfirm = useCallback(() => {
    confirmRef.current = null;
    setConfirm(null);
  }, []);

  const bridge = useMemo(
    () =>
      createHomeBridge({
        dir: cwd,
        selfEncodedCwd: encodeFolderPath(cwd),
        assetEntries,
        tier,
        getFrameWindow: () => iframeRef.current?.contentWindow ?? null,
        post,
        handlers: {
          onReady: () => setReady(true),
          navigate: (to) => latest.current.navigate(to),
          openDialog: (id: HomeDialogId) => {
            const l = latest.current;
            if (id === "providers-add") return l.navigate("/settings/providers");
            if (id === "package-install") return l.navigate("/settings/add-ons");
            const hook = id === "pin" ? l.onOpenPinDialog : l.onOpenRemoteAccessDialog;
            if (hook) hook();
            else setNotice(l.t("homeFrame.dialogUnavailable", undefined, "That dialog is not available here."));
          },
          spawn: (prompt, spawnCwd) => {
            latest.current.onSpawnSession(spawnCwd, undefined, { initialPrompt: prompt });
          },
          confirmSpawn: (req) => {
            // One pending request per frame: while a dialog is open a further `spawn` is dropped (logged once),
            // so the user can only confirm the prompt that was shown when the dialog opened.
            if (confirmRef.current) {
              if (!droppedSpawnLogged.current) {
                droppedSpawnLogged.current = true;
                console.warn(`[home-frame] dropped a new-session request from ${cwd}: a confirmation is already open`);
              }
              return;
            }
            confirmRef.current = req;
            setConfirm(req);
          },
          applyRolePreset: (roles) => {
            // Park the preset first, then open the page: the roles editor takes it on mount (or on the
            // event when already mounted) and stages it as UNSAVED picks. Nothing is saved here.
            publishRolesPrefill(roles);
            latest.current.navigate("/settings/default-model");
          },
          refreshShots: (reset) => void runShots(reset),
          fetchAsset: (path) => fetchHomeFile(dirId, path, HOME_ASSET_MAX_BYTES),
        },
      }),
    [cwd, dirId, assetEntries, tier, post, runShots],
  );

  useEffect(() => {
    const onMessage = (e: MessageEvent) => bridge.handleMessage({ source: e.source, data: e.data });
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [bridge]);

  // theme: initial after `ready`, then live on any change to the dashboard theme.
  useEffect(() => {
    if (!ready) return;
    let last = "";
    const push = () => {
      const payload = readHomeTheme();
      const sig = JSON.stringify(payload);
      if (sig === last) return;
      last = sig;
      post({ type: "theme", payload });
    };
    push();
    const observer = new MutationObserver(push);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: [...THEME_MUTATION_ATTRIBUTES] });
    return () => observer.disconnect();
  }, [ready, post]);

  // lang: initial after `ready`, then on change.
  useEffect(() => {
    if (ready) post({ type: "lang", payload: { lang: language } });
  }, [ready, language, post]);

  // status: first-party only.
  useEffect(() => {
    if (ready && firstParty && status) post({ type: "status", payload: status });
  }, [ready, firstParty, status, post]);

  const name = cwd.replace(/\/+$/, "").split("/").pop() || cwd;

  return (
    <div data-testid="home-frame" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!firstParty && (
        <div
          data-testid="home-frame-provenance"
          className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
        >
          {t("homeFrame.contentFrom", { dir: cwd }, `Content from ${cwd}`)}
        </div>
      )}
      {srcDoc === null ? (
        <div className="flex-1" aria-busy="true" data-testid="home-frame-loading" />
      ) : (
        <iframe
          key={frameNonce}
          ref={iframeRef}
          data-testid="home-frame-iframe"
          title={t("homeFrame.title", { name }, `Home page of ${name}`)}
          sandbox="allow-scripts"
          className="min-h-0 w-full flex-1 border-0"
        />
      )}
      <Notice text={notice} />
      {marker.showPrompt && (
        <CompactPrompt cwd={cwd} onStart={(prompt) => onSpawnSession(cwd, undefined, { initialPrompt: prompt })} />
      )}
      {firstParty && <HomeStatusPusher inputs={statusInputs} onStatus={setStatus} />}
      {confirm && (
        <Confirm
          open
          testId="home-frame-spawn-confirm"
          defaultFocus="cancel"
          title={t("homeFrame.spawnTitle", undefined, "Start a session from this page?")}
          message={t(
            "homeFrame.spawnMessage",
            { dir: confirm.cwd },
            `The page from ${confirm.cwd} asks to start a pi session with this prompt:`,
          )}
          body={
            <>
              <pre
                data-testid="home-frame-spawn-prompt"
                className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-[var(--bg-code)] p-2 text-xs text-[var(--text-primary)]"
              >
                {confirm.prompt}
              </pre>
              <p data-testid="home-frame-spawn-stats" className="mt-1 text-xs text-[var(--text-secondary)]">
                {t(
                  "homeFrame.spawnStats",
                  { chars: confirm.prompt.length, lines: confirm.prompt.split("\n").length },
                  `${confirm.prompt.length} characters, ${confirm.prompt.split("\n").length} lines`,
                )}
              </p>
            </>
          }
          confirmLabel={t("homeFrame.spawnConfirm", undefined, "Start session")}
          cancelLabel={t("common.cancel", undefined, "Cancel")}
          onConfirm={() => {
            const req = confirmRef.current ?? confirm;
            closeConfirm();
            onSpawnSession(req.cwd, undefined, { initialPrompt: req.prompt });
          }}
          onClose={closeConfirm}
        />
      )}
    </div>
  );
}
