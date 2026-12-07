"""Loopback embedding service (design D3): bearer token, 0600 state file, allowlisted + capped file items.

``SidecarServer`` owns the HTTP listener; the model sits behind a ``Backend``. The sidecar never persists
vectors and never downloads weights. The client-side spawn lock (``sidecar.lock``) is not handled here.
"""
from __future__ import annotations

import hmac
import json
import math
import os
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from . import media
from .backends.base import Item
from .config import Config
from .validation import ValidatedStore
from .weights import WeightsMissing

MODALITIES = ("text", "image", "pdf-page", "audio", "video")
KINDS = ("query", "document")
MAX_BODY = 32 << 20
# what a modality needs from the model + validation (a PDF page is encoded as an image)
CAPABILITY = {"pdf-page": "image"}


class RequestError(Exception):
    def __init__(self, status: int, message: str, index: int | None = None):
        super().__init__(message)
        self.status, self.message, self.index = status, message, index


class AlreadyRunning(Exception):
    pass


def pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":  # os.kill(pid, 0) would TERMINATE the process on Windows
        import ctypes

        h = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if h:
            ctypes.windll.kernel32.CloseHandle(h)
        return bool(h)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def _inside(real: str, root: str) -> bool:
    try:
        return os.path.commonpath([real, root]) == root
    except ValueError:
        return False


class SidecarServer:
    def __init__(self, config: Config, backend, *, opener=open, probe=media.probe_duration, token: str | None = None):
        self.config, self.backend, self.opener, self.probe = config, backend, opener, probe
        self.token = token or secrets.token_urlsafe(32)
        self.validated = ValidatedStore(config.validated_path)
        self.httpd: ThreadingHTTPServer | None = None
        self.port = 0
        self._model_lock = threading.Lock()
        self._stop_lock = threading.Lock()
        self._stopping = False
        self._stopped = threading.Event()
        self._last_request = time.monotonic()

    # -------------------------------------------------------------- lifecycle
    @property
    def stopped(self) -> bool:
        return self._stopped.is_set()

    @property
    def state_path(self) -> Path:
        return self.config.state_dir / "sidecar.json"

    def start(self) -> None:
        self._claim_state_dir()
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), _make_handler(self))
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        self._write_state()
        threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.05}, name="omni-embed-http", daemon=True).start()
        if self.config.idle_minutes > 0:
            threading.Thread(target=self._idle_watch, name="omni-embed-idle", daemon=True).start()

    def wait(self) -> None:
        self._stopped.wait()

    def stop(self) -> None:
        with self._stop_lock:
            if self._stopping:
                return
            self._stopping = True
        if self.httpd is not None:
            self.httpd.shutdown()
            self.httpd.server_close()
        try:
            if json.loads(self.state_path.read_text()).get("pid") == os.getpid():
                self.state_path.unlink()
        except (OSError, ValueError):
            pass
        self._stopped.set()  # last: `stopped` means the state file is gone and the socket closed

    def _claim_state_dir(self) -> None:
        d = self.config.state_dir
        d.mkdir(parents=True, exist_ok=True)
        os.chmod(d, 0o700)
        try:
            other = json.loads(self.state_path.read_text()).get("pid")
        except (OSError, ValueError):
            return
        if isinstance(other, int) and other != os.getpid() and pid_alive(other):
            raise AlreadyRunning(f"an omni-embed instance (pid {other}) already owns {d}")

    def _write_state(self) -> None:
        tmp = self.state_path.with_name(f"sidecar.json.{os.getpid()}.tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump({"port": self.port, "token": self.token, "pid": os.getpid(), "model": self.config.model,
                       "configHash": self.config.config_hash()}, f)
        os.replace(tmp, self.state_path)

    def _idle_watch(self) -> None:
        limit = self.config.idle_minutes * 60
        while not self._stopped.wait(min(1.0, limit / 2)):
            if time.monotonic() - self._last_request > limit:
                self.stop()
                return

    # -------------------------------------------------------------- request handling
    def health(self) -> dict:
        b = self.backend
        return {"ok": True, "model": self.config.model, "dim": b.dim, "device": b.device, "loaded": b.loaded,
                "validated": self.validated.flags(self.config.model), "configHash": self.config.config_hash()}

    def embed(self, payload) -> dict:
        if not isinstance(payload, dict):
            raise RequestError(400, "body must be a JSON object")
        kind = payload.get("kind", "document")
        if kind not in KINDS:
            raise RequestError(400, f"kind must be one of {list(KINDS)}")
        instruction = payload.get("instruction")
        if instruction is not None and not isinstance(instruction, str):
            raise RequestError(400, "instruction must be a string")
        raw = payload.get("items")
        if not isinstance(raw, list) or not raw:
            raise RequestError(400, "items must be a non-empty list")

        items = [self._parse_item(i, r) for i, r in enumerate(raw)]
        flags = self.validated.flags(self.config.model)
        for i, it in enumerate(items):
            need = CAPABILITY.get(it.modality, it.modality)
            if need not in self.backend.modalities:
                raise RequestError(400, f"item {i}: modality {it.modality!r} unsupported by loaded model", i)
            if not flags.get(need):
                raise RequestError(400, f"item {i}: modality {need!r} is not validated for {self.config.model}; "
                                        "run `pi-omni-embed validate`", i)
        for i, it in enumerate(items):
            self._check_limits(i, it)

        with self._model_lock:
            try:
                if not self.backend.loaded:
                    self.backend.load()
            except WeightsMissing as e:
                raise RequestError(503, str(e)) from e
            vectors = self.backend.embed(items, kind, instruction)
        out = []
        for v in vectors:
            n = math.sqrt(sum(x * x for x in v)) or 1.0
            out.append([x / n for x in v])
        return {"model": self.config.model, "dim": len(out[0]), "vectors": out}

    def _parse_item(self, i: int, r) -> Item:
        if not isinstance(r, dict):
            raise RequestError(400, f"item {i}: must be an object", i)
        if "text" in r:
            if not isinstance(r["text"], str):
                raise RequestError(400, f"item {i}: text must be a string", i)
            return Item(modality="text", text=r["text"])
        modality = r.get("modality")
        if modality not in MODALITIES or modality == "text":
            raise RequestError(400, f"item {i}: unknown modality {modality!r}", i)
        path = r.get("path")
        if not isinstance(path, str) or not os.path.isabs(path):
            raise RequestError(400, f"item {i}: path must be an absolute string", i)
        window = None
        if r.get("window") is not None:
            w = r["window"]
            ok = isinstance(w, dict) and all(isinstance(w.get(k), (int, float)) and not isinstance(w.get(k), bool) for k in ("start", "end"))
            if not ok or not 0 <= w["start"] < w["end"] or modality not in ("audio", "video"):
                raise RequestError(400, f"item {i}: window needs 0 <= start < end and an audio/video modality", i)
            window = (float(w["start"]), float(w["end"]))
        page, dpi = r.get("page"), r.get("dpi")
        for name, val in (("page", page), ("dpi", dpi)):
            if val is not None and (isinstance(val, bool) or not isinstance(val, int) or val < 1 or modality != "pdf-page"):
                raise RequestError(400, f"item {i}: {name} must be a positive integer on a pdf-page item", i)
        return Item(modality=modality, path=path, window=window, page=page, dpi=dpi, opener=self.opener)

    def _check_limits(self, i: int, it: Item) -> None:
        caps = self.config.caps
        if it.text is not None:
            if len(it.text) > caps.text_chars:
                raise RequestError(413, f"item {i}: text exceeds {caps.text_chars} characters", i)
            return
        real = os.path.realpath(it.path)
        if not any(_inside(real, root) for root in self.config.roots):
            raise RequestError(403, f"item {i}: path is outside every allowlisted root", i)
        try:
            st = os.stat(real)
        except OSError as e:
            raise RequestError(404, f"item {i}: file not found", i) from e
        if not os.path.isfile(real):
            raise RequestError(400, f"item {i}: not a regular file", i)
        if st.st_size > caps.file_bytes:
            raise RequestError(413, f"item {i}: file exceeds {caps.file_bytes} bytes", i)
        it.path = real
        if it.modality in ("audio", "video"):
            cap = caps.audio_seconds if it.modality == "audio" else caps.video_seconds
            try:
                seconds = (it.window[1] - it.window[0]) if it.window else self.probe(real, it.modality)
            except media.MediaError as e:
                raise RequestError(400, f"item {i}: {e}", i) from e
            if seconds > cap:
                raise RequestError(413, f"item {i}: {it.modality} of {seconds:g} s exceeds {cap:g} s (use a window)", i)


def _make_handler(srv: SidecarServer):
    class Handler(BaseHTTPRequestHandler):
        server_version = "omni-embed"

        def log_message(self, *_args):  # request lines can carry paths; stay silent
            pass

        def _send(self, status: int, body: dict) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _handle(self, method: str) -> None:
            srv._last_request = time.monotonic()
            try:
                length = int(self.headers.get("Content-Length") or 0)
                if length > MAX_BODY:
                    self.close_connection = True
                    return self._send(413, {"error": "body too large"})
                body = self.rfile.read(length) if length else b""
                supplied = (self.headers.get("Authorization") or "").removeprefix("Bearer ")
                if not hmac.compare_digest(supplied.encode(), srv.token.encode()):
                    return self._send(401, {"error": "unauthorized"})
                if method == "GET" and self.path == "/health":
                    return self._send(200, srv.health())
                if method == "POST" and self.path == "/embed":
                    try:
                        payload = json.loads(body or b"null")
                    except ValueError:
                        raise RequestError(400, "body is not valid JSON") from None
                    return self._send(200, srv.embed(payload))
                self._send(404, {"error": "not found"})
            except RequestError as e:
                self._send(e.status, {"error": e.message, **({"index": e.index} if e.index is not None else {})})
            except Exception as e:  # noqa: BLE001 — never echo content; the class name is enough to triage
                self._send(500, {"error": f"embed failed: {type(e).__name__}"})

        def do_GET(self):  # noqa: N802
            self._handle("GET")

        def do_POST(self):  # noqa: N802
            self._handle("POST")

    return Handler
