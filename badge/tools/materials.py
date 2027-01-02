"""Tileable PBR surfaces. usage: materials.py <out_dir> <name...>
<name>.webp = albedo (sRGB); <name>_nr.jpg = normal.xy in RG, roughness in B"""
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd
out=sys.argv[1]; N=1024
def rng(s): return np.random.default_rng(s)
def noise(beta,seed,n=N,lo=0,hi=1e9,ax=(1,1)):
    f=np.fft.fft2(rng(seed).standard_normal((n,n))); ky=np.fft.fftfreq(n)*n; kx=ky; k=np.hypot(ky[:,None]*ax[0],kx[None]*ax[1]); k[0,0]=1
    a=k**(-beta/2); a[(k<lo)|(k>hi)]=0; a[0,0]=0; r=np.fft.ifft2(f*a).real; return r/r.std()
def sm(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def normal(h,s):
    """h in metres per tile-pixel units already scaled; s strength"""
    gx=(np.roll(h,-1,1)-np.roll(h,1,1))*s; gy=(np.roll(h,-1,0)-np.roll(h,1,0))*s; n=np.stack([-gx,gy,np.ones_like(h)],2); return n/np.linalg.norm(n,axis=2,keepdims=True)
def save(name,alb,h=None,s=1,rough=None,q=88):
    a=np.clip(alb,0,1); Image.fromarray((a*255+.5).astype(np.uint8)).save(f'{out}/{name}.webp',quality=q,method=6)
    if h is not None:
        n=normal(h,s); r=np.broadcast_to(rough,h.shape); im=np.stack([n[...,0]*.5+.5,n[...,1]*.5+.5,np.clip(r,0,1)],2); Image.fromarray((im*255+.5).astype(np.uint8)).save(f'{out}/{name}_nr.jpg',quality=86,subsampling=0)
def voronoi(n_pts,seed,n=N):
    """tileable F1, F2, id via wrapped points"""
    from scipy.spatial import cKDTree
    p=rng(seed).random((n_pts,2)); P=np.vstack([p+[i,j] for i in(-1,0,1) for j in(-1,0,1)]); ids=np.tile(np.arange(n_pts),9); keep=(P>-.15).all(1)&(P<1.15).all(1); P=P[keep]; ids=ids[keep]
    g=(np.arange(n)+.5)/n; q=np.stack(np.meshgrid(g,g,indexing='ij'),-1).reshape(-1,2); d,i=cKDTree(P).query(q,k=2); return d[:,0].reshape(n,n),d[:,1].reshape(n,n),ids[i[:,0]].reshape(n,n)
def tint(l,c): return l[...,None]*np.array(c)

def asphalt():   # 3 m tile
    d1,d2,i=voronoi(26000,1); e=(d2-d1)*N; stone=sm(.4,2.2,e); tone=rng(2).random(26000)[i]; big=noise(2.4,3,hi=24)
    l=.285+.06*(tone-.5)*stone+.11*(tone>.93)*stone-.05*(1-stone)+.014*big+.012*noise(.3,4)
    l=np.clip(l,.12,.62); c=tint(l,(1.0,.985,.965)); hue=rng(5).random(26000)[i]; c[...,0]*=1+.05*(hue-.5); c[...,2]*=1-.06*(hue-.5)
    h=stone*(.55+.45*tone)*2.2+.25*noise(1,6,lo=30); save('asphalt',c,h,.30,.90-.10*stone*(tone>.6)+.015*big)
def sidewalk():  # 3 m tile, 2x2 slabs
    big=noise(2.2,11); fine=noise(.5,12); l=.60+.022*big+.022*fine; yy,xx=np.mgrid[0:N,0:N]; sl=(yy//(N//2))*2+(xx//(N//2)); l+=np.array([.018,-.02,-.006,.014])[sl]
    d=np.minimum(np.minimum(xx%(N//2),(N//2)-xx%(N//2)),np.minimum(yy%(N//2),(N//2)-yy%(N//2))); j=1-sm(1.5,4.5,d); trow=sm(4,7,d)*(1-sm(20,26,d))
    l+=.018*trow; l*=1-.50*j; dirt=sm(.2,1.8,noise(1.8,13,ax=(1,1))); l*=1-.10*dirt
    im=Image.new('L',(N,N),0); dr=ImageDraw.Draw(im); r=rng(14)
    for _ in range(46): x,y=r.random(2)*N; s=r.uniform(3,7); dr.ellipse([x-s,y-s*.8,x+s,y+s*.8],fill=int(r.uniform(90,200)))
    gum=np.asarray(im.filter(ImageFilter.GaussianBlur(1)))/255; l*=1-.38*gum; br=noise(.2,15,ax=(9,1)); h=fine*.5+br*.28*sm(20,26,d)-j*9; save('sidewalk',tint(l,(1,.975,.94)),h,.16,.86+.05*dirt-.1*gum)
def _brick(seed=21):
    C,R=12,36; yy,xx=np.mgrid[0:N,0:N]/N; row=np.floor(yy*R).astype(int); off=(row%2)*.5; cx=xx*C+off; col=np.floor(cx).astype(int)%C; fx=(cx%1); fy=(yy*R)%1
    wob=noise(1.6,seed,lo=20)*.012; bx=np.minimum(fx,1-fx)*.213+wob*.1; by=np.minimum(fy,1-fy)*.067+wob*.1; d=np.minimum(bx,by); m=sm(.0042,.0072,d); i=row*C+col; return m,i,d
def brick():     # 2.556 x 2.412 m tile
    m,i,d=_brick(); r=rng(22); K=36*12; t=r.random(K)[i]; t2=r.random(K)[i]; fine=noise(.8,23,lo=8); big=noise(2.2,24); f2=noise(.2,25)
    h=m*(3.2+.9*(t2-.5))+m*fine*.42+(1-m)*.3*fine; rough=.90-.06*m
    def col(cs,mort,name,var):
        c=np.array(cs); k=t*(len(c)-1); a=np.floor(k).astype(int); f=(k-a)[...,None]; b=c[a]*(1-f)+c[np.minimum(a+1,len(c)-1)]*f
        b=b*(1+var*(t2-.5)+.05*fine+.035*big)[...,None]; mo=np.array(mort)*(1+.06*f2+.05*big)[...,None]; save(name,mo*(1-m[...,None])+b*m[...,None],h if name=='brick_red' else None,.16,rough)
    col([(.43,.20,.145),(.50,.245,.17),(.40,.175,.135),(.55,.29,.20)],(.60,.565,.52),'brick_red',.22)
    col([(.27,.175,.14),(.34,.215,.165),(.22,.15,.125),(.38,.25,.19)],(.44,.41,.375),'brick_dark',.25)
    col([(.69,.59,.45),(.74,.645,.50),(.63,.53,.405),(.77,.68,.55)],(.70,.665,.60),'brick_buff',.15)
def limestone(): # 2.4 m tile; 3 courses .8 m high offset .. blocks 1.2 x .6
    yy,xx=np.mgrid[0:N,0:N]/N; R,C=4,2; row=np.floor(yy*R).astype(int); cx=xx*C+(row%2)*.5; col=np.floor(cx).astype(int)%C; fx=(cx%1)/C; fy=((yy*R)%1)/R; d=np.minimum(np.minimum(fx,1/C-fx),np.minimum(fy,1/R-fy))*2.4; m=sm(.0035,.010,d); i=row*C+col
    r=rng(31); t=r.random(8)[i]; big=noise(2.3,32); fine=noise(.7,33,lo=6); pit=sm(1.9,2.8,noise(.6,34,lo=40)); stre=noise(1.6,35,ax=(3,.35)); l=.74+.05*(t-.5)+.018*big+.018*fine+.012*stre; l*=1-.20*pit; l*=.60+.40*m
    c=tint(l,(1,.955,.875)); save('limestone',c,m*5+fine*.45-pit*1.2,.15,.80+.05*fine.clip(-1,1)*.4)
def concrete():  # 3 m tile, panel joints + tie holes
    big=noise(2.5,41); fine=noise(.6,42,lo=5); stre=noise(1.9,43,ax=(3,.3)); yy,xx=np.mgrid[0:N,0:N]; d=np.minimum(np.minimum(xx,N-xx),np.minimum(yy,N-yy)).astype(float); j=1-sm(2,5,d)
    hole=np.zeros((N,N)); 
    for cx in(.25,.75):
        for cy in(.25,.75): hole=np.maximum(hole,1-sm(5,7.5,np.hypot(xx-cx*N,yy-cy*N)))
    bub=sm(2.2,3.0,noise(.9,44,lo=30)); l=.56+.028*big+.014*fine+.028*stre; l*=1-.55*j; l*=1-.45*hole; l*=1-.25*bub; save('concrete',tint(l,(1,.985,.955)),fine*.25-j*8-hole*7-bub*1.5,.15,.78+.04*np.clip(big,-1,1))
def granite():   # 1.8 m tile, 3x3 pavers
    d1,d2,i=voronoi(42000,51); t=rng(52).random(42000)[i]; l=.40+.20*(t-.5)+.10*(t>.86)-.13*(t<.13)+.018*noise(2.2,53); yy,xx=np.mgrid[0:N,0:N]; p=N/3; dx=np.minimum(xx%p,p-xx%p); dy=np.minimum(yy%p,p-yy%p); d=np.minimum(dx,dy); j=1-sm(1.2,3.4,d); sl=(yy//p*3+xx//p).astype(int); l+=rng(54).uniform(-.03,.03,16)[sl]; l*=1-.55*j; c=tint(l,(1,.975,.955)); save('granite',c,-j*6+.25*noise(.6,55,lo=20),.14,.62+.12*t)
def grass():     # 3 m tile
    r=rng(61); im=Image.new('RGB',(N,N),(38,46,20)); d=ImageDraw.Draw(im)
    for k in range(30000):
        x,y=r.random(2)*N; a=r.uniform(0,2*np.pi); l=r.uniform(9,24); g=r.uniform(.45,1.05)*(.55+.45*k/30000); c=np.array([(88,112,44),(104,122,52),(74,100,38),(126,128,66)][r.integers(0,4)])*g
        for ox in(-N,0,N):
            for oy in(-N,0,N):
                X,Y=x+ox,y+oy
                if -30<X<N+30 and -30<Y<N+30: d.line([X,Y,X+np.cos(a)*l,Y+np.sin(a)*l],fill=tuple(int(v) for v in c),width=2)
    a=np.asarray(im)/255.; l=a.mean(2); big=noise(2.2,62)[...,None]; save('grass',a*(1+.06*big),nd.gaussian_filter(l,1,mode='wrap')*30,.22,.95)
def bark():
    a=noise(1.7,71,ax=(1.6,.25)); rid=np.abs(noise(1.9,72,ax=(1.5,.22),lo=3)); m=sm(.05,.55,rid); l=.34*m+.16+.035*a; save('bark',tint(l,(1,.90,.78)),m*7+a*.6,.20,.94)
def leaves():    # 2x2 cluster atlas, RGBA
    r=rng(81); S=2048; im=Image.new('RGBA',(S,S),(70,96,34,0)); d=ImageDraw.Draw(im)
    for q in range(4):
        ox,oy=(q%2)*S//2,(q//2)*S//2; c=S/4; L=[]
        stems=[(c,c*1.96,-np.pi/2+r.uniform(-.1,.1),c*1.5)]
        for s in range(9): t=.15+.085*s; stems.append((c+r.uniform(-.05,.05)*c,c*1.96-t*c*1.6,-np.pi/2+(1 if s%2 else -1)*r.uniform(.55,1.15),c*r.uniform(.5,.85)*(1.1-t*.5)))
        for x,y,a,l in stems:
            x2,y2=x+np.cos(a)*l,y+np.sin(a)*l; d.line([ox+x,oy+y,ox+x2,oy+y2],fill=(74,62,40,255),width=6)
            for u in np.linspace(.18,1.0,int(l/26)):
                for sd in(-1,1): L.append((x+(x2-x)*u,y+(y2-y)*u,a+sd*r.uniform(.5,1.2),r.uniform(62,96)))
        r.shuffle(L)
        for n,(x,y,a,l) in enumerate(L):
            g=.52+.62*n/len(L); col=np.array([(86,122,40),(100,134,46),(72,108,36),(124,140,52),(92,118,44)][r.integers(0,5)])*g*r.uniform(.88,1.12); w=l*.40; P=[]
            for s in(1,-1):
                for t in(np.linspace(0,1,9) if s>0 else np.linspace(1,0,9)): ww=w*np.sin(np.pi*t**.80)*(1-.25*t); P.append((ox+np.clip(x+np.cos(a)*l*t-np.sin(a)*ww*s,6,S/2-6),oy+np.clip(y+np.sin(a)*l*t+np.cos(a)*ww*s,6,S/2-6)))
            d.polygon(P,fill=(*[int(min(255,v)) for v in col],255)); d.line([ox+x,oy+y,ox+x+np.cos(a)*l*.9,oy+y+np.sin(a)*l*.9],fill=(*[int(min(255,v*1.28)) for v in col],255),width=2)
    im=im.resize((1024,1024),Image.LANCZOS); a=np.asarray(im).astype(float); al=a[...,3:]/255
    bg=np.asarray(im.filter(ImageFilter.GaussianBlur(12))).astype(float); wsum=bg[...,3:]/255+1e-3; fill=np.array([78,104,38.]); a[...,:3]=a[...,:3]*al+fill*(1-al); Image.fromarray(a.clip(0,255).astype(np.uint8),'RGBA').save(f'{out}/leaves.webp',quality=86,method=6)
def masks():     # R cracks, G grime streaks, B perlin-ish macro, tile 12 m
    r=rng(91); S=2048; im=Image.new('L',(S,S),0); d=ImageDraw.Draw(im)
    def crack(x,y,a,l,w,dep=0):
        for _ in range(int(l/9)):
            a+=r.normal(0,.28); x2,y2=x+np.cos(a)*9,y+np.sin(a)*9
            for ox in(-S,0,S):
                for oy in(-S,0,S): d.line([x+ox,y+oy,x2+ox,y2+oy],fill=int(r.uniform(150,255)),width=max(1,int(round(w*r.uniform(.6,1.3)))))
            x,y=x2%S,y2%S
            if dep<2 and r.random()<.035: crack(x,y,a+r.choice([-1,1])*r.uniform(.6,1.4),l*.45,w*.7,dep+1)
    for _ in range(11): crack(*(r.random(2)*S),r.choice([0,np.pi/2])+r.normal(0,.3),r.uniform(500,1500),r.uniform(1.5,3.2))
    cr=np.asarray(im.resize((N,N),Image.LANCZOS))/255.
    gr=sm(-.4,2.2,noise(1.7,92,ax=(2.4,.12)))*.75+.25*sm(-.5,2,noise(2,93)); ma=.5+.17*noise(2.0,94); Image.fromarray((np.stack([cr,gr,ma.clip(0,1)],2)*255).astype(np.uint8)).save(f'{out}/masks.webp',quality=90,method=6)
for n in sys.argv[2:]: globals()[n](); print(n)
