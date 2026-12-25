"""The blender_craft bootstrap and ``bx.io`` path rules, also with Windows path semantics (``ntpath``) on any host."""
import json
import ntpath
import os
import sys
import tempfile
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / ".pi" / "skills" / "blender" / "scripts"))
import _craft_boot as boot  # noqa: E402
from bx import io  # noqa: E402

IN, OUT = "C:/Tmp/pi-craft-1/in", "C:/Tmp/pi-craft-1/out"      # the runner always sends forward slashes


class windows:
    """Run ``bx.io`` and the bootstrap with ``os.path`` = ``ntpath``."""

    def __enter__(self):
        nt = types.SimpleNamespace(path=ntpath, sep="\\", getcwd=lambda: "C:\\Tmp", walk=os.walk)
        self.saved = io.os, boot.os
        io.os = boot.os = nt

    def __exit__(self, *_exc):
        io.configure()
        io.os, boot.os = self.saved


def refused(path):
    try:
        io.safe_path(path)
    except SystemExit:
        return io.recorded()["code"] == "spec-invalid"
    return False


def test_windows_safe_path():
    with windows():
        io.configure(IN, OUT)
        assert io.safe_path("sub/p.blend") == "C:\\Tmp\\pi-craft-1\\out\\sub\\p.blend"
        assert io.safe_path(OUT + "/p.blend") == "C:\\Tmp\\pi-craft-1\\out\\p.blend"
        assert io.safe_path("c:\\tmp\\pi-craft-1\\in\\a.png")          # drive and case do not matter on Windows
        for bad in ("C:/Tmp/pi-craft-1/out-other/x", "D:/x", "..\\x", "~/x"):
            assert refused(bad), bad


def test_windows_inside_and_rewrite():
    with windows():
        assert io.inside("C:\\Tmp\\pi-craft-1\\in\\t\\wood.png", IN, OUT)
        assert not io.inside("C:\\Tmp\\pi-craft-1\\inner\\wood.png", IN, OUT)
        convert = boot._converter([(OUT, "blender-out"), (IN, "")])
        assert convert("C:\\Tmp\\pi-craft-1\\out\\a\\b.blend") == "blender-out/a/b.blend"
        assert convert(OUT + "/b.blend") == "blender-out/b.blend"
        assert convert("C:\\Tmp\\pi-craft-1\\in\\t\\w.png") == "t/w.png"
        assert convert("cannot read C:\\Tmp\\pi-craft-1\\in\\w.png now") == "cannot read w.png now"


def test_posix_rewrite():
    convert = boot._converter([("/out", "blender-out"), ("/in", "")])
    assert convert("/out/a/b.blend") == "blender-out/a/b.blend"
    assert convert("/in/a.png") == "a.png" and convert("/out") == "blender-out" and convert("/in") == "."
    for same in ("https://x/in/y", "a/in/b", "/inside/x", "~/in/x"):
        assert convert(same) == same, same
    assert boot._rewrite({"/in/k": [float("nan"), float("inf"), 1.5]}, convert) == {"k": [None, None, 1.5]}


def test_json_outputs_are_relative_to_themselves():
    root = os.path.realpath(tempfile.mkdtemp(prefix="bx_boot_"))
    a, b = os.path.join(root, "in"), os.path.join(root, "out")
    os.makedirs(os.path.join(b, "ref"))
    doc = Path(b) / "ref" / "views.json"
    doc.write_text(json.dumps({"mask": b + "/ref/m.png", "blend": b + "/w.blend", "image": a + "/tex/i.png", "n": 1}))
    boot._clean_json_outputs({"in": a, "out": b, "output_label": "blender-out"})
    assert json.loads(doc.read_text()) == {"mask": "m.png", "blend": "../w.blend", "image": "../../tex/i.png", "n": 1}


for fn in (test_windows_safe_path, test_windows_inside_and_rewrite, test_posix_rewrite, test_json_outputs_are_relative_to_themselves):
    fn()
    print("ok", fn.__name__)
