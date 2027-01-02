"""Small surface-modelling kit: subdivision cages, curve cookie-cutting, rounded primitives."""
import bpy, bmesh, math, numpy as np, shapely
from shapely.geometry import Polygon, LineString, Point, box
from shapely.ops import unary_union
from mathutils import Vector, Matrix

import os
HERO=os.environ.get('CARQ','std')=='hero'
def dq(n): return n if HERO else max(6,int(n*.45))

class M:
    """triangle soup with smooth normals: V, N (Nx3), T (Mx3), tag (M)"""
    def __init__(s,V,N,T,tag=None):
        s.V=np.asarray(V,float).reshape(-1,3); s.N=np.asarray(N,float).reshape(-1,3); s.T=np.asarray(T,int).reshape(-1,3)
        s.tag=np.zeros(len(s.T),int) if tag is None else np.asarray(tag,int)
    def sub(s,mask):
        T=s.T[mask]; u,inv=np.unique(T,return_inverse=True); return M(s.V[u],s.N[u],inv.reshape(-1,3),s.tag[mask])
    def __add__(s,o):
        if o is None or not len(o.T): return s
        if not len(s.T): return o
        return M(np.vstack([s.V,o.V]),np.vstack([s.N,o.N]),np.vstack([s.T,o.T+len(s.V)]),np.concatenate([s.tag,o.tag]))
    def moved(s,off=0,d=(0,0,0)):  # offset along normal + translate
        return M(s.V+s.N*off+np.array(d),s.N,s.T,s.tag)
    def mirror(s):
        f=np.array([1,-1,1]); return M(s.V*f,s.N*f,s.T[:,::-1],s.tag)
    def xf(s,mat):
        m=np.array(mat); R=m[:3,:3]; Ni=s.N@np.linalg.inv(R); Ni/=np.linalg.norm(Ni,axis=1,keepdims=True)+1e-12
        T=s.T if np.linalg.det(R)>0 else s.T[:,::-1]
        return M(s.V@R.T+m[:3,3],Ni,T,s.tag)
    def flip(s): return M(s.V,-s.N,s.T[:,::-1],s.tag)
EMPTY=lambda: M(np.zeros((0,3)),np.zeros((0,3)),np.zeros((0,3),int))

PROJ={'side':(0,2),'top':(0,1),'front':(1,2)}
def cut(m,poly,proj,mask=None):
    """split mesh by a 2D polygon seen along an axis -> (inside, outside)"""
    if not len(m.T): return m,m
    ax=PROJ[proj]; P=m.V[:,ax]; idx=np.arange(len(m.T)); mk=np.ones(len(m.T),bool) if mask is None else mask
    tri=P[m.T]; a2=np.abs((tri[:,1,0]-tri[:,0,0])*(tri[:,2,1]-tri[:,0,1])-(tri[:,1,1]-tri[:,0,1])*(tri[:,2,0]-tri[:,0,0]))
    bx=poly.bounds; near=mk&(a2>1e-10)&(tri[:,:,0].max(1)>bx[0])&(tri[:,:,0].min(1)<bx[2])&(tri[:,:,1].max(1)>bx[1])&(tri[:,:,1].min(1)<bx[3])
    c=idx[near]; 
    if not len(c): return EMPTY(),m
    shp=shapely.polygons(tri[c]); shapely.prepare(poly)
    full=shapely.contains(poly,shp); hit=shapely.intersects(poly,shp)&~full
    ins=np.zeros(len(m.T),bool); ins[c[full]]=True; cl=c[hit]
    keep=np.ones(len(m.T),bool); keep[ins]=False; keep[cl]=False
    inner=m.sub(ins); outer=m.sub(keep)
    def lift(geoms,src):
        V=[];N=[];T=[];tg=[];k=0
        for g,t in zip(geoms,src):
            if g.is_empty: continue
            for p in getattr(g,'geoms',[g]):
                if p.geom_type!='Polygon' or p.area<1e-9: continue
                tris=shapely.constrained_delaunay_triangles(p) if (len(p.interiors) or len(p.exterior.coords)>4) else shapely.GeometryCollection([p])
                A,B,C=tri[t]; d=(B[1]-C[1])*(A[0]-C[0])+(C[0]-B[0])*(A[1]-C[1]); ccw=((B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0]))>0
                for q in tris.geoms:
                    if q.area<1e-10: continue
                    co=np.array(q.exterior.coords)[:3]
                    if (((co[1]-co[0])[0]*(co[2]-co[0])[1]-(co[1]-co[0])[1]*(co[2]-co[0])[0])>0)!=ccw: co=co[::-1]
                    w0=((B[1]-C[1])*(co[:,0]-C[0])+(C[0]-B[0])*(co[:,1]-C[1]))/d; w1=((C[1]-A[1])*(co[:,0]-C[0])+(A[0]-C[0])*(co[:,1]-C[1]))/d
                    W=np.stack([w0,w1,1-w0-w1],1); V.append(W@m.V[m.T[t]]); n=W@m.N[m.T[t]]; N.append(n/(np.linalg.norm(n,axis=1,keepdims=True)+1e-12)); T.append([k,k+1,k+2]); tg.append(m.tag[t]); k+=3
        return M(np.vstack(V),np.vstack(N),T,tg) if k else EMPTY()
    if len(cl):
        s2=shapely.polygons(tri[cl]); inner=inner+lift(shapely.intersection(s2,poly),cl); outer=outer+lift(shapely.difference(s2,poly),cl)
    return inner,outer

def weld(m,tol=1e-5):
    key=np.round(np.hstack([m.V/tol,m.N*50])).astype(np.int64); _,i,inv=np.unique(key,axis=0,return_index=True,return_inverse=True)
    T=inv.reshape(-1)[m.T]; ok=(T[:,0]!=T[:,1])&(T[:,1]!=T[:,2])&(T[:,0]!=T[:,2]); return M(m.V[i],m.N[i],T[ok],m.tag[ok])

def from_obj(o,split_angle=None):
    dg=bpy.context.evaluated_depsgraph_get(); e=o.evaluated_get(dg); me=e.to_mesh(); me.calc_loop_triangles()
    mw=np.array(o.matrix_world); V=np.empty(len(me.vertices)*3); me.vertices.foreach_get('co',V); V=V.reshape(-1,3)
    lt=np.empty(len(me.loop_triangles)*3,int); me.loop_triangles.foreach_get('loops',lt); vi=np.empty(len(me.loops),int); me.loops.foreach_get('vertex_index',vi)
    cn=np.empty(len(me.loops)*3); me.corner_normals.foreach_get('vector',cn); cn=cn.reshape(-1,3)
    mi=np.empty(len(me.loop_triangles),int); me.loop_triangles.foreach_get('material_index',mi)
    r=weld(M(V[vi[lt]],cn[lt],np.arange(len(lt)).reshape(-1,3),mi),1e-6); e.to_mesh_clear(); bpy.data.objects.remove(o); return r.xf(mw) if not np.allclose(mw,np.eye(4)) else r

def obj(bm,name='o'):
    me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); return o
def shade(o,deg=35):
    for p in o.data.polygons: p.use_smooth=True
    o.data.set_sharp_from_angle(angle=math.radians(deg))

def rbox(size,loc=(0,0,0),r=.01,seg=2,rot=(0,0,0),taper=None):
    """bevelled box; taper=(sx,sy) scales the top face"""
    bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1)
    for v in bm.verts:
        if taper and v.co.z>0: v.co.x*=taper[0]; v.co.y*=taper[1]
        v.co=Vector((v.co.x*size[0],v.co.y*size[1],v.co.z*size[2]))
    r=min(r,min(size)*.49)
    if not HERO: seg=max(1,seg//2)
    if r>0: bmesh.ops.bevel(bm,geom=bm.edges[:],offset=r,segments=seg,profile=.5,affect='EDGES')
    o=obj(bm); shade(o,30 if seg<2 else 50); m=from_obj(o)
    return m.xf(Matrix.Translation(loc)@Matrix.Rotation(rot[2],4,'Z')@Matrix.Rotation(rot[1],4,'Y')@Matrix.Rotation(rot[0],4,'X'))

def cyl(r,h,loc=(0,0,0),axis='Z',seg=24,r2=None,bev=0):
    seg=dq(seg)
    bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=seg,radius1=r,radius2=r if r2 is None else r2,depth=h)
    if bev: bmesh.ops.bevel(bm,geom=[e for e in bm.edges if e.is_boundary or abs((e.verts[0].co-e.verts[1].co).z)<1e-6],offset=bev,segments=2,profile=.5,affect='EDGES')
    o=obj(bm); shade(o,40); m=from_obj(o); R={'Z':Matrix.Identity(4),'X':Matrix.Rotation(math.pi/2,4,'Y'),'Y':Matrix.Rotation(math.pi/2,4,'X')}[axis]
    return m.xf(Matrix.Translation(loc)@R)

def lathe(prof,seg=48,axis='Y',deg=32):
    """prof: list of (radius, axial)"""
    seg=dq(seg)
    bm=bmesh.new(); rings=[]
    for r,a in prof: rings.append([bm.verts.new((r*math.cos(t),a,r*math.sin(t))) for t in np.linspace(0,2*math.pi,seg,endpoint=False)])
    for a,b in zip(rings,rings[1:]):
        for i in range(seg):
            j=(i+1)%seg
            try: bm.faces.new((a[i],a[j],b[j],b[i]))
            except ValueError: pass
    bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-6); bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    o=obj(bm); shade(o,deg); return from_obj(o)

def tube(pts,r,seg=10,closed=False):
    seg=seg if HERO else 5
    P=[Vector(p) for p in pts]; n=len(P); bm=bmesh.new(); rings=[]; up=Vector((0,0,1)); prev=None
    for i,p in enumerate(P):
        a=P[i-1] if (i>0 or closed) else p; b=P[(i+1)%n] if (i<n-1 or closed) else p; t=(b-a).normalized()
        u=prev-t*prev.dot(t) if prev is not None else up.cross(t)
        if u.length<1e-4: u=Vector((1,0,0)).cross(t)
        u.normalize(); prev=u; w=t.cross(u); rings.append([bm.verts.new(p+u*r*math.cos(q)+w*r*math.sin(q)) for q in np.linspace(0,2*math.pi,seg,endpoint=False)])
    for k in range(n if closed else n-1):
        a,b=rings[k],rings[(k+1)%n]
        for i in range(seg): j=(i+1)%seg; bm.faces.new((a[i],a[j],b[j],b[i]))
    if not closed:
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); o=obj(bm); shade(o,40); return from_obj(o)

def extrude(poly,depth,bev=0,seg=2,warp=None):
    seg=seg if HERO else 1
    """extrude XZ polygon along Y (centred); warp(x,z)->dy"""
    bm=bmesh.new()
    for p in getattr(poly,'geoms',[poly]):
        ct=shapely.constrained_delaunay_triangles(p); vs={}
        def gv(c):
            k=(round(c[0],6),round(c[1],6))
            if k not in vs: vs[k]=bm.verts.new((c[0],-depth/2,c[1]))
            return vs[k]
        for t in ct.geoms:
            c=list(t.exterior.coords)[:3]
            try: bm.faces.new([gv(q) for q in c])
            except ValueError: pass
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    if bm.faces and sum(f.normal.y for f in bm.faces)>0: bmesh.ops.reverse_faces(bm,faces=bm.faces)
    bmesh.ops.dissolve_limit(bm,angle_limit=.01,verts=bm.verts,edges=bm.edges)
    r=bmesh.ops.extrude_face_region(bm,geom=bm.faces[:]); nv=[g for g in r['geom'] if isinstance(g,bmesh.types.BMVert)]
    bmesh.ops.translate(bm,vec=(0,depth,0),verts=nv)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    if bev:
        es=[e for e in bm.edges if len(e.link_faces)==2 and e.calc_face_angle(0)>1.2 and abs(e.verts[0].co.y-e.verts[1].co.y)<1e-6]
        bmesh.ops.bevel(bm,geom=es,offset=bev,segments=seg,profile=.5,affect='EDGES',clamp_overlap=True)
    bmesh.ops.triangulate(bm,faces=bm.faces)
    if warp:
        bmesh.ops.subdivide_edges(bm,edges=[e for e in bm.edges if e.calc_length()>.06],cuts=1); bmesh.ops.triangulate(bm,faces=bm.faces)
        for v in bm.verts: v.co.y+=warp(v.co.x,v.co.z)
        bm.normal_update()
    o=obj(bm); shade(o,40); return from_obj(o)

def subsurf(verts,faces,mats,levels,creases=None):
    me=bpy.data.meshes.new('c'); me.from_pydata([tuple(v) for v in verts],[],faces); me.update()
    o=bpy.data.objects.new('c',me); bpy.context.collection.objects.link(o)
    for _ in range(8): me.materials.append(None)
    for p,mi in zip(me.polygons,mats): p.material_index=mi; p.use_smooth=True
    if creases:
        at=me.attributes.new('crease_edge','FLOAT','EDGE')
        for e in me.edges:
            k=tuple(sorted(e.vertices))
            if k in creases: at.data[e.index].value=creases[k]
    s=o.modifiers.new('s','SUBSURF'); s.levels=levels; s.render_levels=levels; s.boundary_smooth='ALL'
    bpy.context.view_layer.update(); return from_obj(o)

def smooth_poly(pts,r,res=5):
    """polygon with rounded corners"""
    p=Polygon(pts); return p.buffer(-r,join_style=2).buffer(r,quad_segs=res) if r>0 else p
def spline(pts,n=40,closed=False):
    from scipy.interpolate import splprep,splev
    p=np.array(pts,float); tck,_=splprep(p.T,s=0,k=min(3,len(p)-1),per=closed); return np.array(splev(np.linspace(0,1,n),tck)).T

class Kit:
    """collects parts as node -> material -> mesh, writes GLB"""
    def __init__(s): s.n={}; s.piv={}
    def add(s,mat,m,node='Body'):
        if m is None or not len(m.T): return
        d=s.n.setdefault(node,{}); d[mat]=d[mat]+m if mat in d else m
    def pivot(s,node,p): s.piv[node]=np.array(p,float)
    def tris(s): return sum(len(m.T) for d in s.n.values() for m in d.values())
    def build(s,uvfn=None):
        mats={}; objs=[]
        for node,d in s.n.items():
            pv=s.piv.get(node,np.zeros(3)); V=[];N=[];T=[];mi=[];UV=[];k=0; names=[]
            for mat,m in d.items():
                m=weld(m); names.append(mat); V.append(m.V-pv); N.append(m.N); T.append(m.T+k); mi+= [len(names)-1]*len(m.T); k+=len(m.V)
                UV.append(uvfn(mat,m,node) if uvfn else np.zeros((len(m.V),2)))
            V=np.vstack(V);N=np.vstack(N);T=np.vstack(T);UV=np.vstack(UV)
            me=bpy.data.meshes.new(node); me.from_pydata(V.tolist(),[],T.tolist()); me.update()
            for nm in names:
                if nm not in mats: mats[nm]=bpy.data.materials.new(nm)
                me.materials.append(mats[nm])
            me.polygons.foreach_set('material_index',mi); me.polygons.foreach_set('use_smooth',[True]*len(T))
            uv=me.uv_layers.new(name='UVMap'); vi=np.empty(len(me.loops),int); me.loops.foreach_get('vertex_index',vi); uv.data.foreach_set('uv',UV[vi].ravel())
            me.normals_split_custom_set(N[vi].tolist())
            o=bpy.data.objects.new(node,me); o.location=pv; bpy.context.collection.objects.link(o); objs.append(o)
        return objs,mats
