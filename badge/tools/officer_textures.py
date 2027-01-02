"""Repaint the MIT-licensed Rocketbox security guard as a Westbridge PD patrol officer.
usage: officer_textures.py <rocketbox_root> <out_dir>"""
import sys, math, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
root, out = sys.argv[1], sys.argv[2]
base = f'{root}/Assets/Avatars/Professions/Security_Male_01/Textures/m171_'
K = 2048/800
def font(sz, bold=True):
    return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', sz)
img = Image.open(base+'body_color.tga').convert('RGB')
a = np.asarray(img).astype(np.float32)/255
lum = a@np.array([.3,.59,.11],np.float32)
sat = a.max(2)-a.min(2)
# region masks in the atlas (800px reference)
m = Image.new('L',(2048,2048)); d = ImageDraw.Draw(m)
def rect(x0,y0,x1,y1,v=255): d.rectangle([x0*K,y0*K,x1*K,y1*K],fill=v)
rect(262,0,545,632); rect(0,350,262,690); rect(545,350,800,690)
shirt = np.asarray(m.filter(ImageFilter.GaussianBlur(2))).astype(np.float32)/255
shirt *= np.clip((.13-sat)/.05,0,1)   # everything but skin
navy = np.array([.105,.140,.235],np.float32)
det = np.clip(lum/.37,0,2.2)[...,None]
sh = navy*det**1.12
res = a*(1-shirt[...,None]) + sh*shirt[...,None]
# trousers and ties: dark fabric goes to midnight navy
dark = ((1-shirt)*np.clip((.20-lum)/.05,0,1)*np.clip((.10-sat)/.04,0,1))[...,None]
res = res*(1-dark) + (lum[...,None]*np.array([.80,.92,1.28],np.float32)*1.12)*dark
im = Image.fromarray((np.clip(res,0,1)*255).astype(np.uint8))
S=4
def shield(w,h,main,edge,draw_cb=None):
    L=Image.new('RGBA',(w*S,h*S),(0,0,0,0)); dd=ImageDraw.Draw(L)
    def pts(k):
        W,H=w*S,h*S; cx=W/2; p=[]
        for t in np.linspace(0,1,40):
            y=H*(.06+.90*t); half=(.44 if t<.45 else .44*math.sqrt(max(0,1-((t-.45)/.55)**2)))*W
            if t<.08: half*=.80+.20*t/.08
            p.append((half*k,(y-H/2)*k+H/2))
        return [(cx+x,y) for x,y in p]+[(cx-x,y) for x,y in reversed(p)]
    dd.polygon(pts(1),fill=edge); dd.polygon(pts(.88),fill=main)
    if draw_cb: draw_cb(dd,w*S,h*S)
    return L.resize((w,h),Image.LANCZOS)
def star(dd,cx,cy,r,fill,n=5,r2=.42):
    p=[]
    for i in range(n*2):
        q=-math.pi/2+i*math.pi/n; rr=r if i%2==0 else r*r2
        p.append((cx+rr*math.cos(q),cy+rr*math.sin(q)))
    dd.polygon(p,fill=fill)
def patch_art(dd,W,H):
    g=(214,172,74,255)
    for txt,y,fs in (('WESTBRIDGE',.175,.096),('POLICE',.30,.155)):
        f=font(int(W*fs)); tw=dd.textlength(txt,font=f); dd.text((W/2-tw/2,H*y-W*fs*.55),txt,font=f,fill=g)
    # skyline + bridge emblem
    for i,hh in enumerate((.10,.17,.13,.22,.15,.19,.11)):
        x=W*(.26+.07*i); dd.rectangle([x,H*(.66-hh),x+W*.05,H*.66],fill=(120,142,178,255))
    dd.rectangle([W*.18,H*.66,W*.82,H*.685],fill=g)
    dd.arc([W*.16,H*.40,W*.84,H*.92],20,160,fill=g,width=int(W*.016))
    star(dd,W/2,H*.80,W*.075,g)
patch=shield(118,140,(16,26,54,255),(214,172,74,255),patch_art)
# cover original round patches with surrounding cloth then apply ours
for cx,cy in ((123,418),(687,418)):
    x,y=int(cx*K),int(cy*K)
    src=im.crop((x-64,y+66,x+64,y+194)).filter(ImageFilter.GaussianBlur(1))
    mk=Image.new('L',(128,128)); ImageDraw.Draw(mk).ellipse([4,4,124,124],fill=255)
    im.paste(src,(x-64,y-64),mk.filter(ImageFilter.GaussianBlur(3)))
    im.paste(patch,(x-59,y-62),patch)
def badge_art(dd,W,H):
    dk=(92,62,14,255); lt=(250,226,150,255)
    dd.ellipse([W*.24,H*.30,W*.76,H*.70],outline=dk,width=int(W*.03))
    star(dd,W/2,H*.50,W*.20,lt); star(dd,W/2,H*.50,W*.08,dk)
    for txt,y in (('POLICE',.19),('4107',.80)):
        f=font(int(W*.155)); tw=dd.textlength(txt,font=f); dd.text((W/2-tw/2,H*y-W*.09),txt,font=f,fill=dk)
bad=shield(62,76,(214,168,66,255),(255,226,140,255),badge_art)
# remove SECURITY tag
x0,y0=int(428*K),int(360*K); cl=im.crop((x0,y0-36,x0+104,y0-4)); im.paste(cl.resize((104,40)),(x0,y0))
im.paste(bad,(int(447*K)-31,int(352*K)-40),bad)
np_=Image.new('RGBA',(92*S,20*S),(206,166,80,255)); dd=ImageDraw.Draw(np_)
dd.rectangle([0,0,92*S-1,20*S-1],outline=(120,88,30,255),width=S)
f=font(13*S); t='M. CARTER'; dd.text((46*S-dd.textlength(t,font=f)/2,2*S),t,font=f,fill=(40,28,10,255))
np_=np_.resize((92,20),Image.LANCZOS); im.paste(np_,(int(349*K)-46,int(368*K)-10),np_)
im.save(out+'/officer_body.png')
hd=Image.open(base+'head_color.tga').convert('RGB'); hd.save(out+'/officer_head.png')
