"""material_audit ALBEDO_LOW: dielectric base colour below the physical floor (sRGB 30/255 = linear 0.0130) warns;
charcoal-dark (0.03 linear), black metals and emissive surfaces (screens, LEDs: black base + glow) do not."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import material_audit as au
from bx import checks, io

fresh()


def codes(name, **sockets):
    m, b, _ = L.new_material(name)
    for k, v in sockets.items():
        L.set_input(b, k.replace("_", " "), v)
    return {f["code"] for f in au.audit(only=name)["findings"] if f["material"] == name}


checks.close(au.ALBEDO_FLOOR_LIN, 0.0130, 5e-4, "documented floor = sRGB 30/255 in linear")
rows = {
    "black_dielectric": codes("a_black", Base_Color=(0.0, 0.0, 0.0, 1.0)),
    "near_floor_dielectric": codes("a_dark", Base_Color=(0.010, 0.010, 0.010, 1.0)),
    "charcoal_0.03": codes("a_charcoal", Base_Color=(0.03, 0.03, 0.03, 1.0)),
    "black_metal": codes("a_black_metal", Base_Color=(0.0, 0.0, 0.0, 1.0), Metallic=1.0),
    "black_emissive": codes("a_screen", Base_Color=(0.0, 0.0, 0.0, 1.0), Emission_Color=(0.2, 0.6, 1.0, 1.0), Emission_Strength=5.0),
}
io.result(codes={k: sorted(v) for k, v in rows.items()})
checks.truthy("ALBEDO_LOW" in rows["black_dielectric"], "pure-black dielectric warns")
checks.truthy("ALBEDO_LOW" in rows["near_floor_dielectric"], "0.010 linear dielectric warns")
checks.truthy("ALBEDO_LOW" not in rows["charcoal_0.03"], "charcoal 0.03 linear passes")
checks.truthy("ALBEDO_LOW" not in rows["black_metal"], "black metal: no ALBEDO_LOW (METAL_F0_LOW covers it)")
checks.truthy("ALBEDO_LOW" not in rows["black_emissive"], "emissive black base (screen/LED) is excluded")
io.result(ok=True)
