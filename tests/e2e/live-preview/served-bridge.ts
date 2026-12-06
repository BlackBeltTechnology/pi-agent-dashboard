import { WebSocket } from "ws";
import { createMockupServedLink, installMockupServedListener, type MockupServedLink } from "../../../packages/extension/src/mockup-served-link.ts";
import { announceServed, type ServedInfo } from "../../../packages/mockup-loop/src/served-announce.ts";
import type { IsolatedServer } from "./isolated-server.js";
import type { FakeSession } from "./operator.js";

/**
 * The AGENT side of the `mockup:served` announcement (R4): a fake pi bridge session on the gateway socket that runs the REAL
 * extension link (`createMockupServedLink` + `installMockupServedListener`) over its own socket and the REAL serve-tool emitter
 * (`announceServed`, the code `serve_mock_site` / `serve_mockup` call after the server is ready). `announce(port)` is therefore
 * exactly what a serve tool does — no model, no model-supplied port. It is also a `FakeSession`, so the dashboard shows it as a card.
 *
 * `listener: false` models a host with no answering bridge (nothing is installed on `pi.events`): `announce` is then unanswered and
 * NO frame is sent. `resultDelayMs` holds back the server's `canvas_server_declare_result` before the link sees it, to prove a result
 * after the bridge's 1500 ms bound is ignored while one inside it is used (modelled on agent-bridge.ts).
 * See change: enable-remote-preview-origins-by-default (D5, test-plan #RF4).
 */
export class ServedBridge implements FakeSession {
  readonly id: string;
  readonly name: string;
  /** Every frame this bridge sent (`canvas_server_declare`), in order. */
  readonly sent: Record<string, unknown>[] = [];
  /** Every `canvas_server_declare_result` the server answered, in order (delivered to the link after `resultDelayMs`). */
  readonly results: Record<string, unknown>[] = [];
  /** Hold-back before the link sees a result (ms). */
  resultDelayMs = 0;
  private ws!: WebSocket;
  private link: MockupServedLink | undefined;
  private readonly handlers = new Map<string, Array<(data: unknown) => void>>();
  private readonly server: IsolatedServer;
  private readonly listener: boolean;

  /** The `pi.events` seam of the extension (and the emitter's `{ emit }`). */
  readonly events = {
    on: (channel: string, handler: (data: unknown) => void): (() => void) => {
      const list = this.handlers.get(channel) ?? [];
      list.push(handler);
      this.handlers.set(channel, list);
      return () => this.handlers.set(channel, (this.handlers.get(channel) ?? []).filter((h) => h !== handler));
    },
    emit: (channel: string, data: unknown): void => {
      for (const h of this.handlers.get(channel) ?? []) h(data);
    },
  };

  private constructor(server: IsolatedServer, id: string, name: string, listener: boolean) {
    this.server = server;
    this.id = id;
    this.name = name;
    this.listener = listener;
  }

  static async connect(server: IsolatedServer, opts: { name?: string; listener?: boolean } = {}): Promise<ServedBridge> {
    const id = `lp-sv-${Math.random().toString(36).slice(2, 10)}`;
    const bridge = new ServedBridge(server, id, opts.name ?? `lp-served-${id.slice(-4)}`, opts.listener ?? true);
    await bridge.open();
    return bridge;
  }

  private async open(): Promise<void> {
    this.ws = new WebSocket(`ws+unix://${this.server.gatewaySocket}:/`);
    await new Promise<void>((resolve, reject) => {
      this.ws.once("open", () => resolve());
      this.ws.once("error", reject);
    });
    if (this.listener) {
      this.link = createMockupServedLink({
        send: (msg) => {
          if (this.ws.readyState !== WebSocket.OPEN) return false;
          this.sent.push(msg as Record<string, unknown>);
          this.ws.send(JSON.stringify(msg));
          return true;
        },
        sessionId: () => this.id,
      });
      installMockupServedListener(this.events, () => this.link);
    }
    this.ws.on("message", (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (msg.type !== "canvas_server_declare_result") return;
      this.results.push(msg);
      const deliver = () => this.link?.handleResult(msg as { type?: string; requestId?: unknown; ok?: unknown });
      if (this.resultDelayMs > 0) setTimeout(deliver, this.resultDelayMs);
      else deliver();
    });
    this.ws.on("close", () => this.link?.reset());
    this.ws.send(JSON.stringify({ type: "session_register", sessionId: this.id, name: this.name, cwd: "/tmp", source: "tui", pid: 700_000 + Math.floor(Math.random() * 90_000) }));
  }

  /** What a serve tool does once its server is ready; resolves `true` only when the host answered "shown" within the tool's 2 s bound. */
  announce(port: number, opts: { path?: string; title?: string; kind?: ServedInfo["kind"] } = {}): Promise<boolean> {
    return announceServed(this.events, { kind: opts.kind ?? "mock-site", port, path: opts.path ?? "/", ...(opts.title !== undefined ? { title: opts.title } : {}) });
  }

  async close(): Promise<void> {
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) return;
    await new Promise<void>((r) => {
      this.ws.once("close", () => r());
      this.ws.close();
    });
  }
}
