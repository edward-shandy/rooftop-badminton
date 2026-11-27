"""Builds the M0 rooftop blockout and exports it to public/assets/rooftop_blockout.glb.

Run it headless from the repo root:

    npm run assets:blockout

Sizes and colours come from shared/court.json so the game and the art never drift apart.
Positions in this file are written in Three.js axes (x right, y up, z towards the camera)
and converted to Blender axes by `b()`; the glTF exporter converts them back on export.

This is a blockout: plain boxes, cylinders and flat colours. Real models, lightmap UVs and
baking come in M3.
"""

import json
import math
import os
import random
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = json.load(open(os.path.join(ROOT, "shared", "court.json")))
COURT = DATA["court"]
ROOF = DATA["roof"]
PAL = DATA["palette"]
OUT = os.path.join(ROOT, "public", "assets", "rooftop_blockout.glb")


# --- helpers ---------------------------------------------------------------------------

def b(x, y, z):
    """Three.js (x, y, z) -> Blender (x, -z, y)."""
    return (x, -z, y)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


MATERIALS = {}


def mat(key, roughness=0.85, emission=0.0, alpha=1.0):
    name = f"M_{key}"
    if name in MATERIALS:
        return MATERIALS[name]
    hexv = PAL[key].lstrip("#")
    rgb = [srgb_to_linear(int(hexv[i:i + 2], 16) / 255) for i in (0, 2, 4)]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*rgb, 1.0)
    p.inputs["Roughness"].default_value = roughness
    if emission > 0:
        p.inputs["Emission Color"].default_value = (*rgb, 1.0)
        p.inputs["Emission Strength"].default_value = emission
    if alpha < 1.0:
        p.inputs["Alpha"].default_value = alpha
    MATERIALS[name] = m
    return m


def finish(obj, name, material, collection):
    obj.name = name
    obj.data.name = name
    obj.data.materials.clear()
    obj.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for c in obj.users_collection:
        c.objects.unlink(obj)
    collection.objects.link(obj)
    return obj


def box(name, center, size, material, col):
    """center and size are in Three.js axes: size = (width x, height y, depth z)."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=b(*center))
    o = bpy.context.active_object
    o.scale = (size[0], size[2], size[1])
    return finish(o, name, material, col)


def box_span(name, x0, x1, y0, y1, z0, z1, material, col):
    """Box from min/max corners in Three.js axes."""
    return box(name, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
               (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)), material, col)


def cylinder(name, base, radius, height, material, col, verts=24):
    """Upright cylinder standing on `base` (Three.js axes)."""
    x, y, z = base
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=height,
                                        location=b(x, y + height / 2, z))
    return finish(bpy.context.active_object, name, material, col)


def cone(name, base, r1, r2, height, material, col, verts=24):
    x, y, z = base
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=height,
                                    location=b(x, y + height / 2, z))
    return finish(bpy.context.active_object, name, material, col)


def blob(name, center, radius, material, col):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=radius, location=b(*center))
    o = bpy.context.active_object
    o.scale = (1.0, 1.0, 0.8)
    return finish(o, name, material, col)


def new_collection(name):
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    return o


# --- scene -----------------------------------------------------------------------------

def reset():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for item in list(block):
            block.remove(item)


def build_roof(col):
    t = ROOF["parapetThickness"]
    h = ROOF["parapetHeight"]
    x0, x1, z0, z1 = ROOF["minX"], ROOF["maxX"], ROOF["minZ"], ROOF["maxZ"]
    box_span("Roof_Floor", x0, x1, -0.3, 0.0, z0, z1, mat("concrete", 0.95), col)
    # The building under the roof, so its edge reads as a tower from above.
    box_span("Roof_Body", x0, x1, -40.0, -0.3, z0, z1, mat("parapet"), col)

    walls = [
        ("Back", x0, x1, z0, z0 + t),
        ("Left", x0, x0 + t, z0, z1),
        ("Right", x1 - t, x1, z0, z1),
        ("Front", x0, x1, z1 - t, z1),
    ]
    for name, ax0, ax1, az0, az1 in walls:
        # The wall nearest the camera is kept low so it never blocks the court.
        wall_h = 0.35 if name == "Front" else h
        box_span(f"Parapet_{name}", ax0, ax1, 0.0, wall_h, az0, az1, mat("parapet"), col)
        box_span(f"ParapetCap_{name}", ax0 - 0.04, ax1 + 0.04, wall_h, wall_h + 0.08,
                 az0 - 0.04, az1 + 0.04, mat("parapetCap"), col)


def build_court(col):
    L = COURT["length"]
    W = COURT["widthDoubles"]
    Ws = COURT["widthSingles"]
    lw = COURT["lineWidth"]
    hl = L / 2
    ss = COURT["shortServiceFromNet"]
    ls = hl - COURT["longServiceDoublesFromBack"]

    # Stacked a millimetre apart so the colours never z-fight.
    box_span("Court_Base", -W / 2, W / 2, 0.0, 0.006, -hl, hl, mat("teal", 0.9), col)
    box_span("Court_FrontZone", -W / 2, W / 2, 0.0, 0.007, -ss, ss, mat("terracotta", 0.9), col)

    lines = []
    y0, y1 = 0.0, 0.008
    line = mat("line", 0.8)
    for sx in (-1, 1):
        lines.append(box_span("L", sx * W / 2 - sx * lw, sx * W / 2, y0, y1, -hl, hl, line, col))
        lines.append(box_span("L", sx * Ws / 2 - sx * lw, sx * Ws / 2, y0, y1, -hl, hl, line, col))
    for sz in (-1, 1):
        lines.append(box_span("L", -W / 2, W / 2, y0, y1, sz * hl - sz * lw, sz * hl, line, col))
        lines.append(box_span("L", -W / 2, W / 2, y0, y1, sz * ls - sz * lw, sz * ls, line, col))
        lines.append(box_span("L", -W / 2, W / 2, y0, y1, sz * ss, sz * (ss + lw), line, col))
        lines.append(box_span("L", -lw / 2, lw / 2, y0, y1, sz * ss, sz * hl, line, col))
    join(lines, "Court_Lines")


def build_net(col):
    W = COURT["widthDoubles"]
    top = COURT["netHeightPost"]
    depth = COURT["netMeshDepth"]
    dark = mat("netDark", 0.7)
    for sx, label in ((-1, "L"), (1, "R")):
        x = sx * (W / 2 + 0.05)
        cylinder(f"NetPost_{label}", (x, 0.0, 0.0), 0.035, top + 0.02, dark, col, 16)
        box(f"NetFoot_{label}", (x, 0.04, 0.0), (0.22, 0.08, 0.5), dark, col)
    box_span("Net_Mesh", -W / 2, W / 2, top - depth, top - 0.04, -0.006, 0.006,
             mat("netDark", 0.9, alpha=0.55), col)
    box_span("Net_Tape", -W / 2, W / 2, top - 0.05, top, -0.012, 0.012, mat("line", 0.6), col)


def build_props(col):
    z0 = ROOF["minZ"]
    x0, x1 = ROOF["minX"], ROOF["maxX"]

    # Stair hut with a teal door, back-left corner.
    box_span("Hut", x0 + 0.35, x0 + 3.6, 0.0, 3.0, z0 + 0.35, z0 + 3.2, mat("cream"), col)
    box_span("Hut_Roof", x0 + 0.2, x0 + 3.75, 3.0, 3.18, z0 + 0.2, z0 + 3.35, mat("parapetCap"), col)
    box_span("Hut_Door", x0 + 1.6, x0 + 2.6, 0.0, 2.1, z0 + 3.2, z0 + 3.26, mat("tealDoor", 0.6), col)

    # Water tank on legs, beside the hut.
    tx, tz = x0 + 2.2, z0 + 5.0
    for dx, dz in ((-0.8, -0.8), (0.8, -0.8), (-0.8, 0.8), (0.8, 0.8)):
        cylinder("Tank_Leg", (tx + dx, 0.0, tz + dz), 0.07, 1.4, mat("wood"), col, 8)
    cylinder("Tank_Body", (tx, 1.4, tz), 1.25, 1.9, mat("cream"), col, 32)
    cone("Tank_Lid", (tx, 3.3, tz), 1.35, 0.15, 0.6, mat("parapetCap"), col, 32)

    # AC unit against the back wall.
    box_span("AC_Unit", 0.6, 1.8, 0.0, 0.8, z0 + 0.4, z0 + 0.95, mat("cream", 0.6), col)

    # Umbrella and a small table, back-right.
    ux, uz = x1 - 2.2, z0 + 2.4
    cylinder("Umbrella_Pole", (ux, 0.0, uz), 0.04, 2.5, mat("wood"), col, 8)
    cone("Umbrella_Top", (ux, 2.2, uz), 1.6, 0.05, 0.6, mat("terracotta", 0.8), col, 16)
    cylinder("Table_Top", (ux + 0.6, 0.7, uz + 0.4), 0.45, 0.05, mat("cream"), col, 20)
    cylinder("Table_Leg", (ux + 0.6, 0.0, uz + 0.4), 0.05, 0.7, mat("wood"), col, 8)

    # Potted plants along both sides.
    for i, (px, pz) in enumerate(((x0 + 1.0, -6.5), (x0 + 1.0, 0.8), (x0 + 1.0, 6.0),
                                  (x1 - 1.0, -6.0), (x1 - 1.0, 1.5), (x1 - 1.0, 6.5))):
        cone(f"Pot_{i}", (px, 0.0, pz), 0.38, 0.5, 0.65, mat("terracottaPot"), col, 20)
        blob(f"Plant_{i}", (px, 1.05, pz), 0.62, mat("leaf", 0.9), col)

    # Umpire chair beside the net on the right, scoreboard next to it.
    cx = COURT["widthDoubles"] / 2 + 1.4
    for dx, dz in ((-0.3, -0.3), (0.3, -0.3), (-0.3, 0.3), (0.3, 0.3)):
        cylinder("Umpire_Leg", (cx + dx, 0.0, 0.0 + dz), 0.04, 1.6, mat("wood"), col, 8)
    box("Umpire_Seat", (cx, 1.65, 0.0), (0.75, 0.1, 0.75), mat("wood"), col)
    box("Umpire_Back", (cx + 0.33, 2.05, 0.0), (0.08, 0.7, 0.75), mat("wood"), col)
    box("Scoreboard", (cx + 0.2, 1.3, 1.6), (0.1, 0.7, 1.2), mat("tealDoor"), col)
    for dz in (-0.45, 0.45):
        cylinder("Scoreboard_Leg", (cx + 0.2, 0.0, 1.6 + dz), 0.04, 1.0, mat("wood"), col, 8)

    # Posts for the string lights (the lights themselves arrive in M3).
    for i, (px, pz) in enumerate(((x0 + 0.6, -9.0), (x1 - 0.6, -9.0), (x0 + 0.6, 3.5),
                                  (x1 - 0.6, 3.5))):
        cylinder(f"LightPost_{i}", (px, 0.0, pz), 0.05, 3.4, mat("wood"), col, 8)


def build_city(col):
    """A ring of plain blocks around the roof. Seeded, so every build looks the same."""
    rng = random.Random(7)
    mats = [mat("buildingA"), mat("buildingB"), mat("buildingC")]
    by_mat = {m.name: [] for m in mats}
    step = 10.0
    for gx in range(-12, 13):
        for gz in range(-14, 3):
            x = gx * step + rng.uniform(-2.5, 2.5)
            z = gz * step + rng.uniform(-2.5, 2.5)
            dist = math.hypot(x, z)
            if abs(x) < 18 and z > -30:
                continue  # leave the roof and the view over the court clear
            if dist > 140:
                continue
            w = rng.uniform(5.5, 8.5)
            d = rng.uniform(5.5, 8.5)
            # Neighbours stay below our roof so it feels high up; towers rise further back.
            top = rng.uniform(-14, 1) + max(0.0, dist - 30) * rng.uniform(0.1, 0.28)
            m = rng.choice(mats)
            o = box_span("City", x - w / 2, x + w / 2, -45.0, top, z - d / 2, z + d / 2, m, col)
            by_mat[m.name].append(o)
            if rng.random() < 0.25:  # a water tank or a hut on some roofs
                cylinder("City", (x, top, z), rng.uniform(0.8, 1.4), rng.uniform(1.2, 2.2), m, col, 12)
                by_mat[m.name].append(bpy.context.active_object)
    for i, objs in enumerate(by_mat.values()):
        if objs:
            join(objs, f"City_{i}")


def export():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
    print(f"[blockout] wrote {OUT} ({os.path.getsize(OUT) / 1024:.0f} KB)")


def main():
    reset()
    build_roof(new_collection("Roof"))
    build_court(new_collection("Court"))
    build_net(new_collection("Net"))
    build_props(new_collection("Props"))
    build_city(new_collection("City"))
    export()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.exit(1)
