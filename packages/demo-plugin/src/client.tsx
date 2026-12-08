/**
 * Demo plugin client entry.
 * Fixture for dashboard-plugin-runtime end-to-end tests.
 * DO NOT use in production.
 */

import { folderHasProjectType, oauthFlowClient, useEmbeddedAppShell, usePluginConfig, usePluginSend, useShellToast, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { lazy, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";

export interface DemoConfig {
  greeting: string;
  count: number;
}

/**
 * DemoSettings — rendered in the General tab of SettingsPanel.
 */
export function DemoSettings() {
  const config = usePluginConfig<DemoConfig>();
  const send = usePluginSend();
  const [greeting, setGreeting] = useState(config.greeting ?? "");
  const [count, setCount] = useState(String(config.count ?? 0));

  return (
    <div
      data-testid="demo-settings"
      style={{ border: "1px dashed #555", padding: "8px", borderRadius: "4px" }}
    >
      <div style={{ fontSize: "11px", color: "#999", marginBottom: "4px" }}>
        Demo Plugin (fixture — dev/test only)
      </div>
      <label style={{ display: "block", marginBottom: "4px" }}>
        <span style={{ fontSize: "12px" }}>Greeting</span>
        <input
          data-testid="demo-greeting"
          type="text"
          value={greeting}
          onChange={(e) => setGreeting(e.target.value)}
          style={{ marginLeft: "8px", fontSize: "12px" }}
        />
      </label>
      <label style={{ display: "block", marginBottom: "4px" }}>
        <span style={{ fontSize: "12px" }}>Count</span>
        <input
          data-testid="demo-count"
          type="number"
          value={count}
          onChange={(e) => setCount(e.target.value)}
          style={{ marginLeft: "8px", fontSize: "12px" }}
        />
      </label>
      <button
        data-testid="demo-save"
        onClick={() =>
          send({
            type: "plugin_config_write",
            id: "demo",
            config: { greeting, count: parseInt(count, 10) || 0 },
          })
        }
        style={{ fontSize: "12px", padding: "2px 8px" }}
      >
        Save
      </button>
      <DemoToast />
      <DemoSignIn />
    </div>
  );
}

/**
 * Fixture for `useShellToast`: raises a sticky success toast with an Open action; activating Open shows
 * `demo-toast-opened`. See change: redesign-kb-folder-page-and-stale-resolver (test-plan F4).
 */
function DemoToast() {
  const showToast = useShellToast();
  const [opened, setOpened] = useState(false);
  return (
    <div style={{ marginTop: "4px" }}>
      <button
        data-testid="demo-toast"
        onClick={() => showToast({ text: "Demo plugin toast", variant: "success", noAutoDismiss: true, action: { label: "Open", onClick: () => setOpened(true) } })}
        style={{ fontSize: "12px", padding: "2px 8px" }}
      >
        Show toast
      </button>
      {opened && <span data-testid="demo-toast-opened" style={{ marginLeft: "8px", fontSize: "12px" }}>opened</span>}
    </div>
  );
}

type FlowState = React.ComponentProps<ReturnType<typeof useUiPrimitive<"ui:oauth-flow">>>["flow"];

type FlowStatus = NonNullable<FlowState["status"]>;

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** `complete`, or the flow's error / terminal status. */
function terminalOutcome(status: FlowStatus): string {
  if (status.status === "complete") return "complete";
  return status.error ?? status.status;
}

/** Poll a flow every 500 ms: `onPending` while pending, `onDone(outcome)` once terminal. */
function useFlowPoll(
  flowId: string | undefined,
  onPending: (status: FlowStatus) => void,
  onDone: (outcome: string) => void,
) {
  const pendingRef = useRef(onPending);
  const doneRef = useRef(onDone);
  pendingRef.current = onPending;
  doneRef.current = onDone;
  useEffect(() => {
    if (!flowId) return;
    let stopped = false;
    const tick = () =>
      oauthFlowClient.status(flowId).then(
        (status) => {
          if (stopped) return;
          if (status.status === "pending") pendingRef.current(status);
          else doneRef.current(terminalOutcome(status));
        },
        (err: unknown) => {
          if (!stopped) doneRef.current(errorText(err));
        },
      );
    const timer = setInterval(() => { void tick(); }, 500);
    return () => { stopped = true; clearInterval(timer); };
  }, [flowId]);
}

/**
 * DemoSignIn — exercises the plugin OAuth seam end-to-end: POST
 * /api/plugins/demo/sign-in starts a fake flow via `ctx.oauth.startFlow`, the
 * flow renders through the `ui:oauth-flow` primitive, and completion persists
 * via `ctx.credentials`. See change: expose-plugin-credential-and-oauth-seams (D8).
 */
function DemoSignIn() {
  const OAuthFlow = useUiPrimitive("ui:oauth-flow");
  const [flow, setFlow] = useState<FlowState | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);

  const refreshAccount = useCallback(async () => {
    try {
      const res = await fetch("/api/plugins/demo/account");
      if (res.ok) setSignedIn(((await res.json()) as { signedIn?: boolean }).signedIn === true);
    } catch { /* fixture: best-effort */ }
  }, []);

  useEffect(() => { void refreshAccount(); }, [refreshAccount]);

  const flowId = flow?.status?.flowId;
  useFlowPoll(flowId, (status) => setFlow({ phase: "waiting", status }), (outcomeText) => {
    setFlow(null);
    setOutcome(outcomeText);
    void refreshAccount();
  });

  const start = async () => {
    setOutcome(null);
    setFlow({ phase: "starting" });
    try {
      const res = await fetch("/api/plugins/demo/sign-in", { method: "POST" });
      const body = (await res.json()) as { flowId?: string; error?: string };
      if (!res.ok || !body.flowId) throw new Error(body.error ?? `HTTP ${res.status}`);
      setFlow({ phase: "waiting", status: await oauthFlowClient.status(body.flowId) });
    } catch (err) {
      setFlow(null);
      setOutcome(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div data-testid="demo-oauth" style={{ marginTop: "8px" }}>
      <div data-testid="demo-oauth-account" style={{ fontSize: "12px" }}>
        {signedIn ? "signed in" : "signed out"}
      </div>
      {outcome && (
        <div data-testid="demo-oauth-outcome" style={{ fontSize: "12px" }}>{outcome}</div>
      )}
      {flow ? (
        <OAuthFlow
          flow={flow}
          onSendInput={(id, value) => oauthFlowClient.input(id, value)}
          onCancel={(id) => { void oauthFlowClient.cancel(id); }}
        />
      ) : (
        <button
          type="button"
          data-testid="demo-oauth-start"
          onClick={() => void start()}
          style={{ fontSize: "12px", padding: "2px 8px" }}
        >
          Start demo sign-in
        </button>
      )}
    </div>
  );
}

/**
 * DemoToolRenderer — renders any tool_call with toolName "DashboardDemo".
 */
export function DemoToolRenderer({
  toolName,
  toolInput,
}: {
  toolName: string;
  toolInput: Record<string, unknown>;
  sessionId: string;
}) {
  return (
    <div
      data-testid="demo-tool-renderer"
      style={{
        background: "#1a3a1a",
        border: "1px solid #4a9a4a",
        borderRadius: "4px",
        padding: "8px",
        fontFamily: "monospace",
        fontSize: "12px",
      }}
    >
      <span style={{ color: "#4a9a4a" }}>✓ DemoPlugin</span>{" "}
      <span style={{ color: "#ccc" }}>{toolName}</span>
      {Object.keys(toolInput).length > 0 && (
        <pre style={{ margin: "4px 0 0 0", color: "#aaa" }}>
          {JSON.stringify(toolInput, null, 2)}
        </pre>
      )}
    </div>
  );
}

/**
 * Embedded fixture app route (`shell-overlay-route`, `presentation: "content"`).
 * `React.lazy` keeps the app module out of the statically-imported client
 * entry's chunk (the generated registry imports this file eagerly).
 * See change: add-plugin-app-host (task 2.8, D8).
 */
export const DemoAppRoute = lazy(() => import("./demo-app/DemoAppRoute.js"));

/**
 * Project-scoped embedded fixture app (`/folder/:encodedCwd/demo-scoped/*?`),
 * lazy for the same reason as `DemoAppRoute`. The route renders
 * `<EmbeddedApp projectScope={{ type: "demo-scoped" }}>`.
 * See change: add-project-scoped-apps (D8).
 */
export const DemoScopedAppRoute = lazy(() => import("./demo-scoped-app/DemoScopedAppRoute.js"));

/**
 * Folder-scoped claim `predicate` (named export, per the plugin codegen): true
 * only for folders whose project resolves to type `demo-scoped` — detected from
 * the manifest `projectTypes` marker `.pi/dashboard/demo-scoped`.
 */
export const isDemoScopedFolder = folderHasProjectType("demo-scoped");

/** State-only `sidebar-folder-section` entry that opens the scoped demo app. */
export function DemoScopedFolderEntry({ folder }: { folder: { cwd: string } }) {
  const shell = useEmbeddedAppShell();
  const [, navigate] = useLocation();
  if (!shell) return null;
  return (
    <button
      type="button"
      data-testid="demo-scoped-folder-entry"
      onClick={() => navigate(`/folder/${shell.encodeFolder(folder.cwd)}/demo-scoped`)}
      style={{ fontSize: "12px", padding: "2px 8px" }}
    >
      Demo scoped app →
    </button>
  );
}

// ── editor-pane-file-handler fixture (`.docx`, edit) ─────────────────────────
// MINIMAL STUB: the host (FileHandlerHost/Layer) supplies these props; only the
// subset this fixture uses is declared structurally so the plugin needs no
// extra package dependency. See change: add-editor-pane-file-handlers (6.1).
interface DemoFileHandlerProps {
  isActive: boolean;
  snapshot(): Promise<{ bytes: ArrayBuffer }>;
  save(
    bytes: ArrayBuffer,
    opts: { target: "overwrite" | "copy" },
  ): Promise<{ ok: true } | { ok: false; reason: string; message: string }>;
  setDirty(state: boolean | "unknown"): void;
}

let demoHandlerSeq = 0;

/**
 * Textarea "editor" over the file's bytes (decoded as UTF-8). Exposes a stable
 * per-instance id (`data-instance-id`) and bumps `window.__demoHandlerMounts` on
 * mount so e2e can prove an instance survived a tab switch / pane close.
 * Calls `setDirty` as soon as the document is loaded.
 */
export function DemoDocxHandler(props: DemoFileHandlerProps) {
  const [instanceId] = useState(() => ++demoHandlerSeq);
  const [text, setText] = useState("");
  const [status, setStatus] = useState("loading");
  const baseline = useRef("");
  const { snapshot, setDirty } = props;

  useEffect(() => {
    const w = window as unknown as { __demoHandlerMounts?: number };
    w.__demoHandlerMounts = (w.__demoHandlerMounts ?? 0) + 1;
  }, []);

  useEffect(() => {
    let alive = true;
    snapshot()
      .then((s) => {
        if (!alive) return;
        const decoded = new TextDecoder().decode(s.bytes);
        baseline.current = decoded;
        setText(decoded);
        setStatus("ready");
        setDirty(false);
      })
      .catch((err: unknown) => alive && setStatus(`error: ${err instanceof Error ? err.message : String(err)}`));
    return () => {
      alive = false;
    };
  }, [snapshot, setDirty]);

  const onChange = (value: string) => {
    setText(value);
    setDirty(value !== baseline.current);
  };

  const doSave = async (target: "overwrite" | "copy") => {
    const bytes = new TextEncoder().encode(text);
    const res = await props.save(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { target });
    if (res.ok) {
      if (target === "overwrite") {
        baseline.current = text;
        setDirty(false);
      }
      setStatus(`saved (${target})`);
    } else {
      setStatus(`not saved: ${res.reason}`);
    }
  };

  return (
    <div data-testid="demo-docx-handler" data-instance-id={instanceId} data-active={props.isActive ? "1" : "0"}>
      <div data-testid="demo-docx-status">{status}</div>
      <textarea
        data-testid="demo-docx-text"
        value={text}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: "100%", minHeight: "8em" }}
      />
      <button type="button" data-testid="demo-docx-save" onClick={() => void doSave("overwrite")}>
        Save
      </button>
      <button type="button" data-testid="demo-docx-save-copy" onClick={() => void doSave("copy")}>
        Save a copy
      </button>
    </div>
  );
}
