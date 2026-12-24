"""Apply a draft / preview / final render preset (Cycles or EEVEE) + colour management, DOF, motion blur, passes.

    blender -b scene.blend --python render_preset.py -- --engine CYCLES --quality final --res 1920 1080 \
        --view agx --look Punchy --exposure 0 --save out/lit.blend

Every attribute is set through a guarded setter, so a property missing on this Blender version is reported in
``skipped`` instead of crashing. Prints one ``BX_RESULT`` line with everything that was applied.
Importable: ``import render_preset; render_preset.apply_preset(scene, "CYCLES", "final")``.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _lr_lib  # noqa: E402
import bpy  # noqa: E402
from bx import compat, render  # noqa: E402

# ----------------------------------------------------------------- preset tables
# Cycles: noise budget + light paths. Few bounces + clamp_indirect + no caustics is the film-production default
# (fireflies vs. bias trade-off); raise only when the image proves it needs it (glass interiors, SSS skin).
CYCLES = {
    "draft":   dict(samples=24,  adaptive_threshold=0.10, max_bounces=4,  diffuse_bounces=2, glossy_bounces=2,
                    transmission_bounces=4, volume_bounces=0, transparent_max_bounces=4, sample_clamp_indirect=5.0,
                    denoising_quality="BALANCED", percent=50),
    "preview": dict(samples=96,  adaptive_threshold=0.03, max_bounces=6,  diffuse_bounces=3, glossy_bounces=3,
                    transmission_bounces=6, volume_bounces=1, transparent_max_bounces=6, sample_clamp_indirect=10.0,
                    denoising_quality="BALANCED", percent=100),
    "final":   dict(samples=512, adaptive_threshold=0.01, max_bounces=12, diffuse_bounces=4, glossy_bounces=4,
                    transmission_bounces=8, volume_bounces=2, transparent_max_bounces=8, sample_clamp_indirect=10.0,
                    denoising_quality="HIGH", percent=100),
}
EEVEE = {
    "draft":   dict(samples=16,  raytracing=False, rt_res="4", shadow_rays=1, shadow_steps=6,  vol_samples=32,
                    vol_tile="8", vol_shadows=False, jitter=False, percent=50),
    "preview": dict(samples=48,  raytracing=True,  rt_res="2", shadow_rays=1, shadow_steps=8,  vol_samples=64,
                    vol_tile="4", vol_shadows=True,  jitter=True,  percent=100),
    "final":   dict(samples=160, raytracing=True,  rt_res="1", shadow_rays=2, shadow_steps=12, vol_samples=128,
                    vol_tile="2", vol_shadows=True,  jitter=True,  percent=100),
}
# friendly pass name -> view-layer attributes (set when they exist on this build/engine)
PASSES = {
    "combined": ["use_pass_combined"], "z": ["use_pass_z"], "depth": ["use_pass_z"], "mist": ["use_pass_mist"],
    "normal": ["use_pass_normal"], "position": ["use_pass_position"], "vector": ["use_pass_vector"],
    "uv": ["use_pass_uv"], "ao": ["use_pass_ambient_occlusion"], "emit": ["use_pass_emit"],
    "environment": ["use_pass_environment"], "shadow": ["use_pass_shadow"],
    "diffuse": ["use_pass_diffuse_direct", "use_pass_diffuse_indirect", "use_pass_diffuse_color"],
    "glossy": ["use_pass_glossy_direct", "use_pass_glossy_indirect", "use_pass_glossy_color"],
    "transmission": ["use_pass_transmission_direct", "use_pass_transmission_indirect", "use_pass_transmission_color"],
    "subsurface": ["use_pass_subsurface_direct", "use_pass_subsurface_indirect", "use_pass_subsurface_color"],
    "cryptomatte": ["use_pass_cryptomatte_object", "use_pass_cryptomatte_material", "use_pass_cryptomatte_asset"],
    "object_index": ["use_pass_object_index"], "material_index": ["use_pass_material_index"],
    "shadow_catcher": ["cycles.use_pass_shadow_catcher"], "denoising_data": ["cycles.denoising_store_passes"],
}
VIEW_ALIASES = {
    "agx": "AgX", "neutral": "Khronos PBR Neutral", "khronos": "Khronos PBR Neutral", "standard": "Standard",
    "aces": "ACES 2.0", "aces1": "ACES 1.3", "filmic": "Filmic", "raw": "Raw",
}


def _set(obj, attr, value, applied, skipped, label=None):
    """setattr with a record; missing property or rejected enum goes to ``skipped``."""
    label = label or attr
    try:
        if not hasattr(obj, attr):
            raise AttributeError(attr)
        setattr(obj, attr, value)
        applied[label] = value if not hasattr(value, "name") else value.name
        return True
    except (AttributeError, TypeError, ValueError) as exc:
        skipped.append("%s=%r (%s)" % (label, value, str(exc).splitlines()[0][:80]))
        return False


def _resolve_object(obj):
    """Object or object name -> Object (KeyError naming the missing object, listing a few candidates)."""
    if isinstance(obj, bpy.types.Object):
        return obj
    found = bpy.data.objects.get(str(obj))
    if found is None:
        raise KeyError("focus object %r not found (have: %s)" % (obj, ", ".join(sorted(bpy.data.objects.keys())[:12])))
    return found


def apply_passes(scene, names, applied, skipped):
    vl = bpy.context.view_layer
    for name in names:
        key = name.strip().lower()
        if key not in PASSES:
            skipped.append("pass %r unknown (known: %s)" % (name, ", ".join(sorted(PASSES))))
            continue
        for path in PASSES[key]:
            owner, attr = (vl.cycles, path.split(".", 1)[1]) if path.startswith("cycles.") else (vl, path)
            _set(owner, attr, True, applied, skipped, "pass:" + path)


def apply_color(scene, view="agx", look="None", exposure=0.0, gamma=1.0, applied=None, skipped=None):
    """View transform + look + exposure (global brightness belongs in ``exposure``, never in scaled lamps)."""
    applied = {} if applied is None else applied
    skipped = [] if skipped is None else skipped
    vs = scene.view_settings
    wanted = VIEW_ALIASES.get(str(view).lower(), view)
    if _set(vs, "view_transform", wanted, applied, skipped):
        if wanted == "AgX":
            try:
                render._set_look(vs, look)
                applied["look"] = look
            except ValueError as exc:
                skipped.append("look (%s)" % str(exc)[:80])
        else:
            vs.look = "None"
    vs.exposure = float(exposure)
    vs.gamma = float(gamma)
    applied["exposure"] = float(exposure)
    return applied, skipped


def apply_preset(scene, engine="CYCLES", quality="preview", res=None, device="AUTO", percent=None,
                 view="agx", look="None", exposure=0.0, denoise=True, seed=None, dof_fstop=None,
                 focus_object=None, focus_distance=None, motion_blur=None, passes=(), exr_multilayer=False,
                 transparent=False):
    """Configure ``scene`` for ``engine`` ('CYCLES'/'EEVEE') at ``quality`` ('draft'/'preview'/'final').

    ``res`` (w, h) default: keep current. ``percent`` overrides the preset's resolution percentage: ``draft``
    renders at 50 % (``applied["effective_res"]`` = real output size) - pass ``percent=100`` for full-size drafts.
    ``focus_object``: an Object or its name (needs ``dof_fstop`` > 0; ``focus_distance`` is used when absent).
    ``motion_blur``: None = leave, 0 = off, else shutter in frames (0.5 = 180 degree shutter).
    Returns ``{"engine", "quality", "applied": {...}, "skipped": [...]}``."""
    if quality not in CYCLES:
        raise ValueError("quality must be draft/preview/final, got %r" % quality)
    eng = str(engine).upper()
    applied, skipped = {}, []
    res = res or (scene.render.resolution_x, scene.render.resolution_y)
    cfg = CYCLES[quality] if eng == "CYCLES" else EEVEE[quality]
    if hasattr(scene.render.image_settings, "media_type"):
        scene.render.image_settings.media_type = "IMAGE"   # bx.setup_render sets PNG, illegal while multilayer
    base = render.setup_render(eng, samples=cfg["samples"], res=res, denoise=denoise, device=device,
                               scene=scene, transparent=transparent)
    applied.update({"engine": base["engine"], "samples": cfg["samples"], "res": base["res"]})
    scene.render.resolution_percentage = int(percent or cfg["percent"])
    applied["percent"] = scene.render.resolution_percentage
    applied["effective_res"] = [int(scene.render.resolution_x * applied["percent"] / 100),
                               int(scene.render.resolution_y * applied["percent"] / 100)]
    if eng == "CYCLES":
        cy = scene.cycles
        _set(cy, "use_adaptive_sampling", True, applied, skipped)
        for key in ("adaptive_threshold", "max_bounces", "diffuse_bounces", "glossy_bounces", "transmission_bounces",
                    "volume_bounces", "transparent_max_bounces", "sample_clamp_indirect"):
            _set(cy, key, cfg[key], applied, skipped)
        _set(cy, "sample_clamp_direct", 0.0, applied, skipped)
        _set(cy, "caustics_reflective", False, applied, skipped)
        _set(cy, "caustics_refractive", False, applied, skipped)
        _set(cy, "use_light_tree", True, applied, skipped)
        _set(cy, "use_fast_gi", False, applied, skipped)
        if denoise:
            _set(cy, "denoiser", "OPENIMAGEDENOISE", applied, skipped)
            _set(cy, "denoising_quality", cfg["denoising_quality"], applied, skipped)
            _set(cy, "denoising_prefilter", "ACCURATE", applied, skipped)
            _set(cy, "denoising_input_passes", "RGB_ALBEDO_NORMAL", applied, skipped)
        if seed is not None:
            _set(cy, "seed", int(seed), applied, skipped)
            _set(cy, "use_animated_seed", False, applied, skipped)
        else:
            _set(cy, "use_animated_seed", True, applied, skipped)   # new noise pattern per frame (avoids dirty-window)
        _set(scene.render, "use_persistent_data", True, applied, skipped)   # keep BVH between animation frames
    else:
        ee = scene.eevee
        _set(ee, "taa_render_samples", cfg["samples"], applied, skipped)
        _set(ee, "use_raytracing", cfg["raytracing"], applied, skipped)
        rto = getattr(ee, "ray_tracing_options", None)
        if rto is not None:
            _set(rto, "resolution_scale", cfg["rt_res"], applied, skipped, "rt_resolution_scale")
        _set(ee, "shadow_ray_count", cfg["shadow_rays"], applied, skipped)
        _set(ee, "shadow_step_count", cfg["shadow_steps"], applied, skipped)
        _set(ee, "volumetric_samples", cfg["vol_samples"], applied, skipped)
        _set(ee, "volumetric_tile_size", cfg["vol_tile"], applied, skipped)
        _set(ee, "use_volumetric_shadows", cfg["vol_shadows"], applied, skipped)
        _set(ee, "use_shadows", True, applied, skipped)
        # soft shadows need per-light jitter to reach the right penumbra width (measured: 98 mm vs 136 mm)
        n = 0
        for lt in bpy.data.lights:
            if hasattr(lt, "use_shadow_jitter"):
                lt.use_shadow_jitter = cfg["jitter"]
                n += 1
        applied["light_shadow_jitter"] = [cfg["jitter"], n]
    apply_color(scene, view, look, exposure, applied=applied, skipped=skipped)
    if dof_fstop is not None and scene.camera is not None:
        dof = scene.camera.data.dof
        dof.use_dof = dof_fstop > 0
        if dof_fstop > 0:
            dof.aperture_fstop = float(dof_fstop)
            if focus_object:
                dof.focus_object = _resolve_object(focus_object)
            elif focus_distance:
                dof.focus_object = None
                dof.focus_distance = float(focus_distance)
        applied["dof"] = {"use": dof.use_dof, "fstop": dof.aperture_fstop,
                          "focus_object": dof.focus_object.name if dof.focus_object else None,
                          "focus_distance": dof.focus_distance}
    elif focus_object or focus_distance:
        skipped.append("focus_object/focus_distance ignored: set dof_fstop > 0 to enable DOF")
    if motion_blur is not None:
        scene.render.use_motion_blur = motion_blur > 0
        if motion_blur > 0:
            scene.render.motion_blur_shutter = float(motion_blur)
        applied["motion_blur"] = [scene.render.use_motion_blur, scene.render.motion_blur_shutter]
    if passes:
        apply_passes(scene, passes, applied, skipped)
    if exr_multilayer:
        im = scene.render.image_settings
        if hasattr(im, "media_type"):                      # 5.x: media_type first, then the format
            _set(im, "media_type", "MULTI_LAYER_IMAGE", applied, skipped)
        _set(im, "file_format", "OPEN_EXR_MULTILAYER", applied, skipped)   # the only enum left once media_type is multilayer
        _set(im, "color_depth", "16", applied, skipped)
        _set(im, "exr_codec", "DWAA", applied, skipped)
    return {"engine": scene.render.engine, "quality": quality, "applied": applied, "skipped": skipped}


def main():
    a = _lr_lib.io.parse_args({
        "--blend": {"default": "", "help": "open this .blend first (else current scene)"},
        "--engine": {"default": "CYCLES", "choices": ["CYCLES", "EEVEE"]},
        "--quality": {"default": "preview", "choices": ["draft", "preview", "final"]},
        "--res": {"type": int, "nargs": 2, "default": None, "help": "W H"},
        "--percent": {"type": int, "default": None},
        "--device": {"default": "AUTO", "choices": ["AUTO", "CPU", "GPU"]},
        "--view": {"default": "agx", "help": "agx | neutral | standard | aces | filmic"},
        "--look": {"default": "None", "help": "AgX look: Punchy, High Contrast, ..."},
        "--exposure": {"type": float, "default": 0.0, "help": "stops; global brightness lives here"},
        "--no-denoise": False,
        "--seed": {"type": int, "default": None, "help": "fixed Cycles seed (reproducible stills)"},
        "--dof-fstop": {"type": float, "default": None, "help": ">0 enables DOF; 0 disables"},
        "--focus-object": {"default": ""}, "--focus-distance": {"type": float, "default": None},
        "--motion-blur": {"type": float, "default": None, "help": "shutter in frames (0.5 = 180 deg); 0 = off"},
        "--passes": {"default": "", "help": "comma list: z,mist,normal,ao,cryptomatte,diffuse,glossy,..."},
        "--exr-multilayer": False, "--transparent": False,
        "--save": {"default": ""},
    })
    sc = _lr_lib.open_blend(a.blend)
    passes = [p for p in a.passes.split(",") if p.strip()]
    out = apply_preset(sc, a.engine, a.quality, res=tuple(a.res) if a.res else None, device=a.device,
                       percent=a.percent, view=a.view, look=a.look, exposure=a.exposure, denoise=not a.no_denoise,
                       seed=a.seed, dof_fstop=a.dof_fstop, focus_object=a.focus_object or None,
                       focus_distance=a.focus_distance, motion_blur=a.motion_blur, passes=passes,
                       exr_multilayer=a.exr_multilayer, transparent=a.transparent)
    _lr_lib.finish(a, ok=True, **out)


if __name__ == "__main__":
    main()
