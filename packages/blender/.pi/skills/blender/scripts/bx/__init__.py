"""bx - shared helpers for headless Blender 5.x scripts (4.2-5.x aware).

Import from a sibling skill script::

    import sys; from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "blender" / "scripts"))
    from bx import compat, io, scene, render, checks
"""
from . import compat, io, scene, render, checks  # noqa: F401

__version__ = "0.1.0"
__all__ = ["compat", "io", "scene", "render", "checks"]
