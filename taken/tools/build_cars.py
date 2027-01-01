#!/usr/bin/env python3
"""Models the game's vehicles from scratch: lofted bodies, cut wheel arches and shut lines, separate glass, lamps and wheels.
usage: build_cars.py <out_dir>   (needs the bpy module)"""
import sys, math, bpy, bmesh
from mathutils import Vector
OUT = sys.argv[1]
MAT = {}
def mat(n, c=(.5, .5, .5), r=.5, m=0.0, a=1.0):
    if n not in MAT:
        k = bpy.data.materials.new(n); k.use_nodes = True; b = next(x for x in k.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; b.inputs['Metallic'].default_value = m; MAT[n] = k
    return MAT[n]
def obj(name, bm, m):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    for k in (m if isinstance(m, list) else [m]): me.materials.append(mat(k))
    return o
def smooth(o, ang=math.radians(38)):
    for p in o.data.polygons: p.use_smooth = True
    o.data.set_sharp_from_angle(angle=ang)
def apply(o):
    d = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(d)); o.modifiers.clear(); o.data = me
def box(name, w, l, h, x, y, z, m, bev=.01, rot=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(w, l, h), verts=bm.verts)
    if bev: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bev, w/2.2, l/2.2, h/2.2), segments=2, affect='EDGES', profile=.5)
    o = obj(name, bm, m); o.location = (x, y, z)
    if rot: o.rotation_euler = rot
    smooth(o); return o
def cyl(name, r, w, x, y, z, m, seg=36, bev=0):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=w); bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=__import__('mathutils').Matrix.Rotation(math.pi/2, 3, 'Y'), verts=bm.verts)
    o = obj(name, bm, m); o.location = (x, y, z); return o
def interp(tab, s):
    for (a, va), (b, vb) in zip(tab, tab[1:]):
        if s <= b: t = (s-a)/(b-a); t = t*t*(3-2*t)*.5+t*.5; return va+(vb-va)*t
    return tab[-1][1]
def body(S):
    """Blender axes: forward is -y. Half profile lofted nose to tail, then mirrored."""
    L, W = S['L'], S['W']/2; N = 27; bm = bmesh.new(); rings = []
    for i in range(N):
        s = i/(N-1); s = .5-.5*math.cos(math.pi*s)*(.55+.45*abs(math.cos(math.pi*s))) if False else s; y = -L/2+L*s; e = min(s, 1-s)*L; rnd = 1-max(0, 1-e/S['round'])**2.4*S['taper']; w = W*rnd*interp(S['wid'], s); top = interp(S['top'], s); bot = interp(S['bot'], s); k = interp(S['crown'], s); hip = interp(S['hip'], s)
        pts = [(0, bot), (w*.78, bot), (w*.955, bot+.07), (w*.995, bot+(top-bot)*.36), (w*1.0, bot+(top-bot)*.62), (w*(.975+hip), top-.085), (w*(.9+hip*.6), top-.012), (w*.5, top+k*.75), (0, top+k)]
        rings.append([bm.verts.new((x, y, z)) for x, z in pts])
    for a, b in zip(rings, rings[1:]):
        for j in range(len(a)-1): bm.faces.new((a[j], b[j], b[j+1], a[j+1]))
    for r, f in ((rings[0], 1), (rings[-1], 0)):
        bm.faces.new(r if f else r[::-1])
    geom = bm.verts[:]+bm.edges[:]+bm.faces[:]; bmesh.ops.mirror(bm, geom=geom, axis='X', merge_dist=.0005); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0005); 
    bad = [f for f in bm.faces if all(abs(v.co.x) < 1e-4 for v in f.verts)]; bmesh.ops.delete(bm, geom=bad, context='FACES')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o = obj('body', bm, ['paint', 'dark']); q = o.modifiers.new('s', 'SUBSURF'); q.levels = q.render_levels = 2; apply(o); return o
def patch(body, yc, sg, a0, a1, lo, hi, m, off=.005, both=True, n=14):
    """Panel wrapped onto the bodywork: cast from outside toward a centre at each angle/height so lamps follow the corners."""
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new(); bm.from_mesh(body.data); T = BVHTree.FromBMesh(bm); bm.free(); out = []; f = lambda v, t: v[0]+(v[1]-v[0])*t if isinstance(v, tuple) else v
    for s in ((1, -1) if both else (1,)):
        b = bmesh.new(); g = []
        for i in range(n+1):
            t = i/n; a = math.radians(a0+(a1-a0)*t); d = Vector((math.sin(a)*s, math.cos(a)*sg, 0)); row = []
            for j in range(5):
                z = f(lo, t)+(f(hi, t)-f(lo, t))*j/4; c = Vector((0, yc, z)); h = T.ray_cast(c+d*4, -d); q = h[0]+(h[1] if h[1].dot(d) > 0 else -h[1])*off if h[0] else c+d*.5; row.append(b.verts.new(q))
            g.append(row)
        for i in range(n):
            for j in range(4): b.faces.new((g[i][j], g[i+1][j], g[i+1][j+1], g[i][j+1]))
        bmesh.ops.recalc_face_normals(b, faces=b.faces)
        if sum((x.normal.dot(x.calc_center_median()-Vector((0, yc, x.calc_center_median().z))) for x in b.faces)) < 0: bmesh.ops.reverse_faces(b, faces=b.faces)
        o = obj('patch', b, m); smooth(o, math.radians(70)); out.append(o)
    return out
def cut(o, c, slot=1):
    b = o.modifiers.new('b', 'BOOLEAN'); b.operation = 'DIFFERENCE'; b.object = c; b.solver = 'EXACT'; apply(o); bpy.data.objects.remove(c)
def house(S):
    """Greenhouse: tapered cabin whose inset panels become glass."""
    G = S['cab']; bm = bmesh.new(); ys, zs, hw = G['y'], G['z'], G['w']      # ys: base front, roof front, pillars..., roof rear, base rear
    n = len(G['side']); base = [bm.verts.new((sx*(hw[0]-(.035 if i in (0, n) else 0)), ys[0]+(ys[3]-ys[0])*t, zs[0])) for sx in (1, -1) for i, t in enumerate(G['side']+[1])]; roof = [bm.verts.new((sx*(hw[1]-(.05 if i in (0, n) else 0)), ys[1]+(ys[2]-ys[1])*t, zs[1]-(.03 if i in (0, n) else 0))) for sx in (1, -1) for i, t in enumerate(G['side']+[1])]; n += 1
    panes = []; f = lambda *v: bm.faces.new(v)
    for i in range(n-1): panes.append(f(base[i], base[i+1], roof[i+1], roof[i])); panes.append(f(base[n+i+1], base[n+i], roof[n+i], roof[n+i+1]))
    panes.append(f(base[n], base[0], roof[0], roof[n])); panes.append(f(base[n-1], base[2*n-1], roof[2*n-1], roof[n-1]))
    for i in range(n-1): f(roof[i], roof[i+1], roof[n+i+1], roof[n+i])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); closed = G.get('closed', []); e = [x for x in bm.edges if x.is_manifold and x.calc_face_angle(0) > .25]; cr = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
    for k, p in enumerate(panes):
        if k in closed: continue
        bmesh.ops.inset_region(bm, faces=[p], thickness=G.get('frame', .055), depth=0); p.material_index = 1
        for x in p.edges: x[cr] = .82
    for p in panes:
        if p.material_index == 1:
            r = bmesh.ops.inset_region(bm, faces=[p], thickness=.012, depth=-.008)
            for q in r['faces']: q.material_index = 2
    for x in bm.edges:
        if x.is_boundary: x[cr] = 1
        elif x[cr] < .1 and x in e: x[cr] = .5
    o = obj('cabin', bm, ['paint', 'glass', 'dark']); q = o.modifiers.new('s', 'SUBSURF'); q.levels = q.render_levels = 2; q.boundary_smooth = 'PRESERVE_CORNERS'; apply(o); smooth(o, math.radians(50)); return o
def wheel(r, x, y, side, parts):
    w = .215; bm = bmesh.new(); prof = [(r*.66, -w/2), (r*.9, -w/2), (r*.985, -w/2+.03), (r, -w/2+.06), (r, w/2-.06), (r*.985, w/2-.03), (r*.9, w/2), (r*.66, w/2)]; seg = 40; rings = [[bm.verts.new((b, a*math.cos(t), a*math.sin(t))) for a, b in prof] for t in (2*math.pi*i/seg for i in range(seg))]
    for i in range(seg):
        a, b = rings[i], rings[(i+1) % seg]
        for j in range(len(prof)-1): bm.faces.new((a[j], a[j+1], b[j+1], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o = obj('tire', bm, 'tire'); smooth(o); g = [o]
    bm = bmesh.new(); ri = r*.67; rim = [(ri, w/2-.005), (ri*.96, w/2-.012), (ri*.9, w/2-.05), (ri*.88, -w/2+.02)]; rings = [[bm.verts.new((b, a*math.cos(t), a*math.sin(t))) for a, b in rim] for t in (2*math.pi*i/seg for i in range(seg))]
    for i in range(seg):
        a, b = rings[i], rings[(i+1) % seg]
        for j in range(3): bm.faces.new((a[j], b[j], b[j+1], a[j+1]))
    o = obj('rim', bm, 'rim'); smooth(o); g.append(o); g.append(cyl('disc', r*.42, .02, w/2-.1, 0, 0, 'brake')); g.append(cyl('back', ri*.9, .01, -w/2+.03, 0, 0, 'dark')); g.append(cyl('hub', r*.15, .05, w/2-.045, 0, 0, 'rim'))
    for i in range(5):
        for d in (-.13, .13):
            t = 2*math.pi*i/5+d; o = box('sp', .026, ri*.84, .038, w/2-.035, 0, 0, 'rim', .006); o.location = (w/2-.035, math.cos(t)*ri*.5, math.sin(t)*ri*.5); o.rotation_euler = (t+(.05 if d < 0 else -.05), 0, 0); g.append(o)
    bpy.context.view_layer.update()
    for o in g: 
        o.data.transform(o.matrix_world); o.matrix_world.identity(); o.location = (0, 0, 0); o.rotation_euler = (0, 0, 0)
        if side < 0: o.data.transform(__import__('mathutils').Matrix.Rotation(math.pi, 4, 'Z'))
        o.data.transform(__import__('mathutils').Matrix.Translation((x, y, r)))
    parts += g
def car(name, S):
    bpy.ops.wm.read_factory_settings(use_empty=True); MAT.clear()
    for a in (('paint', (.5, .5, .5), .3, .2), ('glass', (.02, .025, .03), .03, 0), ('dark', (.012, .012, .013), .7, 0), ('chrome', (.8, .8, .82), .15, 1), ('lamp', (.9, .92, .95), .1, 0), ('tail', (.35, .01, .01), .15, 0), ('tire', (.015, .015, .016), .85, 0), ('rim', (.5, .51, .53), .3, 1), ('brake', (.2, .2, .2), .4, 1), ('plate', (.75, .76, .78), .5, 0), ('amber', (.8, .3, .03), .2, 0)): mat(*a)
    L, W, R = S['L'], S['W'], S['R']; o = body(S); ax = S['axles']
    for y in ax:
        cut(o, cyl('c', R*1.17, W*.34, W/2, y, R+.02, 'dark', 48)); cut(o, cyl('c', R*1.17, W*.34, -W/2, y, R+.02, 'dark', 48))
    for y, z0, z1 in S['seams']:
        for s in (1, -1): cut(o, box('c', .07, .009, z1-z0, s*W/2, y, (z0+z1)/2, 'dark', 0))
    for w, l, h, x, y, z in S.get('slots', []): cut(o, box('c', w, l, h, x, y, z, 'dark', 0))
    me = o.data                                                    # faces made by the cuts read as dark liners
    for p in me.polygons:
        c = p.center
        for y in ax:
            if abs(math.hypot(c.y-y, c.z-R-.02)-R*1.17) < .012 or (math.hypot(c.y-y, c.z-R-.02) < R*1.16 and abs(c.x) < W*.36): p.material_index = 1
        if c.z < S['sill']: p.material_index = 1
    smooth(o, math.radians(32)); parts = [o, house(S)]
    for y in ax: wheel(R, W/2-.145, y, 1, parts); wheel(R, -W/2+.145, y, -1, parts)
    for q in S['wrap']: parts += patch(o, *q)
    for a in S['bits']:
        n, w, l, h, x, y, z, m, *r = a; parts.append(box(n, w, l, h, x, y, z, m, r[0] if r else .012, r[1] if len(r) > 1 else None))
        if x and not (len(r) > 2): q = r[1] if len(r) > 1 and r[1] else None; parts.append(box(n, w, l, h, -x, y, z, m, r[0] if r else .012, (q[0], -q[1], -q[2]) if q else None))
    bpy.context.view_layer.update(); groups = {}
    for p in parts:
        me = p.data; mw = p.matrix_world.copy()
        for i, k in enumerate(me.materials): groups.setdefault(k.name.split('.')[0], []).append((me, mw, i))
    for k, lst in groups.items():
        bm = bmesh.new()
        for me, mw, i in lst:
            t = me.copy(); t.transform(mw); b = bmesh.new(); b.from_mesh(t); bmesh.ops.delete(b, geom=[f for f in b.faces if f.material_index != i], context='FACES'); b.to_mesh(t); b.free()
            for p in t.polygons: p.material_index = 0
            bm.from_mesh(t)
        bmesh.ops.triangulate(bm, faces=bm.faces); me = bpy.data.meshes.new('M_'+k); bm.to_mesh(me); print(name, k, len(me.polygons)); bm.free(); o = bpy.data.objects.new('M_'+k, me); me.materials.append(mat(k)); bpy.context.collection.objects.link(o); o.select_set(True)
        for l in list(me.uv_layers): me.uv_layers.remove(l)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', use_selection=True, export_apply=False, export_texcoords=False, export_yup=True)
F = math.radians
def sedan(**o):
    S = dict(L=4.72, W=1.84, R=.335, axles=(-1.43, 1.36), round=.95, taper=.3, sill=.215, wid=[(0, .93), (.2, .985), (.5, 1), (.8, .99), (1, .93)], top=[(0, .64), (.06, .73), (.2, .84), (.31, .935), (.5, .955), (.7, .985), (.86, 1.0), (.96, .95), (1, .86)], bot=[(0, .27), (.06, .2), (.9, .2), (1, .33)], crown=[(0, .03), (.15, .05), (.3, .03), (.75, .02), (1, .03)], hip=[(0, 0), (.6, -.005), (.8, -.03), (1, 0)],
      cab=dict(y=(-1.06, -.28, 1.02, 1.72), z=(.915, 1.452), w=(.825, .6), side=[0, .47, .84], frame=.045),
      seams=[(-.93, .26, .95), (.17, .26, .97), (1.07, .55, .99)], slots=[], wrap=[(-1.46, -1, -25, 25, .5, .635, 'dark', .004, False, 20), (-1.46, -1, -25, 25, .563, .574, 'chrome', .012, False, 20), (-1.46, -1, -42, 42, .3, .41, 'dark', .004, False, 24), (-1.46, -1, 27, 60, (.6, .66), (.69, .76), 'dark', .004), (-1.46, -1, 29, 57, (.618, .675), (.675, .738), 'lamp', .009), (1.46, 1, 0, 30, .845, .865, 'tail', .006), (1.46, 1, 26, 62, (.8, .84), (.89, .92), 'tail', .007), (1.46, 1, -46, 46, .36, .47, 'dark', .005, False, 24)],
      bits=[('badge', .09, .015, .07, 0, -2.37, .6, 'chrome', .02), ('plate', .5, .015, .12, 0, 2.345, .68, 'plate', .004), ('mir', .09, .17, .11, .965, -.66, 1.0, 'paint', .035, (0, 0, F(-12))), ('mirg', .075, .012, .09, .965, -.572, 1.0, 'glass', .004), ('arm', .12, .05, .03, .89, -.66, .955, 'dark', .01), ('han', .018, .17, .026, .917, .02, .845, 'chrome', .008), ('han2', .018, .17, .026, .915, .92, .86, 'chrome', .008), ('seat', 1.25, .5, .5, 0, .35, .85, 'dark', .08), ('dash', 1.3, .3, .12, 0, -.75, .95, 'dark', .05)])
    S.update(o); return S
V = dict(L=5.25, W=1.98, R=.36, axles=(-1.72, 1.55), round=.55, taper=.2, sill=.27, wid=[(0, .94), (.2, .99), (.5, 1), (.8, 1), (1, .97)], top=[(0, .78), (.05, .92), (.14, 1.05), (.2, 1.13), (.5, 1.15), (1, 1.15)], bot=[(0, .32), (.06, .26), (.92, .26), (1, .36)], crown=[(0, .03), (.12, .05), (.25, 0), (1, 0)], hip=[(0, 0), (1, 0)],
  cab=dict(y=(-1.72, -1.02, 2.5, 2.57), z=(1.08, 2.02), w=(.93, .8), side=[0, .285, .6], frame=.06, closed=[2, 3, 4, 5]), seams=[(-1.2, .34, 1.1), (-.2, .34, 1.1), (.95, .34, 1.1)], slots=[], wrap=[(-1.7, -1, -28, 28, .62, .84, 'dark', .005, False, 20), (-1.7, -1, -28, 28, .72, .74, 'chrome', .012, False, 20), (-1.7, -1, -46, 46, .38, .54, 'dark', .005, False, 24), (-1.7, -1, 31, 58, (.68, .74), (.88, .98), 'dark', .004), (-1.7, -1, 33, 55, (.7, .76), (.86, .955), 'lamp', .009), (1.7, 1, 45, 55, .72, 1.08, 'tail', .007)],
  bits=[('plate', .5, .015, .12, 0, 2.63, .7, 'plate', .004), ('bump', 1.8, .12, .16, 0, 2.6, .45, 'dark', .03), ('split', .012, .012, 1.35, 0, 2.625, 1.2, 'dark', .002), ('mir', .1, .18, .24, 1.06, -1.25, 1.3, 'dark', .03), ('mirg', .08, .01, .2, 1.06, -1.155, 1.3, 'glass', .004), ('arm', .14, .05, .04, .98, -1.25, 1.2, 'dark', .01), ('han', .02, .17, .03, .99, -.36, 1.0, 'dark', .008), ('rail', .015, 2.3, .03, .985, 1.2, 1.12, 'dark', .004), ('seat', 1.5, .5, .6, 0, -.5, 1.05, 'dark', .08), ('bulk', 1.55, .05, .85, 0, .05, 1.55, 'dark', .01), ('dash', 1.6, .3, .12, 0, -1.25, 1.1, 'dark', .05)])
U = sedan(L=4.75, W=1.93, R=.375, axles=(-1.43, 1.42), round=.6, sill=.3, top=[(0, .8), (.05, .92), (.18, 1.02), (.3, 1.07), (.6, 1.1), (1, 1.1)], bot=[(0, .38), (.06, .3), (.92, .3), (1, .42)], hip=[(0, 0), (1, 0)], cab=dict(y=(-1.03, -.4, 2.02, 2.3), z=(1.04, 1.7), w=(.88, .68), side=[0, .36, .7], frame=.05), seams=[(-.95, .38, 1.07), (.2, .38, 1.08), (1.2, .68, 1.1)], slots=[], wrap=[(-1.5, -1, -29, 29, .62, .85, 'dark', .004, False, 20), (-1.5, -1, -29, 29, .73, .75, 'chrome', .012, False, 20), (-1.5, -1, -46, 46, .42, .54, 'dark', .005, False, 24), (-1.5, -1, 31, 60, (.79, .83), (.88, .93), 'dark', .004), (-1.5, -1, 33, 58, (.8, .84), (.865, .915), 'lamp', .009), (1.5, 1, 40, 62, (.86, .88), (1.02, 1.03), 'tail', .007), (1.5, 1, -46, 46, .44, .58, 'dark', .005, False, 24)],
  bits=[('plate', .5, .015, .12, 0, 2.385, .86, 'plate', .004), ('mir', .1, .18, .13, 1.03, -.64, 1.15, 'paint', .04, (0, 0, F(-10))), ('mirg', .08, .012, .1, 1.03, -.546, 1.15, 'glass', .004), ('arm', .13, .05, .03, .95, -.64, 1.09, 'dark', .01), ('han', .018, .17, .026, .965, .05, .98, 'chrome', .008), ('han2', .018, .17, .026, .965, 1.02, .98, 'chrome', .008), ('roofrail', .03, 1.9, .03, .6, .85, 1.72, 'chrome', .01), ('seat', 1.35, .5, .55, 0, .35, 1.0, 'dark', .08), ('dash', 1.4, .3, .12, 0, -.75, 1.08, 'dark', .05)])
only = sys.argv[2:] or ['sedan', 'suv', 'van']
for n, s in (('sedan', sedan()), ('suv', U), ('van', V)):
    if n in only: car(n, s)
