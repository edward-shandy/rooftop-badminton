"""Converts Kenney's Animated Characters Protagonists (CC0) into one web-ready GLB.

Run it headless from the repo root:

    npm run assets:characters

Input: assets-src/kenney-animated-characters-protagonists/ (the pack as downloaded: one
rigged model, one FBX per animation, PNG skins). Output:
public/assets/characters/protagonist.glb with the mesh, the skeleton and the clips
`idle`, `run` and `jump`. Skins stay separate PNGs in public/assets/characters/ so every
player shares one model and only swaps its texture.

There is no racket swing in the pack; the game animates the right arm itself on top of
these clips (src/render/playerView.ts).
"""

import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "assets-src", "kenney-animated-characters-protagonists")
OUT = os.path.join(ROOT, "public", "assets", "characters", "protagonist.glb")
DEFAULT_SKIN = os.path.join(SRC, "Skins", "skaterMaleA.png")
ANIMATIONS = {"idle": "Idle", "run": "Run", "jump": "Jump"}


def reset():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.actions, bpy.data.armatures, bpy.data.images):
        for item in list(block):
            block.remove(item)


def import_fbx(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def main():
    reset()
    objs = import_fbx(os.path.join(SRC, "Model", "characterMedium.fbx"))
    armature = next(o for o in objs if o.type == "ARMATURE")
    mesh = next(o for o in objs if o.type == "MESH")
    armature.name = "Protagonist"
    mesh.name = "ProtagonistMesh"

    # The animation files carry their own skeleton whose rest pose (arms down) differs from
    # the model's (T-pose), so their actions cannot be reused as they are. Retarget each one:
    # make every model bone copy its twin's world rotation (and the hips its location), bake
    # that into a new action on the model's skeleton, and keep it as an NLA track so the glTF
    # exporter writes one clip per track.
    if armature.animation_data is None:
        armature.animation_data_create()
    scene = bpy.context.scene
    for clip, take in ANIMATIONS.items():
        actions_before = set(bpy.data.actions)
        imported = import_fbx(os.path.join(SRC, "Animations", f"{clip}.fbx"))
        source = next(o for o in imported if o.type == "ARMATURE")
        new_actions = [a for a in bpy.data.actions if a not in actions_before]
        take_action = next(a for a in new_actions if a.name.endswith(f"|{take}"))
        source.animation_data.action = take_action
        if hasattr(source.animation_data, "action_slot") and len(take_action.slots):
            source.animation_data.action_slot = take_action.slots[0]
        start, end = (int(round(f)) for f in take_action.frame_range)
        scene.frame_start, scene.frame_end = start, end

        for pb in armature.pose.bones:
            if pb.name not in source.pose.bones:
                continue
            c = pb.constraints.new("COPY_ROTATION")
            c.target, c.subtarget = source, pb.name
            c.target_space = c.owner_space = "WORLD"
            if pb.name in ("Hips", "HipsCtrl"):
                c = pb.constraints.new("COPY_LOCATION")
                c.target, c.subtarget = source, pb.name
                c.target_space = c.owner_space = "WORLD"

        bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.select_all(action="DESELECT")
        armature.select_set(True)
        bpy.context.view_layer.objects.active = armature
        bpy.ops.object.mode_set(mode="POSE")
        bpy.ops.pose.select_all(action="SELECT")
        armature.animation_data.action = None
        bpy.ops.nla.bake(
            frame_start=start,
            frame_end=end,
            step=1,
            only_selected=False,
            visual_keying=True,
            clear_constraints=True,
            use_current_action=False,
            bake_types={"POSE"},
        )
        bpy.ops.object.mode_set(mode="OBJECT")

        action = armature.animation_data.action
        action.name = clip
        action.use_fake_user = True
        armature.animation_data.action = None
        for a in new_actions:
            bpy.data.actions.remove(a)
        for o in imported:
            bpy.data.objects.remove(o, do_unlink=True)

        track = armature.animation_data.nla_tracks.new()
        track.name = clip
        strip = track.strips.new(clip, start, action)
        if hasattr(strip, "action_slot") and len(action.slots):
            strip.action_slot = action.slots[0]
        strip.name = clip
    armature.animation_data.action = None
    # Back to the rest pose so the exported bind pose is the T-pose.
    for pb in armature.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)

    # Default skin baked into the material; the game swaps the texture per player.
    mat = mesh.data.materials[0]
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    tex = next((n for n in nodes if n.type == "TEX_IMAGE"), None) or nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(DEFAULT_SKIN)
    tex.interpolation = "Closest"  # flat colour atlas: keep the edges crisp
    mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.8
    # The FBX material comes in with alpha 0, which glTF turns into a fully cut-out mask.
    for link in list(bsdf.inputs["Alpha"].links):
        mat.node_tree.links.remove(link)
    bsdf.inputs["Alpha"].default_value = 1.0
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "DITHERED"
    if hasattr(mat, "blend_method"):
        mat.blend_method = "OPAQUE"
    if "Metallic" in bsdf.inputs:
        bsdf.inputs["Metallic"].default_value = 0.0

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    armature.select_set(True)
    mesh.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_cameras=False,
        export_lights=False,
    )
    print(f"[characters] wrote {OUT} ({os.path.getsize(OUT) / 1024:.0f} KB)")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.exit(1)
