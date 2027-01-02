"""Original vehicle designs for Westbridge. usage: cars.py <out_dir> <name> [preview.png]"""
import sys, os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from carlib import *
import json

def cage(sp):
    """sp: stations [x, yscale, beltz, (y,z)x3, zc], side profile, nose/tail tables -> full mesh. tags 0 side 1 top 2 front 3 rear"""
    V=[];ix={}
    def v(p,key):
        if key not in ix: ix[key]=len(V); V.append(p)
        return ix[key]
    S=sp['st']; prof=sp['side']; n=len(S); F=[];mt=[]
    def ring(i,sgn):
        x,ys,bz,*t,zc=S[i]; out=[]; zs=sp.get('zs',lambda i,z:z); dx=sp['dx'](i) if 'dx' in sp else (0,0,0,0)
        for k,(y,z) in enumerate(prof):
            zz=z if k<5 else bz
            if k==4: zz=z+(bz-prof[5][1])*.8
            out.append(v((x,sgn*y*ys,zz+sp.get('lift',lambda i,k:0)(i,k)),(i,k,sgn)))
        for k,(y,z) in enumerate(t): out.append(v((x+dx[k],sgn*y,z),(i,6+k,sgn)))
        out.append(v((x+dx[3],0,zc),(i,9,0))); return out
    def quad(a,b,c,d,sgn,tag): F.append((a,b,c,d) if sgn>0 else (d,c,b,a)); mt.append(tag)
    cr={}
    for sgn in(1,-1):
        R=[ring(i,sgn) for i in range(n)]
        for i in range(n-1):
            for k in range(9): quad(R[i][k],R[i+1][k],R[i+1][k+1],R[i][k+1],sgn,0 if k<5 else 1)
        for (k,i0,i1,w) in sp.get('crease',[]):
            for i in range(i0,i1): cr[tuple(sorted((R[i][k],R[i+1][k])))]=w
        for (i,k0,k1,w) in sp.get('xcrease',[]):
            for k in range(k0,k1): cr[tuple(sorted((R[i][k],R[i][k+1])))]=w
        for end,tab,tag,sx in((0,sp['nose'],2,1),(n-1,sp['tail'],3,-1)):
            ys=tab['y']; G=[]
            for r in range(6):
                row=[R[end][r]]
                if r==5: row=R[end][5:10]
                else:
                    x,z=tab['xz'][r]
                    for c in range(1,5): row.append(v((x-sx*tab['curve'][c-1]*(tab.get('cs',[1]*5)[r]),sgn*ys[c-1],z),(tag,r,c,sgn if c<4 else 0)))
                G.append(row)
            for r in range(5):
                for c in range(4):
                    q=(G[r][c],G[r+1][c],G[r+1][c+1],G[r][c+1]); quad(*(q if sx>0 else q[::-1]),sgn,tag)
    return subsurf(V,F,mt,3 if HERO else 2,cr)

from scipy.interpolate import LinearNDInterpolator
def sampler(m,proj,mask):
    ax=PROJ[proj]; o=({0,1,2}-set(ax)).pop(); u=np.unique(m.T[mask]); f=LinearNDInterpolator(m.V[u][:,ax],m.V[u][:,o])
    return lambda a,b: f(a,b)
def boundary(m):
    w=weld(M(m.V,np.zeros_like(m.V),m.T),1e-4); E=np.vstack([w.T[:,[0,1]],w.T[:,[1,2]],w.T[:,[2,0]]]); s=np.sort(E,1); _,i,c=np.unique(s,axis=0,return_index=True,return_counts=True); return w.V,E[i[c==1]]
def skirt(m,d):
    """walls along the open edges of m, extruded by vector d (or along inward normals if scalar)"""
    V,E=boundary(m)
    if not len(E): return EMPTY()
    E=E[~((np.abs(V[E[:,0],1])<1e-4)&(np.abs(V[E[:,1],1])<1e-4))]   # never wall off the mirror plane
    D=np.broadcast_to(np.array(d,float),V.shape); P=[];N=[];T=[]
    for k,(a,b) in enumerate(E):
        p=[V[a],V[b],V[b]+D[b],V[a]+D[a]]; n=np.cross(p[1]-p[0],p[3]-p[0]); n/=np.linalg.norm(n)+1e-12; P+=p; N+=[n]*4; i=4*k; T+=[[i,i+1,i+2],[i,i+2,i+3]]
    m=M(P,N,T); return m+m.flip()

def rrect(x0,z0,x1,z1,r): return smooth_poly([(x0,z0),(x1,z0),(x1,z1),(x0,z1)],r)
def symm(p): return unary_union([p,shapely.affinity.scale(p,-1,1,origin=(0,0))])
import shapely.affinity

# ------------------------------------------------------------------ wheels
def wheel(kit,node,pos,R,W,style,side):
    """side=+1 left. outer face points +y*side"""
    rr=R*.685; h=W/2
    tire=lathe([(rr*.97,-h*.80),(rr*1.02,-h*.92),(rr+(R-rr)*.35,-h*1.03),(rr+(R-rr)*.72,-h*1.0),(R*.975,-h*.86),(R*.995,-h*.70),(R,-h*.40),(R,0),(R,h*.40),(R*.995,h*.70),(R*.975,h*.86),(rr+(R-rr)*.72,h*1.0),(rr+(R-rr)*.35,h*1.03),(rr*1.02,h*.92),(rr*.97,h*.80)],56,deg=60)
    for a in(-.62,-.21,.21,.62): kit.add('gap',lathe([(R*1.0008,h*a-.006),(R*1.0008,h*a+.006)],56).moved(0),node) if False else None
    # tread blocks: dark grooves as raised ribs
    parts=[('rubber',tire)]
    for a in(-.55,-.18,.18,.55): parts.append(('rubber',lathe([(R*.997,h*(a-.15)),(R*1.008,h*(a-.13)),(R*1.008,h*(a+.13)),(R*.997,h*(a+.15))],56,deg=20)))
    barrel=lathe([(rr,h*.86),(rr*.985,h*.80),(rr*.95,h*.70),(rr*.90,h*.30),(rr*.88,-h*.5),(rr*.97,-h*.85)],48)
    lip=lathe([(rr*1.0,h*.80),(rr*1.01,h*.90),(rr*.985,h*.93),(rr*.955,h*.86),(rr*.94,h*.74)],48,deg=50)
    parts+= [('rim',lip),('rim_dark' if style!='steel' else 'rim',barrel)]
    f=lambda a,b:(a*math.cos(b),a*math.sin(b))
    disc=Point(0,0).buffer(rr*.95,quad_segs=dq(16))
    if style=='steel':
        holes=[Point(*f(rr*.74,t)).buffer(rr*.085,quad_segs=3) for t in np.linspace(0,2*math.pi,10,endpoint=False)]
        face=disc.difference(unary_union(holes)); warp=lambda x,z:-(.045*(1-min(1,math.hypot(x,z)/(rr*.62))**2)*-1)-.012-.03*max(0,math.hypot(x,z)/rr-.62)
        parts.append(('rim',extrude(face,.014,.004,1,warp).xf(Matrix.Translation((0,h*.55,0)))))
        cap=lathe([(0,.052),(rr*.17,.050),(rr*.235,.040),(rr*.26,.0)],32,deg=40); parts.append(('chrome',cap.xf(Matrix.Translation((0,h*.55+.03,0)))))
        nutr=rr*.34
    else:
        n={'five':5,'ten':10,'multi':14,'truck':8}[style]; keep=[Point(0,0).buffer(rr*.25),disc.difference(Point(0,0).buffer(rr*.90))]
        for i in range(n):
            t=2*math.pi*i/n+math.pi/2; wi={'five':.17,'ten':.075,'multi':.05,'truck':.12}[style]*rr; wo=wi*{'five':1.25,'ten':1.1,'multi':1.0,'truck':1.3}[style]
            d=.0 if style!='ten' else (.10 if i%2 else -.10)
            a,b=np.array(f(1,t)),np.array(f(1,t+math.pi/2)); a2=np.array(f(1,t+d)); b2=np.array(f(1,t+d+math.pi/2))
            keep.append(Polygon([a*rr*.15+b*wi,a*rr*.15-b*wi,a2*rr*.93-b2*wo,a2*rr*.93+b2*wo]))
        face=unary_union(keep).buffer(-.006).buffer(.012).buffer(-.006); depth=.05*rr/.26
        parts.append(('rim',extrude(face,.034,.006,2,lambda x,z:-depth*(1-(math.hypot(x,z)/rr)**1.6)).xf(Matrix.Translation((0,h*.72,0)))))
        cap=lathe([(0,.012),(rr*.10,.011),(rr*.125,.004),(rr*.13,-.01)],24); parts.append(('rim_dark',cap.xf(Matrix.Translation((0,h*.72+.018-depth,0))))); nutr=rr*.185
        for i in range(5):
            t=2*math.pi*(i+.5)/5; parts.append(('chrome',cyl(.0105,.02,(nutr*math.cos(t),h*.72+.014-depth,nutr*math.sin(t)),'Y',6)))
    if style=='steel':
        for i in range(5):
            t=2*math.pi*(i+.5)/5; parts.append(('chrome',cyl(.011,.022,(nutr*math.cos(t),h*.55+.035,nutr*math.sin(t)),'Y',6)))
    parts.append(('disc',lathe([(rr*.30,h*.18),(rr*.78,h*.18),(rr*.78,h*.10),(rr*.30,h*.10)],40)))
    parts.append(('inner',lathe([(0,h*.25),(rr*.33,h*.24),(rr*.33,-h*.2)],24)))
    for m,g in parts: kit.add(m,(g if side>0 else g.mirror()).xf(Matrix.Translation(pos)),node)
    kit.pivot(node,pos)

# ------------------------------------------------------------------ assembly
def assemble(sp):
    k=Kit(); full=cage(sp); lo=full.V.min(0); hi=full.V.max(0)
    Lx,Ly,H=sp['size']; s=np.array([Lx/(hi[0]-lo[0]),Ly/(hi[1]-lo[1]),1.]); c=(hi+lo)/2
    V=(full.V-[c[0],0,0])*s+[sp.get('cx',0),0,0]; z0=sp['zmin']; V[:,2]=z0+(V[:,2]-lo[2])*(H-z0)/(hi[2]-lo[2]); full=M(V,full.N,full.T,full.tag)
    nr=np.cross(V[full.T[:,1]]-V[full.T[:,0]],V[full.T[:,2]]-V[full.T[:,0]])
    if (nr*full.N[full.T[:,0]]).sum()<0: full=M(full.V,-full.N if False else full.N,full.T[:,::-1],full.tag)
    L,Rr=full,None
    cy=full.V[full.T].mean(1)[:,1]; left=full.sub(cy>0)     # model left half, mirror it
    wf,wr,wz,wR=sp['axles']
    ty=sampler(left,'side',(left.tag==0)|(left.tag==1))
    fx=sampler(full,'front',full.tag==2); rx=sampler(full,'front',full.tag==3)
    body=left; rest=EMPTY()
    def side_mask(m,cab=True): 
        n=m.N[m.T].mean(1); return (np.abs(n[:,1])>.22)&((m.tag==0)|(m.tag==1))
    def frt(m): return (m.tag==2)|((m.tag==0)&(m.V[m.T].mean(1)[:,0]>sp['fwrap'])) if True else None
    def rear(m): return (m.tag==3)|((m.tag==0)&(m.V[m.T].mean(1)[:,0]<sp['rwrap']))
    parts={}   # left half parts: material -> mesh
    def put(mat,m): parts[mat]=parts[mat]+m if mat in parts else m
    # wheel arches
    ar=sp.get('arch',.06)
    for x in(wf,wr):
        poly=unary_union([Point(x,wz).buffer(wR+ar,quad_segs=dq(20)),box(x-wR-ar,-.2,x+wR+ar,wz)]) if not sp.get('flatarch') else smooth_poly([(x-wR-ar,-.2),(x-wR-ar,wz+.10),(x-wR*.55,wz+wR+ar),(x+wR*.55,wz+wR+ar),(x+wR+ar,wz+.10),(x+wR+ar,-.2)],.10)
        _,body=cut(body,poly,'side',side_mask(body))
        t=np.linspace(-.35,math.pi+.35,44); r=wR+ar; ring=[]
        px=x+r*np.cos(t); pz=wz+r*np.sin(t); yy=ty(px,pz); ok=~np.isnan(yy)&(pz>sp['zmin']+.03); px,pz,yy=px[ok],pz[ok],yy[ok]
        P=np.stack([px,yy,pz],1); n=len(P); out=np.stack([np.cos(t[ok]),np.zeros(n),np.sin(t[ok])],1)
        if not sp.get('flatarch'):
            prof=[(0,0.004,1),(-.004,-.012,1),(0,-.05,0),(.03,-.13,0),(.03,-.42,0)]  # (radial, lateral)
            rows=[P+out*a+np.array([0,b,0]) for a,b,_ in prof]; VV=np.vstack(rows); T=[]
            for a in range(len(prof)-1):
                for i in range(n-1): q=(a*n+i,a*n+i+1,(a+1)*n+i+1,(a+1)*n+i); T+=[[q[0],q[1],q[2]],[q[0],q[2],q[3]]]
            g=M(VV,np.vstack([-out]*len(prof)),T); put('inner',g+g.flip())
        put('inner',cyl(wR+ar+.03,.02,(x,yy.min()-.42 if n else .5,wz),'Y',28))
    # cladding / lower trim
    if sp.get('clad'):
        cp=unary_union([box(-9,-1,9,sp['clad'])]+[Point(x,wz).buffer(wR+ar+sp.get('cladr',.055),quad_segs=dq(20)) for x in(wf,wr)])
        a,body=cut(body,cp,'side',side_mask(body)|(body.V[body.T].mean(1)[:,2]<sp['clad'])&False); put('trim',a.moved(.007)+skirt(a.moved(.007),(0,-.012,0)))
        lowf=box(-3,-1,3,sp['clad']); a,body=cut(body,lowf,'front',(body.tag==2)|(body.tag==3)); put('trim',a.moved(.005))
    # glazing
    seal=[]
    for w in sp['windows']:
        seal.append(w)
    dl=unary_union(seal).buffer(.022,join_style=1); dl=unary_union([dl]+sp.get('pillars',[]))
    a,body=cut(body,dl,'side',side_mask(body))
    for w in seal:
        g,a=cut(a,w,'side'); put('glass_side' if w is not seal[0] or not sp.get('tint') else 'glass',g.moved(-.006)); put('gloss',skirt(g,(0,-.03,0)))
    put('gloss',a.moved(.0015))
    for key,rng in(('wind',sp['windx']),('back',sp['backx'])):
        if key not in sp: continue
        p=sp[key]; cx=body.V[body.T].mean(1)[:,0]; mk=(body.tag==1)&(cx>rng[0])&(cx<rng[1])
        a,body=cut(body,p.buffer(.02),'front',mk); g,a=cut(a,p,'front'); put('glass' if key=='wind' else 'glass_side',g.moved(-.005)); fr=g
        if sp.get('frit',True):
            inner=p.buffer(-.035); _,fb=cut(g,inner,'front'); put('gloss',fb.moved(-.004))
        put('gloss',a)
    # lamps and openings
    for o in sp['openings']:
        mat,poly,where,depth=o['mat'],o['poly'],o['at'],o.get('depth',0)
        mk={'front':frt,'rear':rear,'side':side_mask}[where](body)
        a,body=cut(body,poly,'front' if where!='side' else 'side',mk)
        if not len(a.T): continue
        d=np.array({'front':(-1,0,0),'rear':(1,0,0),'side':(0,-1,0)}[where])*depth
        if o['kind']=='lamp':
            put('lens' if mat=='head' else mat+'_lens',a.moved(.001)); put('lamp_in',a.moved(0,d)+skirt(a,d)); 
            for (pp,mm,dd) in o.get('inner',[]):
                b,_=cut(a,pp,'front' if where!='side' else 'side'); off=np.array({'front':(-1,0,0),'rear':(1,0,0),'side':(0,-1,0)}[where])*dd; put(mm,b.moved(0,off)+skirt(b.moved(0,off),off*.4))
        elif o['kind']=='hole':
            put(o.get('back','inner'),a.moved(0,d)); put(o.get('wall','trim'),skirt(a,d))
            for (pp,mm,dd) in o.get('inner',[]):
                b,_=cut(a,pp,'front'); off=np.array({'front':(-1,0,0),'rear':(1,0,0)}[where])*dd; put(mm,b.moved(0,off)+skirt(b.moved(0,off),off*.6+np.array({'front':(-.012,0,0),'rear':(.012,0,0)}[where])))
        else: put(mat,a.moved(depth))
    # panel gaps
    for line,where in sp['gaps']:
        g=LineString(line).buffer(.0032,cap_style=1); ms={'side':lambda m:side_mask(m),'top':lambda m:(m.tag==1)|(m.tag==2),'rear':lambda m:(m.tag==3)|((m.tag==1)&(m.V[m.T].mean(1)[:,0]<sp['backx'][1])),'front':lambda m:m.tag==2}[where]
        pj={'side':'side','top':'top','rear':'front','front':'front'}[where]
        for mt in ('BODY','gloss','trim'):
            src=body if mt=='BODY' else parts.get(mt)
            if src is None: continue
            a,b=cut(src,g,pj,ms(src)); 
            if mt=='BODY': body=b
            else: parts[mt]=b
            put('gap',a)
    # two-tone paint
    for poly,mat,where in sp.get('paintzones',[]):
        a,body=cut(body,poly,where,side_mask(body) if where=='side' else (body.tag==1)|(body.tag==2)); put(mat,a)
    a=body.sub(body.tag==0); put(sp.get('sidepaint','paint'),a); put('paint',body.sub(body.tag!=0))
    for mat,m in parts.items(): k.add(mat,m); k.add(mat,m.mirror())
    k.left=left; k.ty=ty; k.fx=fx; k.rx=rx
    for nm,x in(('F',wf),('R',wr)):
        for sd,sn in((1,'L'),(-1,'R')): wheel(k,f'Wheel_{nm}{sn}',(x,sd*(sp['track']),wz),wR,sp['tw'],sp['rim'],sd)
    # underbody
    k.add('inner',rbox((Lx*.90,Ly*.70,.16),(0,0,sp['zmin']+.05),.05))
    return k

def mirror_part(k,x,y,z,s=1.,node=None):
    for sd in(1,-1):
        nd=node if node and sd>0 else 'Body'
        h=rbox((.13*s,.235*s,.165*s),(0,0,0),.055*s,4,taper=(.8,.92)); 
        h=h.xf(Matrix.Translation((x,y+.15*s,z+.02))@Matrix.Rotation(math.radians(-10),4,'Z')); g=rbox((.01,.20*s,.13*s),(x-.064*s,y+.147*s,z+.02),.004,1,rot=(0,0,math.radians(-10)))
        arm=rbox((.07,.12,.035),(x+.005,y+.02,z-.055),.014,2)
        for mt,m in(('paint',h),('mirror',g),('trim',arm)): k.add(mt,m if sd>0 else m.mirror(),nd)
def handle(k,x,z,ty,node=None):
    y=float(ty(x,z)); 
    for sd in(1,-1):
        m=rbox((.20,.020,.030),(x,y+.030,z),.009,3)+rbox((.03,.035,.024),(x+.085,y+.014,z),.006,1)+rbox((.03,.035,.024),(x-.085,y+.014,z),.006,1); d=rbox((.15,.004,.055),(x,y+.0005,z),.0015,1)
        nd=node if node and sd>0 else 'Body'; k.add('handle',m if sd>0 else m.mirror(),nd); k.add('gap',d if sd>0 else d.mirror(),nd)
def seat(k,x,y,z,mat='fabric',w=.50,back=.62):
    k.add(mat,rbox((.50,w,.15),(x,y,z),.055,3,rot=(0,math.radians(-7),0))); k.add(mat,rbox((.14,w,back),(x-.27,y,z+.34),.055,3,rot=(0,math.radians(-15),0)))
    k.add(mat,rbox((.10,w*.16,back*.92),(x-.225,y+w*.42,z+.33),.04,2,rot=(0,math.radians(-15),0))); k.add(mat,rbox((.10,w*.16,back*.92),(x-.225,y-w*.42,z+.33),.04,2,rot=(0,math.radians(-15),0)))
    k.add(mat,rbox((.10,.27,.18),(x-.40,y,z+.76),.045,3,rot=(0,math.radians(-10),0))); k.add('trim',rbox((.44,w*.8,.16),(x,y,z-.14),.02,1))
def steering(k,x,y,z,tilt=24):
    c=Vector((x,y,z)); R=Matrix.Translation(c)@Matrix.Rotation(math.radians(-tilt),4,'Y'); t=np.linspace(0,2*math.pi,36,endpoint=False)
    rim=tube([(0,.185*math.cos(a),.185*math.sin(a)) for a in t],.0155,8,True); hub=rbox((.05,.15,.11),(.02,0,0),.022,3)
    sp=rbox((.018,.17,.032),(.012,.10,0),.006,1)+rbox((.018,.17,.032),(.012,-.10,0),.006,1)+rbox((.018,.04,.15),(.012,0,-.10),.006,1)
    for m in(rim,hub,sp): k.add('dash',m.xf(R),'Steering')
    k.pivot('Steering',c); k.add('trim',cyl(.03,.30,(x+.16,y,z-.07),'X',12).xf(Matrix.Identity(4)))
def interior(k,x0,zb,w,belt,rows,front,roof,hl,driver_y=.38):
    """x0: windshield base x; zb: floor z; front: front seat x"""
    k.add('carpet',rbox((x0-rows[-1]+.9,w*1.84,.03),((x0+rows[-1]-.7)/2+.1,0,zb),.005,1))
    k.add('dash',rbox((.44,w*1.78,.23),(x0-.10,0,belt-.13),.085,4)); k.add('dash',rbox((.26,w*1.74,.36),(x0-.02,0,belt-.36),.06,3))
    k.add('dash',rbox((.17,.40,.085),(x0-.26,driver_y,belt+.012),.035,3)); k.add('gauges',M([(x0-.342,driver_y+.15,belt-.105),(x0-.342,driver_y-.15,belt-.105),(x0-.322,driver_y-.15,belt+.005),(x0-.322,driver_y+.15,belt+.005)],[(-1,0,.1)]*4,[[0,1,2],[0,2,3]]))
    k.add('dash',rbox((.03,.29,.19),(x0-.315,0,belt-.045),.012,2,rot=(0,math.radians(-8),0))); k.add('screen',M([(x0-.334,.13,belt-.125),(x0-.334,-.13,belt-.125),(x0-.318,-.13,belt+.032),(x0-.318,.13,belt+.032)],[(-1,0,.1)]*4,[[0,1,2],[0,2,3]]))
    for y in(.62*w/.9,-.62*w/.9,.20,-.20): k.add('trim',rbox((.012,.12,.05),(x0-.322,y*1.05,belt-.15 if abs(y)<.3 else belt-.07),.005,1))
    k.add('dash',rbox((.95,.24,.28),(front+.05,0,zb+.16),.05,3)); steering(k,x0-.46,driver_y,belt-.02)
    for y in(driver_y,-driver_y): seat(k,front,y,zb+.30)
    for r in rows[1:]:
        k.add('fabric',rbox((.48,w*1.5,.16),(r,0,zb+.27),.055,3)); k.add('fabric',rbox((.15,w*1.5,.60),(r-.27,0,zb+.56),.055,3,rot=(0,math.radians(-14),0)))
    k.add('headliner',rbox((hl[0]-hl[1],w*1.22,.02),((hl[0]+hl[1])/2,0,roof),.005,1))
    k.add('mirror',rbox((.008,.20,.06),(hl[0]+.06,0,roof-.10),.003,1)); k.add('trim',rbox((.03,.215,.072),(hl[0]+.078,0,roof-.10),.014,2))

def split_door(k,poly,hinge,node='Door_FL'):
    """move everything of the left side inside the door outline to its own node"""
    for mat in list(k.n['Body']):
        m=k.n['Body'][mat]
        if mat in('dash','fabric','carpet','headliner','gauges','screen','inner','mirror','disc') : continue
        cen=m.V[m.T].mean(1); mk=(cen[:,1]>.60); a,b=cut(m,poly,'side',mk)
        if len(a.T): k.n['Body'][mat]=b; k.add(mat,a,node)
    k.pivot(node,hinge)
def door_card(k,poly,ty,node):
    """inner trim panel for a door outline"""
    g=Polygon(poly).buffer(-.03); 
    for sd in(1,-1):
        m=extrude(g,.03,.008,1,None); ys=.0
        V=m.V.copy(); yy=ty(V[:,0],np.clip(V[:,2],.3,9)); yy=np.where(np.isnan(yy),.85,yy); V[:,1]+=yy-.075; m=M(V,m.N,m.T)
        arm=rbox((.52,.07,.05),(float(np.mean([p[0] for p in poly])),float(ty(0.2,.9))-.12,.90),.02,2)
        for mt,a in(('dash',m),('fabric',arm)): k.add(mt,a if sd>0 else a.mirror(),node if sd>0 and node else 'Body')

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'car_designs.py')).read())

def uvs(mat,m,node):
    V,N=m.V,m.N; u=np.zeros((len(V),2))
    if mat=='livery':
        l=V[:,1]>0; u[:,0]=np.where(l,(2.6-V[:,0])/5.2,(V[:,0]+2.6)/5.2); u[:,1]=np.where(l,.5,0)+np.clip((V[:,2]-.1)/1.3,0,1)*.5; return u
    if mat in('gauges','screen','plate'):
        y=V[:,1]; z=V[:,2]
        for c in np.unique(np.round(V[:,0]>0)):
            i=(V[:,0]>0)==bool(c); s=-1 if (mat!='plate' or not c) else 1
            yy=y[i]*s; zz=z[i]; u[i,0]=(yy-yy.min())/max(1e-6,np.ptp(yy)); u[i,1]=(zz-zz.min())/max(1e-6,np.ptp(zz))
        return u
    a=np.abs(N); k=a.argmax(1); u[:]=np.where((k==0)[:,None],V[:,[1,2]],np.where((k==1)[:,None],V[:,[0,2]],V[:,[0,1]])); return u

PREV={'paint':((.012,.013,.016),.25,0,1),'livery':((.75,.76,.77),.25,0,1),'trim':((.018,.018,.019),.55,0,0),'gloss':((.008,.008,.009),.08,0,0),'glass':((.55,.6,.6),.02,0,0),'glass_side':((.12,.13,.14),.02,0,0),'lens':((.95,.95,.95),.02,0,0),'chrome':((.8,.8,.8),.08,1,0),'lamp_in':((.35,.35,.36),.2,.9,0),'rubber':((.02,.02,.02),.85,0,0),'rim':((.04,.04,.045),.4,.6,0),'rim_dark':((.05,.05,.05),.5,.5,0),'disc':((.45,.44,.43),.3,1,0),'gap':((.004,.004,.004),.9,0,0),'inner':((.01,.01,.01),.9,0,0),'handle':((.02,.02,.022),.25,0,1),'mirror':((.9,.9,.9),.02,1,0),
 'tail_lens':((.5,.01,.01),.05,0,0),'tail':((.9,.03,.02),.3,0,0),'led':((1,1,1),.2,0,0),'turn':((.9,.35,.02),.3,0,0),'rev':((.9,.9,.9),.3,0,0),'dash':((.03,.03,.032),.7,0,0),'fabric':((.035,.036,.04),.95,0,0),'carpet':((.02,.02,.022),1,0,0),'headliner':((.35,.34,.33),1,0,0),'gauges':((.02,.05,.1),.3,0,0),'screen':((.02,.06,.12),.3,0,0),'bar_red':((.9,.02,.02),.1,0,0),'bar_blue':((.02,.05,.9),.1,0,0),'bar_clear':((.7,.7,.7),.1,0,0),'plate':((.8,.82,.85),.4,0,0),'led_main':((1,1,1),.05,0,0),'taxi_sign':((.95,.85,.5),.4,0,0),'box':((.7,.7,.7),.5,0,0)}
def preview(out,sc,civ,views):
    for mt in bpy.data.materials:
        nm=mt.name; c,r,me,cc=PREV.get(nm,((1,0,1),.5,0,0))
        if civ and nm in('paint',): c=(.18,.20,.23)
        mt.use_nodes=True; b=mt.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=r; b.inputs['Metallic'].default_value=me
        if cc: b.inputs['Coat Weight'].default_value=1; b.inputs['Coat Roughness'].default_value=.03
        if nm in('glass','glass_side','lens','tail_lens'): b.inputs['Alpha'].default_value={'glass':.22,'glass_side':.6,'lens':.12,'tail_lens':.6}[nm]
    w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; nt=w.node_tree; bg=nt.nodes['Background']; gr=nt.nodes.new('ShaderNodeTexGradient'); mp=nt.nodes.new('ShaderNodeMapping'); tc=nt.nodes.new('ShaderNodeTexCoord'); mp.inputs['Rotation'].default_value=(0,math.pi/2,0); mp.inputs['Location'].default_value=(0.5,0,0); mp.inputs['Scale'].default_value=(.5,.5,.5)
    rp=nt.nodes.new('ShaderNodeValToRGB'); e=rp.color_ramp.elements; e[0].position=.40; e[0].color=(.10,.09,.08,1); e[1].position=.52; e[1].color=(.95,.85,.75,1); x=e.new(.7); x.color=(.35,.5,.8,1)
    nt.links.new(tc.outputs['Generated'],mp.inputs[0]); nt.links.new(mp.outputs[0],gr.inputs[0]); nt.links.new(gr.outputs[0],rp.inputs[0]); nt.links.new(rp.outputs[0],bg.inputs[0]); bg.inputs[1].default_value=.7
    sn=bpy.data.lights.new('s','SUN'); sn.energy=3; sn.angle=.02; so=bpy.data.objects.new('s',sn); so.rotation_euler=(.9,.2,.8); bpy.context.collection.objects.link(so)
    bpy.ops.mesh.primitive_plane_add(size=60); gp=bpy.context.object; gm=bpy.data.materials.new('g'); gm.use_nodes=True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.12,.12,.12,1); gp.data.materials.append(gm)
    cam=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',cam); bpy.context.collection.objects.link(co); sc.camera=co
    sc.render.engine='CYCLES'; sc.cycles.samples=20; sc.cycles.use_denoising=True; sc.render.resolution_x=760; sc.render.resolution_y=430; sc.view_settings.view_transform='AgX'; sc.cycles.max_bounces=6
    from PIL import Image
    fs=[]
    for i,(p,t,l) in enumerate(views):
        co.location=p; co.rotation_euler=(Vector(t)-Vector(p)).to_track_quat('-Z','Y').to_euler(); cam.lens=l; sc.render.filepath=f'{out}_{i}.png'; bpy.ops.render.render(write_still=True); fs.append(sc.render.filepath)
    W=Image.new('RGB',(1520,430*((len(fs)+1)//2)))
    for i,f in enumerate(fs): W.paste(Image.open(f).convert('RGB'),((i%2)*760,(i//2)*430)); os.remove(f)
    W.save(out)
VIEWS=[((5.2,3.6,1.5),(0.2,0,.78),45),((0,9.5,1.0),(0,0,.82),60),((-5.2,3.4,1.9),(-.2,0,.8),45),((7.5,0.6,1.1),(0,0,.8),62)]
if __name__=='__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    out,name=sys.argv[1:3]; k=DESIGNS[name](); print(name,'tris',k.tris(),{n:sum(len(m.T) for m in d.values()) for n,d in k.n.items()})
    objs,mats=k.build(uvs)
    for o in objs:
        if 'Wheel' in o.name and len(o.data.polygons)>3600:
            bpy.context.view_layer.objects.active=o; d=o.modifiers.new('d','DECIMATE'); d.ratio=(5200 if HERO else 3000)/len(o.data.polygons); bpy.ops.object.modifier_apply(modifier='d')
    for o in bpy.data.objects: o.select_set(o in objs)
    bpy.ops.export_scene.gltf(filepath=f'{out}/{name}.glb',use_selection=True,export_format='GLB',export_yup=True,export_animations=False,export_materials='EXPORT')
    print('size',os.path.getsize(f'{out}/{name}.glb'))
    if not HERO:
        keep=[]
        for o in objs:
            if o.name=='Steering': continue
            bpy.context.view_layer.objects.active=o; o2=o.copy(); o2.data=o.data.copy(); bpy.context.collection.objects.link(o2); o2.name=o.name+'_L'; bpy.context.view_layer.objects.active=o2
            drop=('dash','carpet','headliner','gauges','screen','mirror','disc','handle','lamp_in','mdt')
            import bmesh as _b; bm=_b.new(); bm.from_mesh(o2.data); nm=[m.name for m in o2.data.materials]
            _b.ops.delete(bm,geom=[f for f in bm.faces if nm[f.material_index] in drop],context='FACES'); _b.ops.remove_doubles(bm,verts=bm.verts,dist=.004); bm.to_mesh(o2.data); bm.free()
            d=o2.modifiers.new('d','DECIMATE'); d.ratio=.22 if 'Wheel' in o.name else .24; bpy.ops.object.modifier_apply(modifier='d'); keep.append(o2)
        for o in bpy.data.objects: o.select_set(o in keep)
        print('lod tris',sum(len(o.data.polygons) for o in keep))
        bpy.ops.export_scene.gltf(filepath=f'{out}/{name}_lod.glb',use_selection=True,export_format='GLB',export_yup=True,export_animations=False)
        for o in keep: bpy.data.objects.remove(o)
    if len(sys.argv)>3:
        v=VIEWS if len(sys.argv)<5 else [eval(a) for a in sys.argv[4:]]
        preview(sys.argv[3],bpy.context.scene,name!='police',v)
