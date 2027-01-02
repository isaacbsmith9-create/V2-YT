"""WPD black-and-white livery + plates, screens. usage: livery.py <out_dir>"""
import sys, math, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
out=sys.argv[1]; S=2; W,H=2048*S,512*S
LB='/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'; LBI='/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf'
F=lambda s,p=LB: ImageFont.truetype(p,int(s*S))
GOLD=(206,164,72)
def seal(R):
    L=Image.new('RGBA',(R*2,R*2),(0,0,0,0)); d=ImageDraw.Draw(L)
    d.ellipse([0,0,2*R-1,2*R-1],fill=GOLD); d.ellipse([R*.06,R*.06,R*1.94,R*1.94],fill=(18,28,58)); d.ellipse([R*.34,R*.34,R*1.66,R*1.66],fill=GOLD); d.ellipse([R*.38,R*.38,R*1.62,R*1.62],fill=(235,232,222))
    f=ImageFont.truetype(LB,int(R*.21)); txt='CITY OF WESTBRIDGE  ·  POLICE  ·  '
    for i,c in enumerate(txt):
        a=-math.pi/2+2*math.pi*i/len(txt); g=Image.new('RGBA',(int(R*.4),int(R*.4)),(0,0,0,0)); ImageDraw.Draw(g).text((R*.2,R*.2),c,font=f,fill=(235,215,150),anchor='mm'); g=g.rotate(-math.degrees(a)-90,resample=Image.BICUBIC)
        L.alpha_composite(g,(int(R+R*.80*math.cos(a)-R*.2),int(R+R*.80*math.sin(a)-R*.2)))
    for i,h in enumerate((.18,.34,.26,.52,.40,.62,.44,.30,.20)):
        x=R*(.58+.095*i); d.rectangle([x,R*(1.18-h),x+R*.07,R*1.18],fill=(40,58,104))
    d.rectangle([R*.46,R*1.18,R*1.54,R*1.22],fill=(18,28,58)); d.arc([R*.5,R*.80,R*1.5,R*1.62],15,165,fill=(18,28,58),width=int(R*.035)); return L
def strip(left):
    """left: viewer sees the nose on the left"""
    im=Image.new('RGB',(W,H),(9,10,12)); d=ImageDraw.Draw(im); px=W/5.2
    X=lambda x:(2.6-x)*px if left else (x+2.6)*px
    Z=lambda z:H-(z-.1)/1.3*H
    doors=[(.93,1.42),(.915,.98),(.895,.63),(.895,.1),(-1.01,.1),(-1.03,.65),(-1.09,.79),(-1.25,.94),(-1.34,1.05),(-1.36,1.42)]
    d.polygon([(X(x),Z(z)) for x,z in doors],fill=(226,228,230))
    def text(s,x,z,f,fill,anchor='mm',sp=0,stretch=1.0):
        t=Image.new('RGBA',(int(d.textlength(s,font=f)+sp*S*len(s)+20*S),int(f.size*1.5)),(0,0,0,0)); td=ImageDraw.Draw(t); cx=10*S
        for ch in s: td.text((cx,t.height/2),ch,font=f,fill=fill,anchor='lm'); cx+=td.textlength(ch,font=f)+sp*S
        t=t.resize((int(t.width*stretch),t.height),Image.LANCZOS); im.paste(t,(int(X(x)-t.width/2),int(Z(z)-t.height/2)),t)
    text('POLICE',-.245,.845,F(116),(14,20,44),sp=8,stretch=1.10)
    d.rectangle([min(X(.885),X(-1.06)),Z(.665),max(X(.885),X(-1.06)),Z(.650)],fill=GOLD); d.rectangle([min(X(.885),X(-1.045)),Z(.640),max(X(.885),X(-1.045)),Z(.600)],fill=(18,32,78))
    text('HONOR   ·   SERVICE   ·   COMMUNITY',-.07,.545,F(20,LBI),(22,30,58),sp=1.5)
    text('CITY OF WESTBRIDGE',-.22,1.045,F(25),(18,28,58),sp=4)
    s=seal(int(46*S)); im.paste(s,(int(X(.69)-s.width/2),int(Z(.86)-s.height/2)),s)
    text('4107',-1.94,1.105,F(38),(226,228,230),sp=3); text('EMERGENCY  911',-1.985,.755,F(21),(226,228,230),sp=1.5) if False else None
    text('4107',1.58,.97,F(30),(226,228,230),sp=2)
    text('DIAL 911',-1.99,.86,F(24,LBI),(226,228,230),sp=1)
    return im
im=Image.new('RGB',(W,H*2)); im.paste(strip(True),(0,0)); im.paste(strip(False),(0,H)); im=im.resize((2048,1024),Image.LANCZOS); im.save(f'{out}/livery.webp',quality=90,method=6); im.save('/tmp/claude-0/s/491350768873/scratchpad/livery.png')
# licence plates atlas 4 rows
P=Image.new('RGB',(512,1024)); rng=np.random.default_rng(4)
for i in range(4):
    p=Image.new('RGB',(1024,512),(232,236,240)); d=ImageDraw.Draw(p); d.rounded_rectangle([14,14,1010,498],40,outline=(24,46,98),width=10)
    d.text((512,76),'WESTBRIDGE' if i else 'WESTBRIDGE  PD',font=ImageFont.truetype(LB,70),fill=(24,46,98),anchor='mm'); t='MUNI 4107' if i==0 else ''.join(rng.choice(list('ABCDEFGHJKLMNPRSTVWXYZ'),3))+' '+''.join(map(str,rng.integers(0,10,4)))
    d.text((512,275),t,font=ImageFont.truetype(LB,205 if i else 180),fill=(24,40,84),anchor='mm'); d.text((512,445),'THE HARBOR CITY' if i else 'OFFICIAL USE',font=ImageFont.truetype(LBI,48),fill=(150,40,40),anchor='mm'); P.paste(p.resize((512,256),Image.LANCZOS),(0,i*256))
P.save(f'{out}/plates.webp',quality=88)
