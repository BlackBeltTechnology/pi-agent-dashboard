"""Static audit of the materials in the session: wrong colour spaces, impossible PBR values, missing UVs.

Usage::

    blender -b --python-exit-code 1 --python material_audit.py -- --blend scene.blend [--strict] [--only bx_steel] [--obj Crate Chair]

Every finding is ``{"level": "error"|"warn", "code": ..., "material": ..., "msg": ...}``. Errors mean the
material renders wrong (colour space, missing UV/file, direct image->Normal, impossible values); warnings are
suspect values (fractional metallic, albedo outside 30..240 sRGB - ALBEDO_LOW skips metals and emissive surfaces -,
Add Shader, bump distance, noise detail).
``--strict`` exits non-zero when there is any error. Prints one ``BX_RESULT`` line.
"""
import os
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[2] / "blender" / "scripts" / "common")]
import _mat_lib as L  # noqa: E402
from _mat_lib import bpy  # noqa: E402
from texture_roles import classify_texture  # noqa: E402

DATA_TARGETS = {"Roughness", "Metallic", "Normal", "Coat Roughness", "Coat Weight", "Alpha", "Subsurface Weight",
                "Specular IOR Level", "Anisotropic", "Transmission Weight", "Sheen Weight", "Height", "Displacement"}
COLOR_TARGETS = {"Base Color", "Emission Color"}
ALBEDO_FLOOR_LIN = L.DIELECTRIC_ALBEDO_LIN[0]     # sRGB 30/255 = 0.0130 linear: darkest real dielectric (coal/black velvet ~0.02-0.04)


def _iter_trees(mat):
    """Yield every node tree of a material, including nested group trees (each once)."""
    seen = set()
    stack = [mat.node_tree] if mat.node_tree else []
    while stack:
        nt = stack.pop()
        if nt is None or nt.name_full in seen:
            continue
        seen.add(nt.name_full)
        yield nt
        for n in nt.nodes:
            if n.type == "GROUP" and n.node_tree:
                stack.append(n.node_tree)


def _downstream_terminals(node):
    """Set of ``(node.type, input name)`` reached by following output links of ``node`` (no group descent)."""
    out, seen, stack = set(), set(), [node]
    while stack:
        n = stack.pop()
        if n.name in seen:
            continue
        seen.add(n.name)
        for s in n.outputs:
            for lk in s.links:
                to = lk.to_node
                if to.type in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL") or to.type.startswith("BSDF_") or to.type == "EMISSION":
                    out.add((to.type, lk.to_socket.name))
                else:
                    stack.append(to)
    return out


def _uv_based(img_node):
    """True when the image node samples through a UV map (unlinked vector or TexCoord.UV / UV Map node)."""
    sock = img_node.inputs["Vector"]
    seen = 0
    while sock.is_linked and seen < 20:
        seen += 1
        frm = sock.links[0].from_node
        if frm.type == "TEX_COORD":
            return sock.links[0].from_socket.name == "UV"
        if frm.type == "UVMAP":
            return True
        vec_in = next((i for i in frm.inputs if i.name == "Vector" and i.type == "VECTOR"), None)
        if vec_in is None:
            return False
        sock = vec_in
    return not sock.is_linked


def _const(sock):
    """Default value of an unlinked socket, else None."""
    if sock.is_linked or not hasattr(sock, "default_value"):
        return None
    v = sock.default_value
    return v if isinstance(v, (int, float, bool)) else tuple(v)


def _name_match(name, only):
    return name == only or name.startswith(only)


def _scope(only, objects):
    """Resolve the audit scope -> ``(mesh objects in scope, material names in scope)``.

    ``objects`` (names or objects) limits the audit to those meshes and the materials they use.
    ``only`` keeps materials whose name equals/starts with it, plus the meshes using one of them; a mesh whose own
    name matches ``only`` is in scope too (with its materials). Nothing else in the file is reported.
    """
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if objects:
        wanted = {o if isinstance(o, str) else o.name for o in objects}
        missing = wanted - {o.name for o in bpy.data.objects}
        if missing:
            raise KeyError("object(s) not found: %s" % ", ".join(sorted(missing)))
        meshes = [o for o in meshes if o.name in wanted]

    def mats_of(o):
        return {sl.material.name for sl in o.material_slots if sl.material}

    if not only:
        return meshes, ({n for o in meshes for n in mats_of(o)} if objects else {m.name for m in bpy.data.materials})
    mat_ok = {m.name for m in bpy.data.materials if _name_match(m.name, only)}
    hit = [o for o in meshes if _name_match(o.name, only)]
    scope = [o for o in meshes if o in hit or mats_of(o) & mat_ok]
    names = {n for o in scope for n in mats_of(o) if n in mat_ok or o in hit}
    if not objects:
        names |= mat_ok                              # a matching material nobody uses is still audited
    return scope, names


def audit(only=None, objects=None):
    """Audit materials, restricted by scope. Returns ``{errors, warnings, materials, findings}``.

    ``only``: material name (or name prefix) - or an object name/prefix - to audit; every other material and mesh is
    ignored (no ``NO_MATERIAL`` noise from the rest of the scene). ``objects``: names/objects to restrict to (their
    materials only). Without either, the whole file is audited.
    """
    findings = []

    def add(level, code, mat, msg, **kw):
        findings.append(dict(level=level, code=code, material=mat.name, msg=msg, **kw))

    scope_objs, mat_names = _scope(only, objects)
    users = {}
    for o in scope_objs:
        for sl in o.material_slots:
            if sl.material:
                users.setdefault(sl.material.name, []).append(o)
    mats = [m for m in bpy.data.materials if m.node_tree and m.name in mat_names]
    for mat in mats:
        for nt in _iter_trees(mat):
            for n in nt.nodes:
                if n.type == "TEX_IMAGE" and n.image is not None:
                    _audit_image(n, mat, users.get(mat.name, []), add)
                elif n.type == "BSDF_PRINCIPLED":
                    _audit_principled(n, mat, add)
                elif n.type == "BUMP":
                    d = _const(n.inputs["Distance"])
                    if d is not None and d > 0.05:
                        add("warn", "BUMP_DISTANCE", mat, "Bump Distance %.3g m > 0.05; Distance is the real height of the 0..1 map - lower Distance, not Strength" % d, node=n.name)
                elif n.type == "TEX_NOISE":
                    det = _const(n.inputs["Detail"])
                    if det is not None and det > 6:
                        add("warn", "NOISE_DETAIL", mat, "Noise Detail %.1f > 6 (cost doubles per level)" % det, node=n.name)
                elif n.type == "ADD_SHADER":
                    add("warn", "ADD_SHADER", mat, "Add Shader does not conserve energy; use Mix Shader / Principled layers", node=n.name)
        if mat.node_tree and not any(n.type == "BSDF_PRINCIPLED" for nt in _iter_trees(mat) for n in nt.nodes):
            add("warn", "NO_PRINCIPLED", mat, "no Principled BSDF in material")
        _audit_relief(mat, add)
    for o in scope_objs:
        if not any(sl.material for sl in o.material_slots):
            findings.append(dict(level="warn", code="NO_MATERIAL", material="", msg="mesh %s has no material" % o.name, object=o.name))
    errs = [f for f in findings if f["level"] == "error"]
    warns = [f for f in findings if f["level"] == "warn"]
    return dict(errors=len(errs), warnings=len(warns), materials=len(mats), findings=findings)


def _audit_image(n, mat, objs, add):
    img = n.image
    fname = os.path.basename(img.filepath) if img.filepath else img.name
    role = classify_texture(fname) or classify_texture(img.name)
    cs = img.colorspace_settings.name
    if role is not None:
        want = L.colorspace_for_role(role)
        if want == "Non-Color" and cs not in ("Non-Color", "Raw", "Linear Rec.709", "Linear"):
            add("error", "IMG_COLORSPACE", mat, "%s is a '%s' map but colour space is %s (must be Non-Color)" % (img.name, role, cs), node=n.name, image=img.name)
        elif want == "sRGB" and cs not in ("sRGB", "sRGB Rec.709", "Filmic sRGB"):
            add("error", "IMG_COLORSPACE", mat, "%s is a colour map but colour space is %s (must be sRGB)" % (img.name, cs), node=n.name, image=img.name)
    else:
        terms = _downstream_terminals(n)
        names = {t[1] for t in terms}
        if names & DATA_TARGETS and not names & COLOR_TARGETS and cs == "sRGB":
            add("error", "IMG_COLORSPACE", mat, "%s feeds data input(s) %s but is sRGB" % (img.name, sorted(names & DATA_TARGETS)), node=n.name, image=img.name)
        if names & COLOR_TARGETS and not names & DATA_TARGETS and cs == "Non-Color":
            add("error", "IMG_COLORSPACE", mat, "%s feeds colour input(s) %s but is Non-Color" % (img.name, sorted(names & COLOR_TARGETS)), node=n.name, image=img.name)
    for out in n.outputs:
        for lk in out.links:
            if lk.to_node.type == "BSDF_PRINCIPLED" and lk.to_socket.name in ("Normal", "Coat Normal"):
                add("error", "NORMAL_DIRECT", mat, "image %s linked straight into %s - route through a Normal Map node" % (img.name, lk.to_socket.name), node=n.name)
    if img.source == "FILE" and not img.packed_file and img.filepath:
        if not os.path.exists(bpy.path.abspath(img.filepath)):
            add("error", "MISSING_FILE", mat, "image file missing: %s" % img.filepath, image=img.name)
    if img.source == "GENERATED" and img.is_dirty and not img.packed_file:
        add("warn", "UNSAVED_IMAGE", mat, "generated image %s is not saved/packed (scripts never save images with the .blend)" % img.name, image=img.name)
    if _uv_based(n):
        for o in objs:
            if not o.data.uv_layers:
                add("error", "MISSING_UV", mat, "object %s has no UV map but %s samples UVs (use ensure_uv, or box/triplanar projection)" % (o.name, n.name), object=o.name)


def _audit_principled(n, mat, add):
    ins = n.inputs
    metal = _const(ins["Metallic"])
    rough = _const(ins["Roughness"])
    base = _const(ins["Base Color"])
    if metal is not None and not (abs(metal) < 1e-3 or abs(metal - 1.0) < 1e-3):
        add("warn", "METALLIC_FRACTIONAL", mat, "constant Metallic %.3f; real materials are 0 or 1 (use a mask for transitions)" % metal, node=n.name)
    if rough is not None:
        if rough < 0.0 or rough > 1.0:
            add("error", "ROUGHNESS_RANGE", mat, "Roughness %.3f outside 0..1" % rough, node=n.name)
        elif rough < 0.02 and (_const(ins["Transmission Weight"]) or 0.0) < 0.5:
            add("warn", "ROUGHNESS_MIRROR", mat, "Roughness %.3f on a non-transmissive surface = perfect mirror; real surfaces start ~0.03" % rough, node=n.name)
    if base is not None:
        lum = L.luminance(base[:3])
        lo, hi = L.DIELECTRIC_ALBEDO_LIN
        if metal is not None and metal >= 0.5:
            if lum < 0.35:
                add("warn", "METAL_F0_LOW", mat, "metal Base Color luminance %.2f (linear) < 0.35; metal F0 is usually >= 0.45" % lum, node=n.name)
        elif metal is not None:
            if lum < lo - 1e-4 and (_const(ins["Transmission Weight"]) or 0.0) < 0.5 and (_const(ins["Alpha"]) or 1.0) > 0.99 \
                    and not _emissive(ins):
                add("warn", "ALBEDO_LOW", mat, "dielectric albedo %.3f (linear) below sRGB 30 (%.3f); no real material is that black" % (lum, lo), node=n.name)
            elif lum > hi + 1e-4 and (_const(ins["Transmission Weight"]) or 0.0) < 0.5:
                add("warn", "ALBEDO_HIGH", mat, "dielectric albedo %.3f (linear) above sRGB 240 (%.3f); fresh snow is ~0.9" % (lum, hi), node=n.name)
    spec = _const(ins["Specular IOR Level"])
    if spec is not None and not 0.3 <= spec <= 0.7:
        add("warn", "SPECULAR_LEVEL", mat, "Specular IOR Level %.2f far from 0.5 (physical default)" % spec, node=n.name)
    ior = _const(ins["IOR"])
    if ior is not None and not 1.0 <= ior <= 3.0:
        add("error", "IOR_RANGE", mat, "IOR %.2f outside 1..3" % ior, node=n.name)
    emit_c, emit_s = ins["Emission Color"], _const(ins["Emission Strength"])
    if emit_s == 0.0:
        c = _const(emit_c)
        if emit_c.is_linked or (c is not None and not all(abs(x - 1.0) < 1e-3 for x in c[:3]) and any(x > 1e-3 for x in c[:3])):
            add("warn", "EMISSION_STRENGTH_ZERO", mat, "Emission Color set but Emission Strength is 0 (5.x default) - nothing glows", node=n.name)
    sss, scale = _const(ins["Subsurface Weight"]), _const(ins["Subsurface Scale"])
    if sss and scale is not None and scale > 0.1:
        add("warn", "SSS_SCALE_LARGE", mat, "Subsurface Scale %.3f m is large for human-size objects (skin 0.005-0.04)" % scale, node=n.name)


def _emissive(ins):
    """True when the Principled glows (Emission Strength > 0 with a non-black or linked Emission Color): screens/LEDs
    legitimately have a black base, so ALBEDO_LOW skips them."""
    strength, col = ins["Emission Strength"], ins["Emission Color"]
    s = _const(strength)
    if s is not None and s <= 0.0:
        return False
    c = _const(col)
    return col.is_linked or (c is not None and max(c[:3]) > 1e-3)


def _audit_relief(mat, add):
    """Normal map + real displacement together double the relief (they encode the same height)."""
    if not mat.node_tree:
        return
    nodes = mat.node_tree.nodes
    has_nmap = any(n.type == "NORMAL_MAP" and n.outputs["Normal"].is_linked for n in nodes)
    out = next((n for n in nodes if n.type == "OUTPUT_MATERIAL"), None)
    disp = out is not None and out.inputs["Displacement"].is_linked
    if has_nmap and disp and getattr(mat, "displacement_method", "BUMP") in ("DISPLACEMENT", "BOTH"):
        add("warn", "NORMAL_PLUS_DISPLACEMENT", mat, "Normal Map and true Displacement both active - the same relief is applied twice; keep one")


def main():
    from bx import io
    a = io.parse_args({"--blend": {"default": ""}, "--only": {"default": ""}, "--strict": False,
                       "--obj": {"type": str, "nargs": "*", "default": [], "help": "audit only these objects (and their materials)"},
                       "--max-findings": {"type": int, "default": 60}})
    L.open_blend(a.blend)
    rep = audit(only=a.only or None, objects=a.obj or None)
    rep["findings"] = rep["findings"][: a.max_findings]
    if a.strict:
        io.gate(rep["errors"] == 0, "material_audit: %d error(s)" % rep["errors"], **rep)
    else:
        io.report(rep["errors"] == 0, **rep)


if __name__ == "__main__":
    main()
