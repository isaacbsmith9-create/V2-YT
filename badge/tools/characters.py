"""Rocketbox FBX -> compact GLB.
usage: characters.py avatar <root> <tex_dir> <out.glb> <AvatarRelPath> <tris_ratio> <tex_px> [officer]
       characters.py clip   <root> <out.glb> <name=relpath[:start:end]> ..."""
import bpy, sys, os
from PIL import Image
mode=sys.argv[1]; root=sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
FACE=('Eye','Mouth','Lip','Tongue','Masseter','Caninus','Cheek','Eyebrow','Nose','Jaw')
def load(fbx):
    before=set(bpy.data.objects); bpy.ops.import_scene.fbx(filepath=fbx); return [o for o in bpy.data.objects if o not in before]
if mode=='avatar':
    texd,out,rel,ratio,px=sys.argv[3:8]; ratio=float(ratio); px=int(px); officer=len(sys.argv)>8
    name=rel.split('/')[-1]; d=f'{root}/Assets/Avatars/{rel}'
    objs=load(f'{d}/Export/{name}.fbx')
    for o in objs:
        if o.type=='EMPTY': bpy.data.objects.remove(o)
    arm=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]
    me=max([o for o in bpy.data.objects if o.type=='MESH'],key=lambda o:len(o.data.polygons))
    for o in [o for o in bpy.data.objects if o.type=='MESH' and o is not me]: bpy.data.objects.remove(o)
    if arm.animation_data: arm.animation_data_clear()
    bpy.context.view_layer.objects.active=me
    if ratio<1:
        m=me.modifiers.new('d','DECIMATE'); m.ratio=ratio
        while me.modifiers[0].name!='d': bpy.ops.object.modifier_move_up(modifier='d')
        bpy.ops.object.modifier_apply(modifier='d')
    files={f.lower():f for f in os.listdir(f'{d}/Textures')}
    used={p.material_index for p in me.data.polygons}
    print(name,len(me.data.polygons),[m.name for m in me.data.materials],sorted(files)[:12])
    for i,mat in enumerate(me.data.materials):
        part=mat.name.split('.')[0]; kind=part.split('_')[-1]
        size=px if kind=='body' else (px if officer else px//2)
        nt=mat.node_tree if mat.node_tree else None
        mat.use_nodes=True; nt=mat.node_tree; nt.nodes.clear()
        b=nt.nodes.new('ShaderNodeBsdfPrincipled'); o=nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(b.outputs[0],o.inputs[0])
        b.inputs['Metallic'].default_value=0; b.inputs['Roughness'].default_value={'body':.86,'head':.62,'opacity':.7}.get(kind,.5)
        def tex(suffix,colorspace,sz):
            f=files.get(f'{part}_{suffix}.tga'.lower())
            if not f: return None
            src=f'{d}/Textures/{f}'
            if officer and suffix=='color' and kind in('body',): src=f'{texd}/officer_{kind}.png'
            im=Image.open(src); alpha=im.mode=='RGBA'
            im=im.convert('RGBA' if alpha else 'RGB'); w,h=im.size; k=sz/max(w,h)
            if k<1: im=im.resize((int(w*k),int(h*k)),Image.LANCZOS)
            p=f'{texd}/{name}_{part}_{suffix}.png'; im.save(p)
            n=nt.nodes.new('ShaderNodeTexImage'); n.image=bpy.data.images.load(p); n.image.colorspace_settings.name=colorspace
            return n,alpha
        c=tex('color','sRGB',size)
        if c:
            nt.links.new(c[0].outputs[0],b.inputs['Base Color'])
            if c[1] or kind=='opacity': nt.links.new(c[0].outputs[1],b.inputs['Alpha'])
        n=tex('normal','Non-Color',size if officer else size//2)
        if n:
            nm=nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(n[0].outputs[0],nm.inputs['Color']); nt.links.new(nm.outputs[0],b.inputs['Normal'])
    # strip facial deform bones into the head: merges weights, saves 30 bones per actor
    eb=[b.name for b in arm.data.bones if any(k in b.name for k in FACE)]
    hi=me.vertex_groups.get('Bip01 Head') or me.vertex_groups.new(name='Bip01 Head')
    ids={me.vertex_groups[n].index for n in eb if n in me.vertex_groups}
    for v in me.data.vertices:
        w=sum(g.weight for g in v.groups if g.group in ids)
        if w>0: hi.add([v.index],w,'ADD')
    for n in eb:
        if n in me.vertex_groups: me.vertex_groups.remove(me.vertex_groups[n])
    bpy.context.view_layer.objects.active=arm; bpy.ops.object.mode_set(mode='EDIT')
    for n in eb: arm.data.edit_bones.remove(arm.data.edit_bones[n])
    bpy.ops.object.mode_set(mode='OBJECT')
    arm.name='Rig'; me.name='Body'
    bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_image_format='WEBP',export_image_quality=86,export_animations=False,export_yup=True,export_morph=False)
else:
    out=sys.argv[3]; rig=None; acts=[]
    for spec in sys.argv[4:]:
        nm,p=spec.split('='); parts=p.split(':')
        objs=load(f'{root}/Assets/Animations/{parts[0]}')
        arm=[o for o in objs if o.type=='ARMATURE'][0]; act=arm.animation_data.action
        for o in objs:
            if o is not arm: bpy.data.objects.remove(o)
        f0,f1=act.frame_range
        if len(parts)>1: f0,f1=max(f0,float(parts[1])),min(f1,float(parts[2]))
        acts.append((arm,nm,int(f0),int(f1)))
    for arm,nm,f0,f1 in acts:
        act=arm.animation_data.action; act.name=nm; arm.name='Rig_'+nm
        for o in bpy.data.objects: o.select_set(False)
        arm.select_set(True); bpy.context.view_layer.objects.active=arm
        bpy.ops.object.mode_set(mode='EDIT')
        for b in [b for b in arm.data.edit_bones if any(k in b.name for k in FACE) or 'Nub' in b.name]: arm.data.edit_bones.remove(b)
        bpy.ops.object.mode_set(mode='OBJECT')
        bpy.context.scene.frame_start=f0; bpy.context.scene.frame_end=f1
        step=2 if (f1-f0)>70 else 1
        bpy.ops.export_scene.gltf(filepath=f'{out}/{nm}.glb',use_selection=True,export_format='GLB',export_animations=True,export_animation_mode='ACTIVE_ACTIONS',export_frame_range=True,export_force_sampling=True,export_frame_step=step,export_optimize_animation_size=True,export_yup=True)
        print('clip',nm,f0,f1,os.path.getsize(f'{out}/{nm}.glb'))
