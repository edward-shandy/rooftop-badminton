"""Builds the rooftop scene, bakes its lighting in Cycles and exports it for the game.

Run it headless from the repo root (the bake takes a few minutes):

    npm run assets:rooftop            # full build with baked lighting
    npm run assets:rooftop -- --fast  # quick build: low bake samples, small textures

Outputs, all in public/assets/rooftop/:
- rooftop.glb: every mesh. Objects named `Baked_*` carry a `lightmap` extra naming their
  PNG; the game draws them unlit with that texture, which holds albedo, sunlight, sky
  light, bounce light, soft shadows and the dappled leaf shadows all at once. Everything
  else (net, bulbs, bunting, city) is lit in real time.
- baked_*.jpg: the baked textures.
- city_*.png: window textures for the city blocks.

Sizes and colours come from shared/court.json. Positions are written in Three.js axes
(x right, y up, z towards the camera) and converted by `b()`; the glTF exporter converts
them back. The sun direction must match SUN_DIRECTION in src/render/stage.ts so the real-time
shadows of the players fall the same way as the baked ones.
"""

import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = json.load(open(os.path.join(ROOT, "shared", "court.json")))
COURT = DATA["court"]
ROOF = DATA["roof"]
PAL = DATA["palette"]
OUT_DIR = os.path.join(ROOT, "public", "assets", "rooftop")
FAST = "--fast" in sys.argv
BAKE_SAMPLES = 24 if FAST else 256
# Three.js direction towards the sun (keep in sync with src/render/stage.ts).
SUN_DIR = Vector((0.5, 0.25, -0.83)).normalized()

# --- helpers ---------------------------------------------------------------------------


def b(x, y, z):
    """Three.js (x, y, z) -> Blender (x, -z, y)."""
    return (x, -z, y)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgb(h):
    h = h.lstrip("#")
    return [srgb_to_linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)]


MATS = {}


def mat(key, color=None, roughness=0.85, emission=0.0, alpha=1.0):
    """Material by palette key (or explicit hex colour). Cached by key."""
    if key in MATS:
        return MATS[key]
    rgb = hex_rgb(color or PAL[key])
    m = bpy.data.materials.new(f"M_{key}")
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*rgb, 1.0)
    p.inputs["Roughness"].default_value = roughness
    if emission > 0:
        p.inputs["Emission Color"].default_value = (*rgb, 1.0)
        p.inputs["Emission Strength"].default_value = emission
    if alpha < 1.0:
        p.inputs["Alpha"].default_value = alpha
    MATS[key] = m
    return m


COLLECTIONS = {}


def col(name):
    if name not in COLLECTIONS:
        c = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(c)
        COLLECTIONS[name] = c
    return COLLECTIONS[name]


def activate(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def finish(o, name, material, group, bevel=0.0, segments=2, smooth=False):
    o.name = name
    o.data.name = name
    o.data.materials.clear()
    o.data.materials.append(material)
    activate(o)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if smooth:
        bpy.ops.object.shade_smooth()
    else:
        bpy.ops.object.shade_flat()
    for c in o.users_collection:
        c.objects.unlink(o)
    col(group).objects.link(o)
    return o


def box(name, center, size, material, group, bevel=0.0, segments=2):
    """center/size in Three.js axes: size = (width x, height y, depth z)."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=b(*center))
    o = bpy.context.active_object
    o.scale = (size[0], size[2], size[1])
    return finish(o, name, material, group, bevel, segments)


def span(name, x0, x1, y0, y1, z0, z1, material, group, bevel=0.0, segments=2):
    return box(name, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
               (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)), material, group, bevel, segments)


def cylinder(name, base, radius, height, material, group, verts=24, bevel=0.0, smooth=True):
    x, y, z = base
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=height, location=b(x, y + height / 2, z))
    return finish(bpy.context.active_object, name, material, group, bevel, 2, smooth)


def cone(name, base, r1, r2, height, material, group, verts=24, smooth=False):
    x, y, z = base
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=height, location=b(x, y + height / 2, z))
    return finish(bpy.context.active_object, name, material, group, 0, 2, smooth)


def sphere(name, center, radius, material, group, scale=(1, 1, 1), subdiv=2, smooth=False):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=radius, location=b(*center))
    o = bpy.context.active_object
    o.scale = (scale[0], scale[2], scale[1])
    return finish(o, name, material, group, 0, 2, smooth)


def tube(name, points, radius, material, group, sides=6):
    """A thin tube along a polyline (Three.js points)."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = max(1, sides // 4)
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for i, p in enumerate(points):
        spline.points[i].co = (*b(*p), 1)
    o = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(o)
    activate(o)
    bpy.ops.object.convert(target="MESH")
    o = bpy.context.active_object
    return finish(o, name, material, group, 0, 2, True)


def catenary(p0, p1, sag, n=24):
    """Points of a hanging wire between two Three.js points."""
    pts = []
    for i in range(n + 1):
        t = i / n
        x = p0[0] + (p1[0] - p0[0]) * t
        y = p0[1] + (p1[1] - p0[1]) * t - sag * 4 * t * (1 - t)
        z = p0[2] + (p1[2] - p0[2]) * t
        pts.append((x, y, z))
    return pts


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


def reset():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.images, bpy.data.lights):
        for item in list(block):
            block.remove(item)


# --- the roof ----------------------------------------------------------------------------

G_FLOOR = "Floor"  # baked: roof floor and court
G_STRUCT = "Structure"  # baked: walls, hut, tank
G_PROPS = "Props"  # baked: small furniture and plants
G_LIVE = "Live"  # real-time: net, bulbs, wires, bunting
G_CITY = "City"  # real-time: surrounding blocks
G_SHADOW = "ShadowOnly"  # only casts shadows into the bake, never exported


def build_floor():
    x0, x1, z0, z1 = ROOF["minX"], ROOF["maxX"], ROOF["minZ"], ROOF["maxZ"]
    bpy.ops.mesh.primitive_plane_add(size=1, location=b((x0 + x1) / 2, 0.0, (z0 + z1) / 2))
    o = bpy.context.active_object
    o.scale = (x1 - x0, z1 - z0, 1)
    finish(o, "Floor", mat("concrete", roughness=0.95), G_FLOOR)
    # The building's edge below the roof, seen past the low front wall.
    span("RoofEdge", x0, x1, -6.0, -0.05, z0, z1, mat("parapet"), G_CITY)

    L, W, Ws, lw = COURT["length"], COURT["widthDoubles"], COURT["widthSingles"], COURT["lineWidth"]
    hl, ss = L / 2, COURT["shortServiceFromNet"]
    ls = hl - COURT["longServiceDoublesFromBack"]
    span("CourtBase", -W / 2 - 0.15, W / 2 + 0.15, 0.0, 0.006, -hl - 0.15, hl + 0.15, mat("teal", roughness=0.9), G_FLOOR)
    span("CourtFront", -W / 2, W / 2, 0.0, 0.007, -ss, ss, mat("terracotta", roughness=0.9), G_FLOOR)
    line = mat("line", roughness=0.8)
    y0, y1 = 0.0, 0.008
    for sx in (-1, 1):
        span("L", sx * W / 2 - sx * lw, sx * W / 2, y0, y1, -hl, hl, line, G_FLOOR)
        span("L", sx * Ws / 2 - sx * lw, sx * Ws / 2, y0, y1, -hl, hl, line, G_FLOOR)
    for sz in (-1, 1):
        span("L", -W / 2, W / 2, y0, y1, sz * hl - sz * lw, sz * hl, line, G_FLOOR)
        span("L", -W / 2, W / 2, y0, y1, sz * ls - sz * lw, sz * ls, line, G_FLOOR)
        span("L", -W / 2, W / 2, y0, y1, sz * ss, sz * (ss + lw), line, G_FLOOR)
        span("L", -lw / 2, lw / 2, y0, y1, sz * ss, sz * hl, line, G_FLOOR)


def build_structure():
    t, h = ROOF["parapetThickness"], ROOF["parapetHeight"]
    x0, x1, z0, z1 = ROOF["minX"], ROOF["maxX"], ROOF["minZ"], ROOF["maxZ"]
    wall, cap = mat("parapet"), mat("parapetCap", roughness=0.8)
    for name, ax0, ax1, az0, az1 in (("Back", x0, x1, z0, z0 + t), ("Left", x0, x0 + t, z0, z1),
                                     ("Right", x1 - t, x1, z0, z1), ("Front", x0, x1, z1 - t, z1)):
        wh = 0.35 if name == "Front" else h  # low wall by the camera keeps the court clear
        span(f"Parapet{name}", ax0, ax1, 0.0, wh, az0, az1, wall, G_STRUCT, bevel=0.02)
        span(f"Cap{name}", ax0 - 0.05, ax1 + 0.05, wh, wh + 0.1, az0 - 0.05, az1 + 0.05, cap, G_STRUCT, bevel=0.04, segments=3)

    # Stair hut with a teal door, round window and a wall lamp, back-left.
    hx0, hx1, hz0, hz1 = x0 + 0.35, x0 + 3.7, z0 + 0.35, z0 + 3.3
    span("Hut", hx0, hx1, 0.0, 3.0, hz0, hz1, mat("cream"), G_STRUCT, bevel=0.04)
    span("HutRoof", hx0 - 0.15, hx1 + 0.15, 3.0, 3.22, hz0 - 0.15, hz1 + 0.15, mat("parapetCap"), G_STRUCT, bevel=0.05, segments=3)
    door = mat("tealDoor", roughness=0.55)
    span("HutDoor", x0 + 1.55, x0 + 2.65, 0.0, 2.15, hz1, hz1 + 0.06, door, G_STRUCT, bevel=0.02)
    span("HutDoorFrame", x0 + 1.45, x0 + 2.75, 2.15, 2.27, hz1, hz1 + 0.08, mat("parapetCap"), G_STRUCT, bevel=0.02)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.17, depth=0.05, location=b(x0 + 2.1, 1.6, hz1 + 0.08))
    o = bpy.context.active_object
    o.rotation_euler = (math.pi / 2, 0, 0)
    finish(o, "HutPorthole", mat("glass", "#d9e6dc", roughness=0.2), G_STRUCT, smooth=True)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.18, minor_radius=0.03, location=b(x0 + 2.1, 1.6, hz1 + 0.09))
    o = bpy.context.active_object
    o.rotation_euler = (math.pi / 2, 0, 0)
    finish(o, "HutPortholeRing", mat("brass", "#b98a4a", roughness=0.4), G_STRUCT, smooth=True)
    span("HutStep", x0 + 1.35, x0 + 2.85, 0.0, 0.12, hz1, hz1 + 0.45, mat("parapetCap"), G_STRUCT, bevel=0.02)

    # Water tank on a timber stand with a ladder, beside the hut.
    tx, tz = x0 + 2.0, z0 + 5.4
    wood = mat("wood", roughness=0.8)
    for dx, dz in ((-0.85, -0.85), (0.85, -0.85), (-0.85, 0.85), (0.85, 0.85)):
        span("TankLeg", tx + dx - 0.08, tx + dx + 0.08, 0.0, 1.5, tz + dz - 0.08, tz + dz + 0.08, wood, G_STRUCT, bevel=0.015)
    for dz in (-0.85, 0.85):
        span("TankBeam", tx - 0.95, tx + 0.95, 1.4, 1.55, tz + dz - 0.06, tz + dz + 0.06, wood, G_STRUCT, bevel=0.015)
    for dx in (-0.85, 0.85):
        span("TankBeam", tx + dx - 0.06, tx + dx + 0.06, 1.4, 1.55, tz - 0.95, tz + 0.95, wood, G_STRUCT, bevel=0.015)
    tank = mat("tank", "#d8bf98", roughness=0.75)
    cylinder("TankBody", (tx, 1.55, tz), 1.3, 1.95, tank, G_STRUCT, verts=40, bevel=0.04)
    for y in (1.95, 2.7, 3.35):
        bpy.ops.mesh.primitive_torus_add(major_radius=1.31, minor_radius=0.035, major_segments=40, location=b(tx, y, tz))
        finish(bpy.context.active_object, "TankBand", mat("tankBand", "#a8835a", roughness=0.6), G_STRUCT, smooth=True)
    cone("TankLid", (tx, 3.5, tz), 1.42, 0.12, 0.55, tank, G_STRUCT, verts=40, smooth=True)
    lx = tx + 1.35
    for dz in (-0.22, 0.22):
        span("Ladder", lx - 0.025, lx + 0.025, 0.0, 3.55, tz + dz - 0.025, tz + dz + 0.025, wood, G_STRUCT)
    for i in range(10):
        y = 0.3 + i * 0.33
        span("Rung", lx - 0.02, lx + 0.02, y, y + 0.04, tz - 0.22, tz + 0.22, wood, G_STRUCT)


def plant(name, x, z, size, group=G_PROPS):
    """Terracotta pot with a chunky, faceted bush."""
    pot = mat("terracottaPot", roughness=0.8)
    cone(f"{name}Pot", (x, 0.0, z), 0.34 * size, 0.46 * size, 0.6 * size, pot, group, verts=20, smooth=True)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.47 * size, minor_radius=0.05 * size, major_segments=20, location=b(x, 0.6 * size, z))
    finish(bpy.context.active_object, f"{name}Rim", pot, group, smooth=True)
    rng = random.Random(hash(name) & 0xffff)
    leaves = [mat("leaf", roughness=0.9), mat("leafDark", "#4c6a33", roughness=0.9), mat("leafLight", "#7d9446", roughness=0.9)]
    for i in range(7):
        a = rng.uniform(0, math.tau)
        r = rng.uniform(0.05, 0.32) * size
        cy = (0.85 + rng.uniform(0.0, 0.55)) * size
        s = rng.uniform(0.28, 0.42) * size
        sphere(f"{name}Leaf", (x + math.cos(a) * r, cy, z + math.sin(a) * r), s, rng.choice(leaves), group,
               scale=(1, rng.uniform(0.75, 1.0), 1), subdiv=1)


def build_props():
    x0, x1, z0, z1 = ROOF["minX"], ROOF["maxX"], ROOF["minZ"], ROOF["maxZ"]
    wood = mat("wood", roughness=0.8)
    cream = mat("cream")

    # AC units on the back wall.
    for i, ax in enumerate((0.2, 1.6)):
        span(f"AC{i}", ax, ax + 1.2, 0.05, 0.85, z0 + 0.4, z0 + 0.95, mat("acBody", "#e8dcc6", roughness=0.5), G_PROPS, bevel=0.04, segments=3)
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.28, depth=0.04, location=b(ax + 0.55, 0.45, z0 + 0.96))
        o = bpy.context.active_object
        o.rotation_euler = (math.pi / 2, 0, 0)
        finish(o, f"ACFan{i}", mat("acFan", "#7d6c5c", roughness=0.6), G_PROPS, smooth=True)
        span(f"ACFoot{i}", ax + 0.1, ax + 1.1, 0.0, 0.06, z0 + 0.45, z0 + 0.9, mat("acFan", "#7d6c5c"), G_PROPS)

    # Striped parasol with a little table and two chairs, back-right.
    ux, uz = x1 - 2.4, z0 + 2.5
    cylinder("ParasolPole", (ux, 0.0, uz), 0.035, 2.6, mat("pole", "#e9e1d1", roughness=0.5), G_PROPS, verts=10)
    cylinder("ParasolBase", (ux, 0.0, uz), 0.25, 0.08, mat("acFan", "#7d6c5c"), G_PROPS, verts=16)
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=1.7, radius2=0.06, depth=0.55, location=b(ux, 2.3 + 0.275, uz))
    canopy = bpy.context.active_object
    canopy.data.materials.append(mat("terracotta", roughness=0.8))
    canopy.data.materials.append(mat("parasolCream", "#f1e3c6", roughness=0.8))
    for i, poly in enumerate(canopy.data.polygons):
        ang = math.atan2(poly.center.y, poly.center.x)
        poly.material_index = int(((ang + math.pi) / math.tau) * 8) % 2
    canopy.name = "ParasolTop"
    activate(canopy)
    bpy.ops.object.shade_flat()
    for c in canopy.users_collection:
        c.objects.unlink(canopy)
    col(G_PROPS).objects.link(canopy)
    cylinder("TableTop", (ux + 0.7, 0.72, uz + 0.5), 0.42, 0.05, cream, G_PROPS, verts=24)
    cylinder("TableLeg", (ux + 0.7, 0.0, uz + 0.5), 0.04, 0.72, mat("pole", "#e9e1d1"), G_PROPS, verts=10)
    for i, (cx, cz) in enumerate(((ux + 0.0, uz + 1.2), (ux + 1.5, uz + 0.6))):
        span(f"ChairSeat{i}", cx - 0.22, cx + 0.22, 0.42, 0.47, cz - 0.22, cz + 0.22, mat("teal"), G_PROPS, bevel=0.02)
        span(f"ChairBack{i}", cx - 0.22, cx + 0.22, 0.47, 0.9, cz + 0.18, cz + 0.22, mat("teal"), G_PROPS, bevel=0.02)
        for dx, dz in ((-0.18, -0.18), (0.18, -0.18), (-0.18, 0.18), (0.18, 0.18)):
            span(f"ChairLeg{i}", cx + dx - 0.02, cx + dx + 0.02, 0.0, 0.42, cz + dz - 0.02, cz + dz + 0.02, wood, G_PROPS)

    # Plants along both sides and in the corners.
    for i, (px, pz, s) in enumerate(((x0 + 0.9, -6.6, 1.15), (x0 + 0.9, 0.6, 1.0), (x0 + 0.9, 6.6, 1.1),
                                     (x1 - 0.9, -7.6, 1.1), (x1 - 0.9, 0.2, 1.2), (x1 - 0.9, 6.4, 1.0),
                                     (x0 + 4.4, z0 + 0.9, 0.9), (x1 - 0.9, z0 + 0.9, 1.25))):
        plant(f"Plant{i}", px, pz, s)

    # Crates with a boombox, left side by the net.
    crate = mat("crate", "#a8744a", roughness=0.85)
    span("Crate0", x0 + 0.5, x0 + 1.2, 0.0, 0.55, 2.4, 3.1, crate, G_PROPS, bevel=0.03)
    span("Crate1", x0 + 0.55, x0 + 1.15, 0.55, 1.05, 2.5, 3.0, crate, G_PROPS, bevel=0.03)
    span("Boombox", x0 + 0.6, x0 + 1.1, 1.05, 1.32, 2.55, 2.95, mat("boom", "#3f7c74", roughness=0.5), G_PROPS, bevel=0.03)
    for dz in (-0.1, 0.1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.07, depth=0.03, location=b(x0 + 1.11, 1.185, 2.75 + dz))
        o = bpy.context.active_object
        o.rotation_euler = (0, math.pi / 2, 0)
        finish(o, "Speaker", mat("acFan", "#7d6c5c"), G_PROPS, smooth=True)

    # Benches along both sides (spectators sit here in M4).
    for i, (bx, bz0, bz1) in enumerate(((x0 + 1.1, -4.6, -2.0), (x1 - 1.1, 2.6, 5.0), (x0 + 1.1, 4.0, 5.6))):
        span(f"BenchSeat{i}", bx - 0.25, bx + 0.25, 0.42, 0.5, bz0, bz1, wood, G_PROPS, bevel=0.02)
        for zz in (bz0 + 0.15, bz1 - 0.15):
            span(f"BenchLeg{i}", bx - 0.22, bx + 0.22, 0.0, 0.42, zz - 0.05, zz + 0.05, mat("acFan", "#7d6c5c"), G_PROPS)

    # Umpire chair beside the net on the right, flip scoreboard in front of it.
    cx = COURT["widthDoubles"] / 2 + 1.5
    for dx, dz in ((-0.32, -0.32), (0.32, -0.32), (-0.32, 0.32), (0.32, 0.32)):
        span("UmpireLeg", cx + dx - 0.04, cx + dx + 0.04, 0.0, 1.62, dz - 0.04, dz + 0.04, wood, G_PROPS)
    for y in (0.5, 1.0):
        span("UmpireRung", cx - 0.36, cx - 0.28, y, y + 0.05, -0.32, 0.32, wood, G_PROPS)
    span("UmpireSeat", cx - 0.4, cx + 0.4, 1.62, 1.72, -0.4, 0.4, wood, G_PROPS, bevel=0.02)
    span("UmpireBack", cx + 0.3, cx + 0.38, 1.72, 2.35, -0.4, 0.4, wood, G_PROPS, bevel=0.02)
    sx, sz = cx - 0.1, 1.9
    span("ScoreBoard", sx - 0.06, sx + 0.06, 0.95, 1.6, sz - 0.6, sz + 0.6, mat("tealDoor", roughness=0.6), G_PROPS, bevel=0.03)
    for y in (0.9, 1.6):
        span("ScoreRail", sx - 0.1, sx + 0.1, y, y + 0.1, sz - 0.68, sz + 0.68, mat("terracotta", roughness=0.7), G_PROPS, bevel=0.045, segments=3)
    for dz in (-0.27, 0.27):
        span("ScoreCard", sx - 0.075, sx - 0.06, 1.02, 1.5, sz + dz - 0.21, sz + dz + 0.21, mat("card", "#f6efe1", roughness=0.6), G_PROPS, bevel=0.01)
    for dz in (-0.5, 0.5):
        for dx in (-0.3, 0.3):
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.035, depth=1.05, location=b(sx + dx / 2, 0.47, sz + dz))
            o = bpy.context.active_object
            o.rotation_euler = (0, -math.atan2(dx, 0.95), 0)
            finish(o, "ScoreLeg", wood, G_PROPS, smooth=True)

    # Net posts (the net itself is real-time and see-through).
    W, top = COURT["widthDoubles"], COURT["netHeightPost"]
    for sxn in (-1, 1):
        x = sxn * (W / 2 + 0.05)
        cylinder(f"NetPost{sxn}", (x, 0.0, 0.0), 0.04, top + 0.03, mat("netDark", roughness=0.6), G_PROPS, verts=12)
        span(f"NetFoot{sxn}", x - 0.12, x + 0.12, 0.0, 0.1, -0.28, 0.28, mat("netDark"), G_PROPS, bevel=0.02)


def build_live():
    """Real-time objects: net, string lights, bunting, the lamp over the door."""
    x0, x1, z0, z1 = ROOF["minX"], ROOF["maxX"], ROOF["minZ"], ROOF["maxZ"]
    W, top, depth = COURT["widthDoubles"], COURT["netHeightPost"], COURT["netMeshDepth"]
    span("Net_Mesh", -W / 2, W / 2, top - depth, top - 0.04, -0.006, 0.006, mat("netDark", alpha=0.55), G_LIVE)
    span("Net_Tape", -W / 2, W / 2, top - 0.05, top, -0.012, 0.012, mat("line", roughness=0.6), G_LIVE)

    # Light poles stand along the parapet; the string lights follow the walls round the roof
    # (left side, back, right side) and never cross the court.
    xl, xr = x0 + 0.55, x1 - 0.55
    left = [(xl, z0 + 3.8), (xl, -1.8), (xl, 3.6), (xl, 8.6)]
    back = [(x0 + 3.95, z0 + 0.6), (xr, z0 + 0.6)]  # starts past the stair hut
    right = [(xr, z0 + 0.6), (xr, z0 + 3.8), (xr, -1.8), (xr, 3.6), (xr, 8.6)]
    for i, (px, pz) in enumerate(sorted({*left, *back, *right})):
        span(f"LightPole{i}", px - 0.06, px + 0.06, 0.0, 3.6, pz - 0.06, pz + 0.06, mat("wood"), G_PROPS, bevel=0.015)
    wire = mat("wire", "#3a2f27", roughness=0.7)
    bulb = mat("bulb", "#ffe2a6", roughness=0.3, emission=6.0)
    runs = []
    for chain in (left, back, right):
        for p0, p1 in zip(chain, chain[1:]):
            runs.append((p0, p1, 0.12 * math.dist(p0, p1) ** 0.5))
    bulbs = []
    for (ax, az), (cx, cz), sag in runs:
        p0 = (ax, 3.4, az)
        p1 = (cx, 3.4, cz)
        pts = catenary(p0, p1, sag, 28)
        tube("Wire", pts, 0.012, wire, G_LIVE, sides=4)
        length = math.dist(p0, p1)
        n = max(4, int(length / 0.8))
        for k in range(1, n):
            t = k / n
            i = t * (len(pts) - 1)
            j = int(i)
            f = i - j
            p = [pts[j][q] + (pts[min(j + 1, len(pts) - 1)][q] - pts[j][q]) * f for q in range(3)]
            bulbs.append(sphere("Bulb", (p[0], p[1] - 0.07, p[2]), 0.055, bulb, G_LIVE, subdiv=1, smooth=True))
    join(bulbs, "Bulbs")

    # Bunting over the far end of the court.
    bp0, bp1 = (x0 + 0.55, 3.25, z0 + 3.8), (x1 - 0.55, 3.25, z0 + 3.8)
    rope = catenary(bp0, bp1, 0.65, 40)
    tube("BuntingRope", rope, 0.01, wire, G_LIVE, sides=4)
    colours = [mat("terracotta"), mat("teal"), mat("parasolCream", "#f1e3c6")]
    flags = []
    n = 22
    for k in range(1, n):
        t = k / n
        i = int(t * (len(rope) - 1))
        p = rope[i]
        q = rope[min(i + 1, len(rope) - 1)]
        mesh = bpy.data.meshes.new("Flag")
        bm = bmesh.new()
        half = 0.17
        v1 = bm.verts.new(b(p[0] - half, p[1], p[2]))
        v2 = bm.verts.new(b(p[0] + half, p[1] + (q[1] - p[1]) * 4, p[2]))
        v3 = bm.verts.new(b(p[0], p[1] - 0.42, p[2]))
        bm.faces.new((v1, v2, v3))
        bm.to_mesh(mesh)
        bm.free()
        o = bpy.data.objects.new("Flag", mesh)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(colours[k % 3])
        flags.append(o)
    bunting = join(flags, "Bunting")
    for c in bunting.users_collection:
        c.objects.unlink(bunting)
    col(G_LIVE).objects.link(bunting)

    # Warm lamp over the hut door.
    sphere("DoorLamp", (x0 + 2.1, 2.55, z0 + 3.42), 0.09, bulb, G_LIVE, subdiv=2, smooth=True)


def build_shadow_casters():
    """Trees off the roof, up-sun, so their leaves dapple the floor in the bake only."""
    rng = random.Random(11)
    leaf = mat("leaf")
    # Light travels along -SUN_DIR; a canopy at height h lands h / SUN_DIR.y further on.
    # Each source = where the shadow should land + height * (SUN.x / SUN.y, SUN.z / SUN.y).
    for tx, tz, cy in ((3.0, -4.0, 6.0), (5.5, 2.0, 5.0), (2.0, 5.5, 5.5), (6.5, -8.5, 6.0), (7.5, 7.0, 4.5)):
        cx = tx + cy * SUN_DIR.x / SUN_DIR.y
        cz = tz + cy * SUN_DIR.z / SUN_DIR.y
        for _ in range(26):
            p = (cx + rng.uniform(-2.2, 2.2), cy + rng.uniform(-1.2, 1.6), cz + rng.uniform(-2.2, 2.2))
            sphere("Canopy", p, rng.uniform(0.35, 0.8), leaf, G_SHADOW, scale=(1, 0.6, 1), subdiv=1)
        cylinder("Trunk", (cx, -30, cz), 0.3, 30 + cy - 1.0, mat("wood"), G_SHADOW, verts=8)


# --- city ----------------------------------------------------------------------------------

def window_textures(tints, size=256, cols=5, rows=6, seed=3):
    """Per-tint wall maps and one shared emission map for a wall tile of cols x rows small
    windows. Most windows are dark glass; about one in nine is lit, dimly. Colours are
    written in sRGB, as PNG stores them."""
    rng = random.Random(seed)
    cell_w, cell_h = size / cols, size / rows
    lit_cells = {(c, r): rng.random() < 0.11 for c in range(cols) for r in range(rows)}
    # 0 = wall, 1 = sill, 2 = dark glass, 3 = lit glass
    kind = []
    for y in range(size):
        for x in range(size):
            c, r = int(x // cell_w), int(y // cell_h)
            fx, fy = (x % cell_w) / cell_w, (y % cell_h) / cell_h
            k = 0
            if 0.3 < fx < 0.7 and 0.3 < fy < 0.78:
                k = 3 if lit_cells[(c, r)] else 2
            elif 0.27 < fx < 0.73 and 0.24 < fy <= 0.3:
                k = 1
            kind.append(k)

    def save(name, colours):
        px = []
        for k in kind:
            px.extend((*colours[k], 1.0))
        img = bpy.data.images.new(name, size, size, alpha=False)
        img.colorspace_settings.name = "sRGB"
        img.pixels = px
        img.filepath_raw = os.path.join(OUT_DIR, f"{name}.png")
        img.file_format = "PNG"
        img.save()
        return img

    def srgb(h):
        h = h.lstrip("#")
        return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

    bases = []
    for i, t in enumerate(tints):
        wall = srgb(t)
        sill = tuple(min(1, c * 1.08) for c in wall)
        glass = tuple(c * 0.62 for c in wall)
        bases.append(save(f"city_windows_{i}", [wall, sill, glass, srgb("#f3c784")]))
    emit = save("city_windows_emit", [(0, 0, 0), (0, 0, 0), (0, 0, 0), srgb("#f3c784")])
    return bases, emit


# One wall tile covers this many metres: 5 windows across, 6 floors up.
TILE_W, TILE_H = 11.0, 18.0


def city_material(key, base_img, emit_img):
    m = bpy.data.materials.new(f"M_{key}")
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = base_img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], p.inputs["Base Color"])
    et = nt.nodes.new("ShaderNodeTexImage")
    et.image = emit_img
    et.interpolation = "Closest"
    nt.links.new(et.outputs["Color"], p.inputs["Emission Color"])
    # Faint: a lamp behind a curtain, well under the bloom threshold.
    p.inputs["Emission Strength"].default_value = 0.35
    p.inputs["Roughness"].default_value = 0.9
    return m


def box_uv(obj):
    """World-scale box mapping so window size stays the same on every block; roofs get a
    plain wall texel."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        for loop in f.loops:
            co = obj.matrix_world @ loop.vert.co
            if abs(n.z) > 0.7:
                loop[uv].uv = (0.01, 0.01)  # a wall texel, no window
            elif abs(n.x) > abs(n.y):
                loop[uv].uv = (co.y / TILE_W, co.z / TILE_H)
            else:
                loop[uv].uv = (co.x / TILE_W, co.z / TILE_H)
    bm.to_mesh(me)
    bm.free()


class City:
    """Collects city pieces: window-textured walls per tint, plain trims and roofs."""

    def __init__(self):
        tints = ["#f2d2c0", "#e8c2b1", "#f6dcc6", "#e6bcaa"]
        bases, emit = window_textures(tints)
        self.walls = [city_material(f"city{i}", img, emit) for i, img in enumerate(bases)]
        self.trim = mat("cityTrim", "#f1dccb", roughness=0.85)
        self.roof = mat("cityRoof", "#c9a08f", roughness=0.9)
        self.dome_mat = mat("cityDome", "#e2b7a6", roughness=0.7)
        self.dark = mat("cityDark", "#8f6f66", roughness=0.9)
        self.clock = mat("cityClock", "#f6efe1", roughness=0.6)
        self.by_wall = {m.name: [] for m in self.walls}
        self.details = []

    def wall(self, x, z, w, d, y0, y1, m):
        o = span("CityBlock", x - w / 2, x + w / 2, y0, y1, z - d / 2, z + d / 2, m, G_CITY)
        box_uv(o)
        self.by_wall[m.name].append(o)

    def add(self, o):
        self.details.append(o)
        return o

    def cornice(self, x, z, w, d, y):
        self.add(span("Cornice", x - w / 2 - 0.35, x + w / 2 + 0.35, y, y + 0.55, z - d / 2 - 0.35, z + d / 2 + 0.35, self.trim, G_CITY))

    def roof_bits(self, rng, x, z, w, d, y):
        r = rng.random()
        if r < 0.3:  # water tank on stilts
            tx, tz = x + rng.uniform(-w / 4, w / 4), z + rng.uniform(-d / 4, d / 4)
            for dx, dz in ((-0.6, -0.6), (0.6, -0.6), (-0.6, 0.6), (0.6, 0.6)):
                self.add(span("TankLeg", tx + dx - 0.07, tx + dx + 0.07, y, y + 1.0, tz + dz - 0.07, tz + dz + 0.07, self.dark, G_CITY))
            self.add(cylinder("Tank", (tx, y + 1.0, tz), 0.95, 1.5, self.roof, G_CITY, verts=12))
            self.add(cone("TankLid", (tx, y + 2.5, tz), 1.05, 0.08, 0.6, self.roof, G_CITY, verts=12))
        elif r < 0.5:  # stair hut and an AC box
            self.add(span("RoofHut", x - 1.4, x + 0.6, y, y + 2.4, z - 1.0, z + 1.0, self.trim, G_CITY))
            self.add(span("RoofAC", x + 1.0, x + 2.2, y, y + 0.8, z + 0.6, z + 1.4, self.dark, G_CITY))
        elif r < 0.65:  # antenna mast
            self.add(cylinder("Antenna", (x + rng.uniform(-1, 1), y, z), 0.07, rng.uniform(3, 6), self.dark, G_CITY, verts=6))

    # Archetypes ------------------------------------------------------------------------

    def block(self, rng, x, z, w, d, h, m):
        self.wall(x, z, w, d, -60.0, h, m)
        self.cornice(x, z, w, d, h)
        self.roof_bits(rng, x, z, w, d, h + 0.55)

    def setback(self, rng, x, z, w, d, h, m):
        self.wall(x, z, w, d, -60.0, h, m)
        self.cornice(x, z, w, d, h)
        h2 = h + rng.uniform(4, 8)
        self.wall(x, z, w * 0.68, d * 0.68, h + 0.55, h2, m)
        self.cornice(x, z, w * 0.68, d * 0.68, h2)
        self.roof_bits(rng, x, z, w * 0.68, d * 0.68, h2 + 0.55)

    def dome(self, rng, x, z, w, d, h, m):
        self.wall(x, z, w, d, -60.0, h, m)
        self.cornice(x, z, w, d, h)
        r = min(w, d) * 0.36
        self.add(cylinder("Drum", (x, h + 0.55, z), r, 2.4, self.trim, G_CITY, verts=24))
        self.add(span("DrumBand", x - r - 0.15, x + r + 0.15, h + 2.95, h + 3.25, z - r - 0.15, z + r + 0.15, self.trim, G_CITY))
        self.add(sphere("Dome", (x, h + 2.95, z), r * 1.02, self.dome_mat, G_CITY, scale=(1, 0.95, 1), subdiv=3, smooth=True))
        self.add(cylinder("Finial", (x, h + 2.95 + r * 0.95, z), 0.12, 1.6, self.dark, G_CITY, verts=8))

    def deco(self, rng, x, z, w, d, h, m):
        """Stepped art-deco tower with a spire."""
        y = h
        self.wall(x, z, w, d, -60.0, y, m)
        self.cornice(x, z, w, d, y)
        for k, (f, rise) in enumerate(((0.76, 5.0), (0.54, 4.0), (0.34, 3.0))):
            y2 = y + 0.55 + rise
            self.wall(x, z, w * f, d * f, y + 0.55, y2, m)
            self.cornice(x, z, w * f, d * f, y2)
            y = y2
        self.add(cone("Spire", (x, y + 0.55, z), w * 0.12, 0.04, 7.5, self.trim, G_CITY, verts=8))

    def clock_tower(self, rng, x, z, h, m):
        w = 7.0
        self.wall(x, z, w, w, -60.0, h, m)
        self.cornice(x, z, w, w, h)
        top = h + 0.55 + 6.5
        self.add(span("ClockStage", x - 2.9, x + 2.9, h + 0.55, top, z - 2.9, z + 2.9, self.trim, G_CITY, bevel=0.1))
        for ang in range(4):
            a = ang * math.pi / 2
            cx, cz = x + math.sin(a) * 2.95, z + math.cos(a) * 2.95
            bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=1.75, depth=0.2, location=b(cx, h + 0.55 + 3.3, cz))
            o = bpy.context.active_object
            o.rotation_euler = (math.pi / 2, 0, -a)
            self.add(finish(o, "ClockFace", self.clock, G_CITY, smooth=True))
            # Hands, roughly ten to two.
            for hand_len, rot in ((1.1, 0.5), (1.4, -0.9)):
                hx = cx + math.sin(a) * 0.12
                hz = cz + math.cos(a) * 0.12
                bpy.ops.mesh.primitive_cube_add(size=1, location=b(hx, h + 0.55 + 3.3, hz))
                o = bpy.context.active_object
                o.scale = (0.12, 0.04, hand_len)
                o.rotation_euler = (0, rot, -a)
                bpy.context.view_layer.update()
                o.location = Vector(b(hx, h + 0.55 + 3.3, hz)) + o.matrix_world.to_3x3() @ Vector((0, 0, hand_len / 2))
                self.add(finish(o, "ClockHand", self.dark, G_CITY))
        self.cornice(x, z, 5.8, 5.8, top)
        bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=4.6, radius2=0.1, depth=7.0, location=b(x, top + 0.55 + 3.5, z))
        o = bpy.context.active_object
        o.rotation_euler = (0, 0, math.pi / 4)
        self.add(finish(o, "ClockRoof", self.roof, G_CITY))
        self.add(cylinder("ClockFinial", (x, top + 7.5, z), 0.1, 2.0, self.dark, G_CITY, verts=6))

    def done(self):
        for m in self.walls:
            if self.by_wall[m.name]:
                join(self.by_wall[m.name], f"City_{m.name[2:]}")
        if self.details:
            join(self.details, "City_Details")


def build_city():
    city = City()
    rng = random.Random(7)

    # Landmarks placed inside the broadcast view (camera at z ~ 15 looking down -z, about
    # ±0.55 m sideways per metre of distance), so the skyline always shows them.
    landmarks = [
        ("clock", 24, -68, 3), ("clock", -62, -128, 7),
        ("dome", -26, -58, 0), ("dome", 8, -96, 4), ("dome", 46, -84, 2), ("dome", -16, -138, 8),
        ("deco", -42, -86, 4), ("deco", 58, -116, 7), ("deco", -2, -158, 9), ("deco", 32, -146, 8),
    ]
    taken = []
    for kind, x, z, h in landmarks:
        m = rng.choice(city.walls)
        if kind == "clock":
            city.clock_tower(rng, x, z, h, m)
        elif kind == "dome":
            city.dome(rng, x, z, rng.uniform(10, 13), rng.uniform(10, 13), h, m)
        else:
            city.deco(rng, x, z, rng.uniform(11, 14), rng.uniform(11, 14), h, m)
        taken.append((x, z))

    step = 11.0
    for gx in range(-14, 15):
        for gz in range(-17, 3):
            x = gx * step + rng.uniform(-3, 3)
            z = gz * step + rng.uniform(-3, 3)
            dist = math.hypot(x, z)
            if (abs(x) < 22 and z > -36) or dist > 185:
                continue
            if any(math.hypot(x - lx, z - lz) < 12 for lx, lz in taken):
                continue
            w, d = rng.uniform(6, 10), rng.uniform(6, 10)
            # The camera sits about 6 m above the roof and its frame ends ~3° above the
            # horizon, so a block shows sky above it only if its top is under
            # 6 + 0.055 * distance. Near blocks stay below the roof (it feels high up), the
            # middle band reaches the skyline, and only landmarks poke above it.
            limit = 6 + 0.055 * dist
            if dist < 55:
                h = rng.uniform(-14, -3)
            elif dist < 100:
                h = rng.uniform(-0.3, 0.45) * limit
            else:
                h = rng.uniform(0.0, 0.6) * limit
            m = rng.choice(city.walls)
            r = rng.random()
            if r < 0.5:
                city.block(rng, x, z, w, d, h, m)
            elif r < 0.75:
                city.setback(rng, x, z, w, d, h, m)
            elif r < 0.85 and dist > 45:
                city.dome(rng, x, z, w, d, h, m)
            elif r < 0.92 and dist > 70:
                city.deco(rng, x, z, w, d, h, m)
            else:  # slender tower
                city.block(rng, x, z, w * 0.6, d * 0.6, h + rng.uniform(6, 14), m)
    city.done()


# --- light and bake -------------------------------------------------------------------------

def setup_lighting():
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Sky") if not scene.world else scene.world
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*hex_rgb("#b8a2bd"), 1.0)  # cool fill: warm/cool contrast
    bg.inputs["Strength"].default_value = 0.6

    sun_data = bpy.data.lights.new("Sun", "SUN")
    sun_data.energy = 5.2
    sun_data.angle = math.radians(1.6)
    sun_data.color = hex_rgb(PAL["sun"])
    sun = bpy.data.objects.new("Sun", sun_data)
    scene.collection.objects.link(sun)
    # A sun light shines along its local -Z: point +Z at the sun.
    sun.rotation_euler = Vector(b(*SUN_DIR)).to_track_quat("Z", "Y").to_euler()


def enable_gpu():
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                prefs.compute_device_type = kind
                prefs.get_devices()
                if any(d.type != "CPU" for d in prefs.devices):
                    for d in prefs.devices:
                        d.use = True
                    bpy.context.scene.cycles.device = "GPU"
                    print(f"[rooftop] baking on {kind}")
                    return
            except TypeError:
                continue
    except Exception as e:  # noqa: BLE001
        print("[rooftop] GPU setup failed:", e)
    print("[rooftop] baking on CPU")


def drop_hidden_bottoms(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    dead = [f for f in bm.faces if f.normal.z < -0.9 and max(v.co.z for v in f.verts) < 0.02]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()


def prepare_bake_object(obj, image):
    """Single UV map from a lightmap-style unwrap, and the bake image as the active node."""
    activate(obj)
    drop_hidden_bottoms(obj)
    me = obj.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    for m in me.materials:
        nt = m.node_tree
        node = nt.nodes.get("BakeTarget") or nt.nodes.new("ShaderNodeTexImage")
        node.name = "BakeTarget"
        node.image = image
        nt.nodes.active = node


def bake_group(group, name, size):
    objs = [o for o in col(group).objects if o.type == "MESH"]
    obj = join(objs, f"Baked_{name}")
    img = bpy.data.images.new(f"baked_{name.lower()}", size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    prepare_bake_object(obj, img)
    activate(obj)
    scene = bpy.context.scene
    scene.cycles.samples = BAKE_SAMPLES
    scene.render.bake.margin = 6
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT", "COLOR"}, margin=6, use_clear=True)
    # JPEG keeps the download small; the bake is soft enough that artefacts do not show.
    path = os.path.join(OUT_DIR, f"baked_{name.lower()}.jpg")
    img.filepath_raw = path
    img.file_format = "JPEG"
    bpy.context.scene.render.image_settings.quality = 90
    img.save()
    obj["lightmap"] = os.path.basename(path)
    # Stats so the bake exposure can be checked from the log.
    px = list(img.pixels)
    lum = [0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2] for i in range(0, len(px), 4 * 97)]
    clipped = sum(1 for v in lum if v > 0.985) / len(lum)
    print(f"[rooftop] baked {name}: {size}px, mean {sum(lum) / len(lum):.2f}, max {max(lum):.2f}, clipped {clipped:.1%}")
    # Export without textures: the game loads the PNG itself and draws the mesh unlit.
    for m in obj.data.materials:
        node = m.node_tree.nodes.get("BakeTarget")
        if node:
            m.node_tree.nodes.remove(node)
    return obj


def export():
    # Shadow-only casters stay out of the file.
    for o in list(col(G_SHADOW).objects):
        bpy.data.objects.remove(o, do_unlink=True)
    path = os.path.join(OUT_DIR, "rooftop.glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_extras=True,
        export_cameras=False,
        export_lights=False,
        export_image_format="AUTO",
    )
    print(f"[rooftop] wrote {path} ({os.path.getsize(path) / 1024:.0f} KB)")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    reset()
    bpy.context.scene.render.engine = "CYCLES"
    build_floor()
    build_structure()
    build_props()
    build_live()
    build_shadow_casters()
    build_city()
    setup_lighting()
    enable_gpu()
    for o in col(G_CITY).objects:
        o.visible_shadow = False  # low sun and tall blocks: keep the city's shadow off the roof
    size = 1024 if FAST else 2048
    bake_group(G_FLOOR, "Floor", size)
    bake_group(G_STRUCT, "Structure", size)
    bake_group(G_PROPS, "Props", size)
    export()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.exit(1)
