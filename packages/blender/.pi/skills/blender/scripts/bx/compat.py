"""Blender 4.2 -> 5.x compatibility helpers. Everything version-dependent lives here."""
import re

import bpy

# Legacy (3.x / early 4.0) Principled BSDF socket names -> Principled v2 names (4.0+).
_LEGACY_PRINCIPLED = {
    "Subsurface": "Subsurface Weight",
    "Subsurface Color": "Base Color",       # removed in 4.0; SSS tint now comes from Base Color
    "Specular": "Specular IOR Level",
    "Transmission": "Transmission Weight",
    "Clearcoat": "Coat Weight",
    "Clearcoat Roughness": "Coat Roughness",
    "Clearcoat Normal": "Coat Normal",
    "Coat": "Coat Weight",
    "Sheen": "Sheen Weight",
    "Emission": "Emission Color",
}


def blender_version():
    """Return ``bpy.app.version`` as a tuple, e.g. ``(5, 3, 0)``."""
    return tuple(bpy.app.version)


def enum_ids(owner, prop):
    """Return all valid identifiers of a (possibly dynamic) enum property.

    ``bl_rna.properties[p].enum_items`` is context-filtered for dynamic enums (render engine,
    view transform, look), so the reliable way is to provoke the TypeError and parse it.
    The current value is restored.
    """
    cur = getattr(owner, prop)
    try:
        setattr(owner, prop, "__bx_invalid__")
    except TypeError as exc:
        found = re.findall(r"'([^']*)'", str(exc).split("not found in", 1)[-1])
        return found
    finally:
        setattr(owner, prop, cur)
    return []


def eevee_engine_id():
    """EEVEE render-engine id valid on this build.

    4.2-4.5: ``BLENDER_EEVEE_NEXT``; 5.0+ and <4.2: ``BLENDER_EEVEE``. Verified against the
    engine enum of the running scene, falling back to the version rule.
    """
    scene = bpy.context.scene
    ids = enum_ids(scene.render, "engine")
    for cand in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        if cand in ids:
            return cand
    return "BLENDER_EEVEE_NEXT" if (4, 2) <= blender_version() < (5, 0) else "BLENDER_EEVEE"


def principled_input(bsdf, name):
    """Return the input socket ``name`` of a Principled BSDF node (legacy names accepted).

    Tries the name as given, then its Principled-v2 equivalent (``Specular`` ->
    ``Specular IOR Level``, ``Clearcoat`` -> ``Coat Weight``, ``Emission`` -> ``Emission Color`` ...).
    Raises ``KeyError`` listing valid names when nothing matches.
    """
    sockets = bsdf.inputs
    for cand in (name, _LEGACY_PRINCIPLED.get(name)):
        if cand and cand in sockets:
            return sockets[cand]
    raise KeyError("Principled BSDF has no input %r (valid: %s)" % (name, ", ".join(s.name for s in sockets)))


def _is_slotted(action):
    return hasattr(action, "slots") and hasattr(action, "layers")


def _slot_matches(slot, wanted):
    if wanted is None:
        return True
    if isinstance(wanted, str):
        return slot.identifier == wanted or slot.name_display == wanted
    return slot == wanted


def action_fcurves(action, slot=None):
    """List the F-curves of ``action`` on any Blender version.

    5.0+ (and 4.4+ slotted actions): walks ``layers -> strips -> channelbag(slot).fcurves``;
    ``action.fcurves`` no longer exists on 5.0+. Pass ``slot`` (ActionSlot or identifier string)
    to restrict to one slot, else curves of all slots are returned. Legacy actions
    (<4.4) return ``list(action.fcurves)``.
    """
    if action is None:
        return []
    if not _is_slotted(action):
        return list(action.fcurves)
    out = []
    for layer in action.layers:
        for strip in layer.strips:
            if not hasattr(strip, "channelbag"):
                continue
            for sl in action.slots:
                if _slot_matches(sl, slot):
                    bag = strip.channelbag(sl)
                    if bag is not None:
                        out.extend(bag.fcurves)
    return out


def ensure_action_slot(id_block):
    """Make sure ``id_block`` has animation_data + an Action + an assigned slot; return the slot.

    On legacy (<4.4) Blender there are no slots: the action is created/assigned and ``None``
    is returned. Safe to call repeatedly (idempotent).
    """
    ad = id_block.animation_data or id_block.animation_data_create()
    if ad.action is None:
        ad.action = bpy.data.actions.new(id_block.name + "Action")
    act = ad.action
    if not _is_slotted(act):
        return None
    slot = getattr(ad, "action_slot", None)
    if slot is None:
        id_type = getattr(id_block, "id_type", "OBJECT")
        slot = None
        for s in act.slots:  # reuse a matching slot (e.g. after copying an action)
            if s.target_id_type == id_type and s.identifier.endswith(id_block.name):
                slot = s
                break
        if slot is None:
            slot = act.slots.new(id_type=id_type, name=id_block.name)
        ad.action_slot = slot
    return slot


def set_gn_input(modifier, identifier, value):
    """Set a Geometry Nodes modifier input on 4.x and 5.x.

    5.x: ``mod["Socket_2"] = v`` raises TypeError; values live in ``mod.properties.inputs``.
    Object/Collection/Material sockets hold a ``{'value', 'type'}`` group there — assign to
    ``["value"]``; assigning the ID directly corrupts the group and the next depsgraph update hangs.
    4.x: falls back to the ID-property style ``mod[identifier] = value``.
    """
    props = getattr(modifier, "properties", None)
    inputs = getattr(props, "inputs", None) if props is not None else None
    if inputs is None:
        modifier[identifier] = value
        return
    import bpy
    slot = inputs[identifier]
    if isinstance(value, bpy.types.ID) or (hasattr(slot, "keys") and "value" in slot.keys()):
        slot["value"] = value
    else:
        inputs[identifier] = value
