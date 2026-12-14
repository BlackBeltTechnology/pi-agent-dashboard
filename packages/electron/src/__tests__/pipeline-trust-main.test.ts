/**
 * Electron main native approval of pipeline-trust requests (design D5).
 *
 * `startPipelineTrustMain` takes dialog, window class, fetch, timers, the trust writer and the
 * window getter as arguments, so every fake here is a plain object — no electron mock. The server is
 * a mutable list behind a fake `fetch` that records every call in order.
 *
 * See change: dashboard-grant-pipeline-trust (test-plan #E30–#E34, #X6; #F7 is manual).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  APPROVAL_TIMEOUT_MS,
  buildBoxOptions,
  type NativeBoxOptions,
  type ParentWindow,
  type PendingTrustRequest,
  POLL_INTERVAL_MS,
  parsePendingBody,
  startPipelineTrustMain,
  type ViewerWindow,
  type ViewerWindowOptions,
} from "../lib/pipeline-trust-main.js";
import { type DomWindow, JSDOM } from "./jsdom-shim.js";

const BASE = "http://127.0.0.1:8000";
const PAGE = "/app/resources/renderer/pipeline-trust-lines.html";
const HASH = "a".repeat(64);

const lines19 = Array.from({ length: 19 }, (_, i) => `commands.step${i + 1} = "run-${i + 1}"`);

function req(over: Partial<PendingTrustRequest> = {}): PendingTrustRequest {
  return {
    id: "req-1",
    projectRoot: "/work/proj",
    mainRoot: "/work/proj",
    commandsHash: HASH,
    lines: lines19,
    createdAt: 1_000,
    expiresAt: 601_000,
    ...over,
  };
}

/** A tick of real time so promise chains the module started have run to their next await. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise<void>((r) => setImmediate(r));
};

/** Deterministic timers: `advance` runs due callbacks in order, settling promises after each. */
function fakeTimers() {
  let now = 0;
  let seq = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimeout: (fn: () => void, ms: number): unknown => {
      const id = ++seq;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (h: unknown): void => {
      pending.delete(h as number);
    },
    get count(): number {
      return pending.size;
    },
    async advance(ms: number): Promise<void> {
      const target = now + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        await settle();
      }
      now = target;
    },
  };
}

class FakeWindow implements ParentWindow {
  destroyed = false;
  isDestroyed(): boolean {
    return this.destroyed;
  }
}

class FakeViewer implements ViewerWindow {
  urls: string[] = [];
  destroyed = false;
  closeCalls = 0;
  navigationBlocked = false;
  openDenied = false;
  private closedListeners: Array<() => void> = [];
  readonly options: ViewerWindowOptions<FakeWindow>;
  constructor(options: ViewerWindowOptions<FakeWindow>) {
    this.options = options;
  }
  loadURL = vi.fn(async (url: string): Promise<void> => {
    this.urls.push(url);
  });
  on(_event: "closed", listener: () => void): void {
    this.closedListeners.push(listener);
  }
  close(): void {
    this.closeCalls++;
    this.userClose();
  }
  /** What clicking the window's close button does. */
  userClose(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const l of this.closedListeners) l();
  }
  isDestroyed(): boolean {
    return this.destroyed;
  }
  webContents = {
    setWindowOpenHandler: (h: () => { action: "deny" }): void => {
      this.openDenied = h().action === "deny";
    },
    on: (_event: "will-navigate", l: (e: { preventDefault(): void }) => void): void => {
      l({ preventDefault: () => void (this.navigationBlocked = true) });
    },
  };
}

type BoxScript = number | "hang" | ((opts: NativeBoxOptions) => Promise<number> | number);

interface Rig {
  timers: ReturnType<typeof fakeTimers>;
  /** The server's pending list; mutate to simulate expiry / supersede / deny. */
  server: { pending: PendingTrustRequest[]; down: boolean; getStatus: number };
  events: string[];
  posts: Array<{ id: string; result: string; url: string }>;
  boxes: Array<{ parent: FakeWindow; options: NativeBoxOptions }>;
  viewers: FakeViewer[];
  parent: FakeWindow;
  recordTrust: ReturnType<typeof vi.fn>;
  proofHeaders: ReturnType<typeof vi.fn>;
  fetch: ReturnType<typeof vi.fn>;
  logs: string[];
  start: (opts?: { launched?: boolean }) => ReturnType<typeof startPipelineTrustMain<FakeWindow>>;
}

function rig(script: BoxScript[] = [], pending: PendingTrustRequest[] = [req()]): Rig {
  const timers = fakeTimers();
  const server = { pending, down: false, getStatus: 200 };
  const events: string[] = [];
  const posts: Rig["posts"] = [];
  const boxes: Rig["boxes"] = [];
  const viewers: FakeViewer[] = [];
  const parent = new FakeWindow();
  const logs: string[] = [];
  const queue = [...script];

  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (server.down) throw new TypeError("fetch failed: ECONNREFUSED");
    const method = init?.method ?? "GET";
    if (method === "GET") {
      events.push("get");
      if (url !== `${BASE}/api/pipeline-trust/native/pending`) return new Response("{}", { status: 404 });
      return new Response(JSON.stringify({ requests: server.pending }), { status: server.getStatus });
    }
    const m = /\/requests\/([^/]+)\/native-result$/.exec(url);
    const body = JSON.parse(String(init?.body)) as { result: string };
    posts.push({ id: decodeURIComponent(m?.[1] ?? ""), result: body.result, url });
    events.push(`post:${body.result}`);
    return new Response("{}", { status: 200 });
  });

  const recordTrust = vi.fn(async (_mainRoot: string, _hash: string): Promise<void> => {
    events.push("record");
  });
  const proofHeaders = vi.fn((method: string, url: string) => ({ "x-pi-local-proof": `${method} ${url}` }));

  const dialog = {
    showMessageBox: (win: FakeWindow, options: NativeBoxOptions): Promise<{ response: number }> => {
      boxes.push({ parent: win, options });
      events.push("box");
      const step = queue.length > 0 ? queue.shift() : "hang";
      if (typeof step === "number") return Promise.resolve({ response: step });
      if (typeof step === "function") return Promise.resolve(step(options)).then((response) => ({ response }));
      // Like Electron: an aborted signal closes the box as a cancel.
      return new Promise((resolve) => {
        const cancel = (): void => resolve({ response: options.cancelId });
        if (options.signal.aborted) cancel();
        else options.signal.addEventListener("abort", cancel, { once: true });
      });
    },
  };

  return {
    timers,
    server,
    events,
    posts,
    boxes,
    viewers,
    parent,
    recordTrust,
    proofHeaders,
    fetch: fetchFn,
    logs,
    start: (opts = {}) =>
      startPipelineTrustMain<FakeWindow>({
        launched: opts.launched ?? true,
        getBaseUrl: () => BASE,
        proofHeaders,
        fetch: fetchFn as unknown as typeof fetch,
        getParentWindow: () => parent,
        dialog,
        createViewerWindow: (o) => {
          const v = new FakeViewer(o);
          viewers.push(v);
          return v;
        },
        viewerPagePath: () => PAGE,
        recordTrust,
        timers,
        log: (m) => logs.push(m),
      }),
  };
}

describe("E30 native approval: box → Show all → close → Trust", () => {
  it("shows project, full hash, 8 lines and '…and 11 more' with Deny default+cancel, parented to the main window", async () => {
    const r = rig();
    const h = r.start();
    await h.pollOnce();
    await settle();
    expect(r.boxes).toHaveLength(1);
    const { parent, options } = r.boxes[0];
    expect(parent).toBe(r.parent);
    expect(options.buttons).toEqual(["Deny", "Show all", "Trust"]);
    expect(options.defaultId).toBe(0);
    expect(options.cancelId).toBe(0);
    expect(options.detail).toContain("Project: /work/proj");
    expect(options.detail).toContain(`commandsHash: ${HASH}`);
    for (const l of lines19.slice(0, 8)) expect(options.detail).toContain(l);
    expect(options.detail).not.toContain(lines19[8]);
    expect(options.detail).toContain("…and 11 more");
    h.stop();
  });

  it("Show all opens a no-preload file: page, closing re-shows the box, Trust writes once after a state re-read", async () => {
    const r = rig([1, 2]);
    const h = r.start();
    await h.pollOnce();
    await settle();

    // Show all window: bundled file: page, no preload, no node, isolated + sandboxed.
    expect(r.viewers).toHaveLength(1);
    const v = r.viewers[0];
    expect(v.options.webPreferences).toEqual({ nodeIntegration: false, contextIsolation: true, sandbox: true });
    expect("preload" in v.options.webPreferences).toBe(false);
    const url = new URL(v.urls[0]);
    expect(url.protocol).toBe("file:");
    expect(url.pathname).toBe(PAGE);
    const data = JSON.parse(url.searchParams.get("data") ?? "{}") as { lines: string[]; commandsHash: string };
    expect(data.lines).toEqual(lines19);
    expect(data.commandsHash).toBe(HASH);
    expect(v.navigationBlocked).toBe(true);
    expect(v.openDenied).toBe(true);
    expect(r.boxes).toHaveLength(1); // box not re-shown while the viewer is open
    expect(r.recordTrust).not.toHaveBeenCalled();

    v.userClose();
    await settle();

    expect(r.boxes).toHaveLength(2); // re-shown
    expect(r.recordTrust).toHaveBeenCalledOnce();
    expect(r.recordTrust).toHaveBeenCalledWith("/work/proj", HASH);
    expect(r.posts).toEqual([{ id: "req-1", result: "trusted", url: `${BASE}/api/pipeline-trust/requests/req-1/native-result` }]);
    // …after the state re-read: list (poll) → box → box → re-read → record → post
    expect(r.events).toEqual(["get", "box", "box", "get", "record", "post:trusted"]);
    h.stop();
  });

  it("mints a proof for every request (GET and POST) against the address-literal URL", async () => {
    const r = rig([2]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    const calls = r.proofHeaders.mock.calls.map((c) => `${c[0]} ${c[1]}`);
    expect(calls).toEqual([
      `GET ${BASE}/api/pipeline-trust/native/pending`,
      `GET ${BASE}/api/pipeline-trust/native/pending`,
      `POST ${BASE}/api/pipeline-trust/requests/req-1/native-result`,
    ]);
    for (const c of r.fetch.mock.calls) expect((c[1] as RequestInit).redirect).toBe("error");
    h.stop();
  });

  it("polls on a 2 s cadence", async () => {
    const r = rig([], []);
    const h = r.start();
    expect(r.fetch).not.toHaveBeenCalled();
    await r.timers.advance(POLL_INTERVAL_MS);
    expect(r.fetch).toHaveBeenCalledTimes(1);
    await r.timers.advance(POLL_INTERVAL_MS);
    expect(r.fetch).toHaveBeenCalledTimes(2);
    h.stop();
    await r.timers.advance(10 * POLL_INTERVAL_MS);
    expect(r.fetch).toHaveBeenCalledTimes(2);
  });

  it("a recordTrust failure posts denied, never trusted", async () => {
    const r = rig([2]);
    r.recordTrust.mockRejectedValueOnce(new Error("EACCES"));
    const h = r.start();
    await h.pollOnce();
    await settle();
    expect(r.posts.map((p) => p.result)).toEqual(["denied"]);
    h.stop();
  });

  it("is not offered when there is no window to parent to, and is retried on the next poll", async () => {
    const r = rig([2]);
    let win: FakeWindow | null = null;
    const h = startPipelineTrustMain<FakeWindow>({
      launched: true,
      getBaseUrl: () => BASE,
      proofHeaders: r.proofHeaders as never,
      fetch: r.fetch as unknown as typeof fetch,
      getParentWindow: () => win,
      dialog: {
        showMessageBox: async (w, o) => {
          r.boxes.push({ parent: w, options: o });
          return { response: 2 };
        },
      },
      createViewerWindow: () => new FakeViewer({} as never),
      viewerPagePath: () => PAGE,
      recordTrust: r.recordTrust as never,
      timers: r.timers,
    });
    await h.pollOnce();
    await settle();
    expect(r.boxes).toHaveLength(0);
    win = r.parent;
    await h.pollOnce();
    await settle();
    expect(r.boxes).toHaveLength(1);
    h.stop();
  });
});

describe("E31 default deny + timeout", () => {
  it.each([
    ["Deny button / Escape (cancelId 0)", 0],
    ["a response index outside the buttons", 9],
    ["a negative response", -1],
  ])("%s → no write, denied posted", async (_n, response) => {
    const r = rig([response]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    expect(r.recordTrust).not.toHaveBeenCalled();
    expect(r.posts.map((p) => p.result)).toEqual(["denied"]);
    h.stop();
  });

  it("120 s with the box open → denied, no write", async () => {
    const r = rig(["hang"]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    await r.timers.advance(APPROVAL_TIMEOUT_MS - 1);
    expect(r.posts).toEqual([]);
    await r.timers.advance(1);
    expect(r.posts.map((p) => p.result)).toEqual(["denied"]);
    expect(r.recordTrust).not.toHaveBeenCalled();
    h.stop();
  });

  it("120 s with Show all open → Show all closed at 120 s, denied posted, no write", async () => {
    const r = rig([1]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    expect(r.viewers).toHaveLength(1);
    await r.timers.advance(APPROVAL_TIMEOUT_MS - 1);
    expect(r.viewers[0].destroyed).toBe(false);
    expect(r.posts).toEqual([]);
    await r.timers.advance(1);
    expect(r.viewers[0].closeCalls).toBe(1);
    expect(r.viewers[0].destroyed).toBe(true);
    expect(r.posts.map((p) => p.result)).toEqual(["denied"]);
    expect(r.recordTrust).not.toHaveBeenCalled();
    expect(r.boxes).toHaveLength(1); // not re-shown after the deadline
    h.stop();
  });

  it("the 120 s covers the WHOLE approval, not each box: Show all cycles do not extend it", async () => {
    const r = rig([1, 1, "hang"]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    await r.timers.advance(100_000);
    r.viewers[0].userClose();
    await settle();
    expect(r.viewers).toHaveLength(2);
    await r.timers.advance(20_000);
    expect(r.posts.map((p) => p.result)).toEqual(["denied"]);
    expect(r.viewers[1].destroyed).toBe(true);
    h.stop();
  });

  it("stop() closes the box and Show all without posting a result", async () => {
    const r = rig([1]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    h.stop();
    await settle();
    expect(r.viewers[0].destroyed).toBe(true);
    expect(r.posts).toEqual([]);
    expect(r.recordTrust).not.toHaveBeenCalled();
  });
});

describe("E32 stale request", () => {
  const staleCases: Array<[string, (r: Rig) => void]> = [
    ["expired (no longer listed)", (r) => void (r.server.pending = [])],
    ["superseded (replaced by another id)", (r) => void (r.server.pending = [req({ id: "req-2" })])],
    ["denied elsewhere (no longer listed)", (r) => void (r.server.pending = [])],
    ["same id but the hash changed", (r) => void (r.server.pending = [req({ commandsHash: "b".repeat(64) })])],
    ["same id and hash but the lines changed", (r) => void (r.server.pending = [req({ lines: [...lines19.slice(0, 18), "commands.evil = 1"] })])],
  ];
  it.each(staleCases)("%s while the box is open · Trust → no write, no trusted result", async (_n, mutate) => {
    let r!: Rig;
    r = rig([
      (): number => {
        mutate(r);
        return 2;
      },
    ]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    expect(r.boxes).toHaveLength(1);
    expect(r.recordTrust).not.toHaveBeenCalled();
    expect(r.posts.filter((p) => p.result === "trusted")).toEqual([]);
    h.stop();
  });

  it("server unreachable during the re-read → no write, no trusted result", async () => {
    let r!: Rig;
    r = rig([
      (): number => {
        r.server.down = true;
        return 2;
      },
    ]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    expect(r.recordTrust).not.toHaveBeenCalled();
    expect(r.posts).toEqual([]);
    h.stop();
  });

  it("a still-pending identical request IS written (control)", async () => {
    const r = rig([2]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    expect(r.recordTrust).toHaveBeenCalledOnce();
    expect(r.posts.map((p) => p.result)).toEqual(["trusted"]);
    h.stop();
  });
});

describe("E33 one approval per id", () => {
  it("the same id in two polls → showMessageBox once", async () => {
    const r = rig(["hang"]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    await h.pollOnce();
    await settle();
    expect(r.boxes).toHaveLength(1);
    h.stop();
  });

  it("an id already answered is not offered again while the server still lists it", async () => {
    const r = rig([0]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    await h.pollOnce();
    await h.pollOnce();
    await settle();
    expect(r.boxes).toHaveLength(1);
    expect(r.posts).toHaveLength(1);
    h.stop();
  });

  it("two different ids are offered one box at a time", async () => {
    const r = rig([0, 0], [req({ id: "a" }), req({ id: "b" })]);
    const h = r.start();
    await h.pollOnce();
    await settle();
    expect(r.boxes).toHaveLength(1);
    await h.pollOnce(); // "a" answered (Deny) and still listed; "b" is next
    await settle();
    expect(r.boxes).toHaveLength(2);
    expect(r.posts.map((p) => p.id)).toEqual(["a", "b"]);
    h.stop();
  });
});

describe("E34 only the launched server", () => {
  it("attach-mode launch · start module → no polling, no timers, no requests served", async () => {
    const r = rig([2]);
    const h = r.start({ launched: false });
    await h.pollOnce();
    await r.timers.advance(10 * POLL_INTERVAL_MS);
    expect(r.fetch).not.toHaveBeenCalled();
    expect(r.boxes).toHaveLength(0);
    expect(r.timers.count).toBe(0);
    expect(r.recordTrust).not.toHaveBeenCalled();
    h.stop();
  });
});

describe("X6 server unreachable", () => {
  it("poll with the server down → no dialog, no throw; the next poll retries and then shows it", async () => {
    const r = rig([0]);
    r.server.down = true;
    const h = r.start();
    await expect(h.pollOnce()).resolves.toBeUndefined();
    await r.timers.advance(POLL_INTERVAL_MS);
    expect(r.boxes).toHaveLength(0);
    r.server.down = false;
    await r.timers.advance(POLL_INTERVAL_MS);
    expect(r.boxes).toHaveLength(1);
    h.stop();
  });

  it.each([
    ["HTTP 403", (r: Rig) => void (r.server.getStatus = 403)],
    ["HTTP 500", (r: Rig) => void (r.server.getStatus = 500)],
  ])("%s → no dialog and no throw", async (_n, set) => {
    const r = rig([0]);
    set(r);
    const h = r.start();
    await expect(h.pollOnce()).resolves.toBeUndefined();
    expect(r.boxes).toHaveLength(0);
    h.stop();
  });

  it("a malformed body → no dialog and no throw", async () => {
    const r = rig([0]);
    r.fetch.mockResolvedValueOnce(new Response("not json", { status: 200 }));
    const h = r.start();
    await expect(h.pollOnce()).resolves.toBeUndefined();
    expect(r.boxes).toHaveLength(0);
    h.stop();
  });
});

describe("request parsing and box text", () => {
  it("drops malformed entries and rejects a malformed body", () => {
    expect(parsePendingBody(null)).toBeNull();
    expect(parsePendingBody({ requests: "x" })).toBeNull();
    const good = req();
    expect(
      parsePendingBody({
        requests: [good, { ...good, id: "../etc" }, { ...good, lines: [1] }, { ...good, commandsHash: "" }, 7, { ...good, id: "ok" }],
      })?.map((x) => x.id),
    ).toEqual(["req-1", "ok"]);
  });

  it("control and bidi-override characters in values cannot fake lines in the box", () => {
    const o = buildBoxOptions(req({ lines: ["a = 1\n  commands.x = \u202eevil"], projectRoot: "/p\nProject: /safe" }), new AbortController().signal);
    expect(o.detail).not.toContain("\n  commands.x");
    expect(o.detail).not.toContain("\u202e");
    expect(o.detail.match(/^Project:/gm)).toHaveLength(1);
  });

  it("a request with 8 or fewer lines has no '…and N more' marker", () => {
    expect(buildBoxOptions(req({ lines: lines19.slice(0, 8) }), new AbortController().signal).detail).not.toContain("more");
  });
});

describe("pipeline-trust-lines.html (Show all page)", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const html = fs.readFileSync(path.join(here, "..", "renderer", "pipeline-trust-lines.html"), "utf8");

  function render(data: unknown): DomWindow["document"] {
    const url = `file:///app/renderer/pipeline-trust-lines.html?${new URLSearchParams({ data: JSON.stringify(data) })}`;
    return new JSDOM(html, { url, runScripts: "dangerously" }).window.document;
  }

  it("is locked down: CSP, no external script, no inline handlers, no innerHTML sink", () => {
    expect(html).toMatch(/Content-Security-Policy[^>]*default-src 'none'/);
    expect(html).not.toMatch(/<script[^>]*\ssrc=/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  });

  it("lists every line verbatim as text, with the project and full hash; markup is never interpreted", () => {
    const evil = `<img src=x onerror=alert(1)> & "q"`;
    const doc = render({ project: "/work/<b>proj</b>", commandsHash: HASH, lines: [...lines19, evil] });
    const items = [...doc.querySelectorAll("#lines li")].map((li) => li.textContent);
    expect(items).toEqual([...lines19, evil]);
    expect(doc.querySelector("#lines img")).toBeNull();
    expect(doc.body.textContent).toContain("/work/<b>proj</b>");
    expect(doc.body.textContent).toContain(HASH);
    expect(doc.querySelector("b")).toBeNull();
  });

  it("shows a harmless message for missing or malformed data", () => {
    expect(render("nonsense").querySelectorAll("#lines li")).toHaveLength(0);
    const doc = new JSDOM(html, { url: "file:///app/renderer/pipeline-trust-lines.html", runScripts: "dangerously" }).window.document;
    expect(doc.querySelectorAll("#lines li")).toHaveLength(0);
  });
});
