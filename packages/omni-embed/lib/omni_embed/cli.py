"""``python -m omni_embed`` / ``pi-omni-embed``: serve | pull | validate | doctor | eval build-srt."""
from __future__ import annotations

import argparse
import json
import os
import signal
import sys
from pathlib import Path

from . import doctor, evalsets, template, validation, weights
from .config import DEFAULT_MODEL, Caps, Config, default_data_dir

COMMANDS = """commands:
  serve               start the loopback embedding service (prints one JSON line with the port)
  pull                download the model weights (the only command that uses the network)
  validate            per-modality encoding-correctness gate (template, benchmark ±3, smoke ≥90%)
  doctor              check uv, ffmpeg, weights, validation
  eval build-srt DIR  build a private text->audio golden set from SRT files (never inside a git repo)
"""


def _config(args) -> Config:
    caps = Caps()
    caps = Caps(file_bytes=getattr(args, "max_file_bytes", None) or caps.file_bytes,
                audio_seconds=getattr(args, "max_audio_seconds", None) or caps.audio_seconds,
                video_seconds=getattr(args, "max_video_seconds", None) or caps.video_seconds,
                text_chars=getattr(args, "max_text_chars", None) or caps.text_chars)
    roots = list(getattr(args, "root", None) or [])
    roots += [r for r in os.environ.get("OMNI_EMBED_ROOTS", "").split(os.pathsep) if r]
    state = getattr(args, "state_dir", None)
    return Config(model=args.model, roots=tuple(roots), caps=caps, state_dir=Path(state) if state else None,
                  idle_minutes=getattr(args, "idle_minutes", 15.0))


def _backend(args, config: Config):
    if getattr(args, "backend", "transformers") == "fake":
        from .backends.fake import FakeBackend

        mods = args.fake_modalities.split(",") if getattr(args, "fake_modalities", None) else None
        return FakeBackend(model=config.model, dim=args.dim, modalities=mods, hf_home=config.hf_home)
    from .backends.transformers_backend import TransformersBackend

    return TransformersBackend(config.model, config.hf_home)


def cmd_serve(args) -> int:
    from .server import AlreadyRunning, SidecarServer

    config = _config(args)
    srv = SidecarServer(config, _backend(args, config))
    try:
        srv.start()
    except AlreadyRunning as e:
        print(f"omni-embed: {e}", file=sys.stderr)
        return 3
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: srv.stop())
    print(json.dumps({"event": "listening", "host": "127.0.0.1", "port": srv.port, "state": str(srv.state_path)}), flush=True)
    srv.wait()
    return 0


def cmd_pull(args) -> int:
    config = _config(args)
    print(f"pulling {config.model} into {config.hf_home}/hub", file=sys.stderr)
    print(weights.pull(config.model, config.hf_home))
    return 0


def cmd_validate(args) -> int:
    config = _config(args)
    if not args.suite:
        print("omni-embed validate: --suite <file.json> is required (benchmark tasks + smoke pairs per modality; see README)", file=sys.stderr)
        return 2
    suite = json.loads(Path(args.suite).read_text())
    modalities = args.modality or sorted(suite)
    backend = _backend(args, config)
    backend.load()
    tpl = (weights.require_local(config.model, config.hf_home) / "chat_template.jinja").read_text() if args.backend != "fake" else ""
    checks = validation.SuiteChecks(backend, suite, template_ok=lambda _m: args.backend == "fake" or template.conforms(tpl))
    result = validation.validate(config.model, modalities, checks, validation.ValidatedStore(config.validated_path))
    for m, r in result.items():
        print(f"{m}: {'validated' if r['validated'] else 'NOT validated'} {json.dumps(r['checks'])}")
    return 0 if all(r["validated"] for r in result.values()) else 1


def cmd_doctor(args) -> int:
    return doctor.run(_config(args))


def cmd_build_srt(args) -> int:
    out_dir = default_data_dir() / "eval"
    try:
        out, counts = evalsets.build(Path(args.dir), out_dir, args.set, min_words=args.min_words, max_items=args.max_items)
    except evalsets.RefusedPath as e:
        print(f"omni-embed: {e}", file=sys.stderr)
        return 2
    print(f"wrote {out} ({counts['items']} items, {counts['srtWithoutMedia']} srt without media)")  # counts only, never cue text
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="pi-omni-embed", epilog=COMMANDS, formatter_class=argparse.RawDescriptionHelpFormatter,
                                description="Local omni-modal embedding sidecar for the pi dashboard knowledge base.")
    sub = p.add_subparsers(dest="cmd", required=True)

    def common(sp):
        sp.add_argument("--model", default=os.environ.get("OMNI_EMBED_MODEL", DEFAULT_MODEL))

    s = sub.add_parser("serve", help="start the service")
    common(s)
    s.add_argument("--backend", choices=("transformers", "fake"), default=os.environ.get("OMNI_EMBED_BACKEND", "transformers"))
    s.add_argument("--root", action="append", help="allowlisted file root (repeatable; also $OMNI_EMBED_ROOTS)")
    s.add_argument("--state-dir", help="instance state dir (default $OMNI_EMBED_STATE_DIR or <home>/run)")
    s.add_argument("--idle-minutes", type=float, default=15.0)
    s.add_argument("--max-file-bytes", type=int)
    s.add_argument("--max-audio-seconds", type=float)
    s.add_argument("--max-video-seconds", type=float)
    s.add_argument("--max-text-chars", type=int)
    s.add_argument("--dim", type=int, default=8, help="fake backend only")
    s.add_argument("--fake-modalities", help="fake backend only, comma list (default all)")
    s.set_defaults(fn=cmd_serve)

    s = sub.add_parser("pull", help="download weights")
    common(s)
    s.set_defaults(fn=cmd_pull)

    s = sub.add_parser("validate", help="per-modality validation")
    common(s)
    s.add_argument("--suite", help="JSON suite: per modality a benchmark + smoke pairs")
    s.add_argument("--modality", action="append")
    s.add_argument("--backend", choices=("transformers", "fake"), default="transformers")
    s.add_argument("--dim", type=int, default=8)
    s.set_defaults(fn=cmd_validate)

    s = sub.add_parser("doctor", help="check the environment")
    common(s)
    s.set_defaults(fn=cmd_doctor)

    ev = sub.add_parser("eval", help="evaluation helpers").add_subparsers(dest="eval_cmd", required=True)
    s = ev.add_parser("build-srt", help="SRT files -> private text->audio golden set")
    s.add_argument("dir", help="directory scanned recursively for *.srt with a sibling media file")
    s.add_argument("--set", default="srt-audio")
    s.add_argument("--min-words", type=int, default=6)
    s.add_argument("--max-items", type=int, default=200)
    s.set_defaults(fn=cmd_build_srt)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.fn(args)
