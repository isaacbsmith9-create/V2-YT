// Surface library: ground with wetness and reflections, interior-mapped glazing, signs, foliage.
import * as THREE from 'three';
import { enhance, surface, loadTex, G } from './engine.js';

export async function loadTextures(aniso, onTick) {
  const names = ['asphalt', 'sidewalk', 'brick_red', 'brick_dark', 'brick_buff', 'limestone', 'concrete', 'granite', 'grass', 'bark', 'leaves'], nr = ['asphalt', 'sidewalk', 'brick_red', 'limestone', 'concrete', 'granite', 'grass', 'bark'], t = {};
  const jobs = [...names.map(n => [n, n + '.webp', true]), ...nr.map(n => [n + '_nr', n + '_nr.jpg', false]), ['masks', 'masks.webp', false], ['livery', 'livery.webp', true, false], ['plates', 'plates.webp', true, false]];
  await Promise.all(jobs.map(async ([k, f, s, rep]) => { t[k] = await loadTex('assets/tex/' + f, s, aniso, rep !== false); onTick?.(); })); t.livery.flipY = t.plates.flipY = false; t.livery.needsUpdate = t.plates.needsUpdate = true; G.uMasks.value = t.masks; return t;
}

const WET_PARS = /* glsl */`
uniform sampler2D uRefl; uniform float uReflOn,uRain; uniform vec2 uRes; float gPud=0.0,gWet=0.0; vec3 gRip=vec3(0.0);
vec3 ripple(vec2 p,float t){                             // expanding rings from rain drops
  vec2 i=floor(p),f=fract(p)-.5; float h=hash12(i),ph=fract(t*(.8+h*.5)+h*7.0); vec2 o=(vec2(hash12(i+3.1),hash12(i+9.7))-.5)*.5; vec2 d=f-o; float r=length(d),w=ph*.42; float a=exp(-pow((r-w)*26.0,2.0))*(1.0-ph)*step(h,.85); return vec3(d/max(r,1e-3)*a,a);
}`;
const wetCode = (curb) => /* glsl */`
  { vec3 mk=texture2D(uMasks,vWPos.xz/46.0).rgb; vec3 mk2=texture2D(uMasks,vWPos.zx/17.0+.37).rgb; float low=mk.b*.62+mk2.b*.38;
    gWet=uWet; gPud=smoothstep(.60-uWet*.13,.70-uWet*.10,low+${curb})*smoothstep(.15,.75,uWet);
    diffuseColor.rgb*=mix(1.0,.50,gWet*.9); }`;
const WET_N = /* glsl */`mapN.xy*=mix(1.0,.55,gWet)*(1.0-gPud*.97); if(uRain>.01){ vec3 r1=ripple(vWPos.xz*3.3,uTime),r2=ripple(vWPos.zx*4.7+5.3,uTime*1.13+.4); gRip=(r1+r2)*uRain*(.25+.75*gPud); mapN.xy+=gRip.xy*.55; }`;
const WET_A = /* glsl */`roughnessFactor=mix(roughnessFactor,mix(.34,.045,gPud),gWet);`;
const REFL = /* glsl */`
  if(uReflOn>.5){                                         // planar reflection, stretched vertically by roughness like real wet asphalt
    vec2 suv=gl_FragCoord.xy/uRes; suv.y=1.0-suv.y; vec3 vn=normal-normalize((viewMatrix*vec4(normalize(vWNor),0.0)).xyz); float ro=clamp(roughnessFactor,0.0,1.0); vec2 o=vec2(vn.x,vn.y)*mix(.35,.09,gPud); suv+=vec2(o.x,o.y)*vec2(.6,1.1);
    float dist=length(vViewPosition), st=ro*.34/(1.0+dist*.010), lod=ro*9.0; vec3 rf=vec3(0.0); float jit=hash12(gl_FragCoord.xy)-.5;
    for(int i=0;i<5;i++){ float k=(float(i)+jit)*.25-.5; rf+=textureLod(uRefl,clamp(suv+vec2(k*st*.10,k*st),.002,.998),lod*.55+abs(k)*lod*.5).rgb*.2; }
    float nv=clamp(dot(normal,normalize(vViewPosition)),0.0,1.0); float F=.022+.978*pow(1.0-nv,5.0); float keep=(1.0-ro*.72)*gWet;
    outgoingLight-=reflectedLight.indirectSpecular*gWet; outgoingLight+=rf*F*keep*1.12;
  } outgoingLight+=uHorizon*gRip.z*.05;`;

export function groundMaterial(tx) {
  return surface(tx, 'asphalt', 3, { key: 'asph', rough: 1, bump: 1.0, fpars: WET_PARS,
    fcolor: /* glsl */`{
      vec3 m1=texture2D(uMasks,vWPos.xz/12.0).rgb, m2=texture2D(uMasks,vWPos.xz/71.0+.21).rgb, m3=texture2D(uMasks,vWPos.zx/29.0+.63).rgb; vec3 a2=texture2D(map,vWPos.zx*.137+.4).rgb; diffuseColor.rgb=mix(diffuseColor.rgb,a2,.35);
      diffuseColor.rgb*=.66+.95*m2.b*m2.b+.34*(m3.b-.5); float lx=vMapUv.x; 
      float crack=m1.r*smoothstep(.40,.66,m2.b); diffuseColor.rgb*=1.0-.72*crack; 
      float oil=smoothstep(.60,.80,m3.b*.6+texture2D(uMasks,vWPos.xz/5.3).b*.4); diffuseColor.rgb*=1.0-.38*oil; }
      ${wetCode('0.0')}`, fnormal: WET_N, fafter: WET_A, flight: REFL });
}
export function walkMaterial(tx, name = 'sidewalk', size = 3, extra = '', color) {
  return surface(tx, name, size, { key: 'walk', bump: .9, color, vc: true, fpars: WET_PARS, fcolor: /* glsl */`{ vec3 m2=texture2D(uMasks,vWPos.xz/57.0+.4).rgb,m3=texture2D(uMasks,vWPos.zx/21.0+.1).rgb; diffuseColor.rgb*=.98+.52*m2.b; diffuseColor.rgb*=1.0-.16*smoothstep(.52,.72,m3.b); ${extra} } ${wetCode('-.05')}`, fnormal: WET_N, fafter: WET_A, flight: REFL });
}
export function paintMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: .62, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, depthWrite: false }); return enhance(m, { key: 'paint', vc: true, fpars: WET_PARS,
    fcolor: /* glsl */`{ vec3 a=texture2D(uMasks,vWPos.xz/3.1).rgb,b=texture2D(uMasks,vWPos.xz/23.0).rgb; float n=hash12(floor(vWPos.xz*90.0)); diffuseColor.a*=(1.0-.80*smoothstep(.52,.74,b.b*.55+a.b*.45))*(1.0-.75*a.r)*(.80+.20*n); diffuseColor.rgb*=.88+.2*a.b; } ${wetCode('0.0')}`, frough: 'roughnessFactor=mix(roughnessFactor,mix(.30,.05,gPud),gWet);', flight: REFL.replace('vec3 vn=normal-normalize((viewMatrix*vec4(normalize(vWNor),0.0)).xyz);', 'vec3 vn=vec3(0.0);') });
}

// ---------------------------------------------------------------- facades
const GRIME = /* glsl */`{ float up=abs(vWNor.y); bool fl=up>.6; vec3 g1=texture2D(uMasks,fl?vWPos.xz/13.0:vec2((vWPos.x+vWPos.z)/9.0,vWPos.y/16.0)).rgb,g2=texture2D(uMasks,fl?vWPos.zx/37.0:vec2((vWPos.x-vWPos.z)/47.0,vWPos.y/61.0)).rgb; diffuseColor.rgb*=(1.0-.24*g1.g*(1.0-up))*(.80+.40*g2.b); diffuseColor.rgb*=mix(.72,1.0,clamp(vWPos.y*.55+.25,0.0,1.0)); }`;
export const wallMaterial = (tx, name, size, nr, o = {}) => surface(tx, name, size, { key: 'wall', nr, vc: true, bump: 1.1, fcolor: GRIME, ...o });
export function plain(name, c, rough, metal = 0, o = {}) { const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, side: o.side || THREE.FrontSide }); m.name = name; return enhance(m, { key: 'plain' + (o.grime ? 'g' : ''), vc: true, fcolor: o.grime ? GRIME : undefined }); }

const GLASS_PARS = /* glsl */`
varying vec2 vU; flat varying vec2 vWin,vOff; flat varying vec4 vRoom; uniform float uLit,uDayIn; vec3 gF0=vec3(.05); float gOpen=1.0; vec3 gIn=vec3(0.0); vec3 gTilt=vec3(0.0);
float band(float d,float w){ float a=fwidth(d)*.9+1e-4; return 1.0-smoothstep(w-a,w+a,d); }
float grid(float x,float s,float w){ float f=abs(fract(x/s+.5)-.5)*s; float a=fwidth(x)*.9+1e-4; return (1.0-smoothstep(w-a,w+a,f))*clamp(s*.35/a,0.0,1.0); }
vec3 goods(vec2 q,float s){ float sc=3.0+floor(fract(s*.731)*4.0); vec2 g=q*vec2(sc,2.3); vec2 c=floor(g); float h=hash12(c+s),h2=hash12(c*1.7+s+9.0); vec3 hue=.5+.5*cos(6.283*(fract(s*.137)+h*.22+vec3(0.0,.10,.24))); vec3 k=mix(mix(vec3(.52,.48,.42),hue,.38),vec3(.10,.09,.08),step(.72,h2))*(.45+.55*h); vec2 f=fract(g); float w=.30+.17*h2; float b=step(abs(f.x-.5),w)*step(.07,f.y)*step(f.y,.35+.50*h); float shelf=step(f.y,.07); return mix(mix(vec3(.10,.085,.07),k,b),vec3(.30,.24,.18),shelf); }
void interior(vec3 Vd,vec3 N){
  vec3 T=cross(vec3(0.0,1.0,0.0),N); vec3 rd=vec3(dot(Vd,T),Vd.y,max(-dot(Vd,N),.02)); float type=vRoom.w; vec2 sz=vRoom.xy; vec2 p=vU+vOff; vec2 cell=floor(p/sz+1e-4); p-=cell*sz; vec3 id=vec3(cell,vRoom.z); float h1=hash13(id),h2=hash13(id+17.3),h3=hash13(id+41.7);
  bool shop=type>2.5&&type<3.5, home=type>.5&&type<1.5; float dep=shop?6.5:(home?4.2:7.5);
  vec3 t3=vec3(rd.x>0.0?(sz.x-p.x)/max(rd.x,1e-4):-p.x/min(rd.x,-1e-4),rd.y>0.0?(sz.y-p.y)/max(rd.y,1e-4):-p.y/min(rd.y,-1e-4),dep/rd.z); float t=min(t3.x,min(t3.y,t3.z)); vec3 h=vec3(p,0.0)+rd*t;
  vec3 wall=home?mix(vec3(.62,.55,.46),vec3(.52,.58,.60),h2):(shop?mix(vec3(.72,.68,.62),vec3(.35,.30,.28),step(.6,h2)):vec3(.60,.60,.58)); vec3 c=wall; float em=0.0;
  if(t==t3.y){ if(rd.y>0.0){ c=vec3(.72); vec2 g=abs(fract(h.xz/vec2(1.9,2.3))-.5); em=(shop||!home)?step(g.x,.30)*step(g.y,.13):step(length(h.xz-vec2(sz.x*.5,2.2)),.24); } else { c=home?vec3(.34,.22,.13):(shop?vec3(.42,.34,.26):vec3(.24,.25,.27)); c*=.85+.3*hash12(floor(h.xz*vec2(5.0,1.2))); } }
  else if(t==t3.z){ if(shop){ float on=step(.3,h.y)*step(h.y,2.5); c=mix(c,goods(h.xy,h3*50.0),on); } else if(home){ vec2 q=abs(h.xy-vec2(sz.x*(.3+.4*h3),1.65))-vec2(.42,.30); c=mix(c,.5+.5*cos(6.3*(h3+vec3(0.0,.3,.6))),step(max(q.x,q.y),0.0)); } else { c*=mix(1.0,.55,step(fract(h.x/3.1+h3),.30)*step(h.y,2.2)); } }
  else if(shop){ c=mix(c,goods(h.zy+3.0,h3*20.0),step(.3,h.y)*step(h.y,2.2)); }
  float tf=shop?1.15/rd.z:2.3/rd.z; vec2 q=p+rd.xy*tf;             // furniture / display layer
  if(tf<t&&q.x>.1&&q.x<sz.x-.1&&q.y>0.0){ float cw=shop?1.25:1.7; float ci=floor(q.x/cw),fx=(fract(q.x/cw)-.5)*cw,r=hash12(vec2(ci,h1*91.0)); 
    if(shop){ float ph=.35+.55*r; if(r>.22){ if(abs(fx)<.34&&q.y<ph){ c=vec3(.78,.76,.72); t=tf; em=0.0; h.z=1.15; } else { float hh=.35+.75*hash12(vec2(ci,7.0+h1*50.0)); vec2 e=vec2(fx/(.13+.16*r),(q.y-ph-hh*.5)/(hh*.5)); if(dot(e*e,e*e)<1.0){ c=mix(vec3(.50,.47,.43),.45+.45*cos(6.3*(r*2.3+vec3(.0,.18,.33))),.45)*(.35+.65*fract(r*7.7)); c*=.75+.35*e.y; t=tf; em=0.0; h.z=1.15; } } } }
    else if(!home){ float dh=.74; bool desk=r>.25&&q.y<dh&&abs(fx)<.75; bool mon=r>.45&&q.y>dh+.08&&q.y<dh+.50&&abs(fx+.1)<.30; if(desk||mon){ c=mon?vec3(.05,.06,.07):vec3(.33,.30,.27); t=tf; em=0.0; h.z=2.3; } }
    else if(r>.45&&q.y<.80&&abs(fx)<.72){ c=mix(vec3(.30,.24,.22),vec3(.26,.32,.36),h2); t=tf; em=0.0; h.z=2.3; } }
  float on=shop?step(h1,mix(1.0,.80,uNight)):step(h1,type>5.5?.70:(type>4.5?uLit*.95:(type>3.5?.97:uLit))); vec3 warm=home?mix(vec3(1.0,.66,.34),vec3(1.0,.80,.58),h2):(shop?mix(vec3(1.0,.84,.64),vec3(.95,.97,1.0),h2*h2):mix(vec3(1.0,.84,.62),vec3(.84,.93,1.0),step(.72,h2)));
  float day=uDayIn*.20*exp(-h.z*.42); float lamp=on*mix(shop?.17:.07,shop?.80:.34,uNight)*(home?.85:1.0)*(.65+.7*h3); float ao=.55+.45*smoothstep(0.0,.9,min(min(h.x,sz.x-h.x),min(h.y,sz.y-h.y))+.25);
  gIn=c*(vec3(day)+warm*lamp*(.55+.45*smoothstep(0.0,sz.y,h.y))*ao)+warm*em*on*mix(.8,1.9,uNight);
  float drop=home?0.0:step(.42,h2)*h3*.72; vec2 w=vU;                // blinds and curtains sit just behind the glass
  if(!shop&&type<3.5){ if(home){ float cu=.10+.34*h3*step(.35,h2); float e=min(p.x-(vOff.x),vOff.x+vWin.x-p.x)/vWin.x; if(e<cu){ float f=.72+.28*sin(w.x*46.0+sin(w.y*2.0)); gIn=mix(vec3(.80,.77,.70),vec3(.46,.42,.44),step(.7,h1))*f*(vec3(uDayIn*.30)+warm*on*.55*uNight); } }
    else { float top=1.0-(type<1.5||type>1.5&&type<2.5?(w.y/vWin.y):fract((vU.y+vOff.y)/sz.y)); if(top<drop){ float sl=.82+.18*sin((vU.y)*125.0/(1.0+fwidth(vU.y)*60.0)); gIn=vec3(.74,.72,.67)*sl*(vec3(uDayIn*.34)+warm*on*.50*uNight); } } }
}`;
const GLASS_COLOR = /* glsl */`{
  float type=vRoom.w; vec2 u=vU; vec2 e=min(u,vWin-u); float fr=0.0; vec3 tint=vTint; vec3 fc=vec3(.045); diffuseColor.rgb=vec3(0.0); float sp=0.0;
  if(type<.5){ float fy=mod(u.y+vOff.y,vRoom.y); float a=fwidth(u.y)*.9; sp=1.0-smoothstep(.92-a,.92+a,fy); sp=max(sp,smoothstep(vRoom.y-.22-a,vRoom.y-.22+a,fy)); fr=max(grid(u.x,1.5,.022),band(abs(fy-.92),.03)); gF0=mix(vec3(.07),tint,.85)*.62; fc=vec3(.10); }
  else if(type<1.5){ fr=band(min(e.x,e.y),.065); fr=max(fr,band(abs(u.y-vWin.y*.5),.032)); fc=tint; gF0=vec3(.075); }
  else if(type<2.5){ fr=band(min(e.x,e.y),.06); fr=max(fr,max(grid(u.x,vWin.x/4.0,.018),grid(u.y,vWin.y/4.0,.018))); fc=vec3(.03); gF0=vec3(.07); }
  else if(type<3.5){ fr=band(min(e.x,e.y),.055); fr=max(fr,grid(u.x,vWin.x/max(1.0,floor(vWin.x/2.0)),.03)); fr=max(fr,band(abs(u.y-2.55),.03)); float bk=1.0-step(.42,u.y); fr=max(fr,bk); fc=tint; gF0=vec3(.05); }
  else if(type<4.5){ fr=max(grid(u.x,2.0,.035),grid(u.y,2.4,.03)); fc=vec3(.05); gF0=vec3(.055); }
  else { fr=max(band(min(e.x,e.y),.06),grid(u.x,vWin.x*.5,.03)); fc=vec3(.05); gF0=vec3(.10); }
  gOpen=(1.0-fr)*(1.0-sp); diffuseColor.rgb=mix(mix(vec3(0.0),tint*.10+.012,sp),fc,fr); gF0=mix(gF0,vec3(.045),fr); 
  vec2 pane=floor(type<.5?vec2(u.x/1.5,(u.y+vOff.y)/vRoom.y):(u+vOff)/vRoom.xy); gTilt=vec3(hash12(pane+vRoom.z)-.5,hash12(pane+vRoom.z+31.0)-.5,fr);
  vec3 N=normalize(vWNor); if(gOpen>.01) interior(normalize(vWPos-cameraPosition),N); }`;
export function glassMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .05, metalness: 0 }); m.name = 'glazing'; return enhance(m, { key: 'glass', vc: true, vpars: 'attribute vec2 aWin,aOff; attribute vec4 aRoom; varying vec2 vU; flat varying vec2 vWin,vOff; flat varying vec4 vRoom;', vmain: 'vU=uv; vWin=aWin; vOff=aOff; vRoom=aRoom;', fpars: GLASS_PARS, fcolor: GLASS_COLOR,
    frough: 'roughnessFactor=mix(.05,.5,gTilt.z);', fafter: /* glsl */`{ vec3 T=normalize((viewMatrix*vec4(cross(vec3(0.0,1.0,0.0),normalize(vWNor)),0.0)).xyz); vec3 B=(viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz; vec2 w=gTilt.xy*.022; w+=(vec2(texture2D(uMasks,vU/7.0+gTilt.xy).b,texture2D(uMasks,vU/6.0+gTilt.yx+.5).b)-.5)*.035; normal=normalize(normal+(T*w.x+B*w.y)*(1.0-gTilt.z)); }`,
    fmaterial: 'material.specularColor=gF0; material.specularColorBlended=gF0;', flight: 'float gnv=clamp(dot(normal,normalize(vViewPosition)),0.0,1.0); outgoingLight+=gIn*gOpen*(1.0-(gF0+(1.0-gF0)*pow(1.0-gnv,5.0)));' });
}
/** far skyline: cheap procedural windows */
export function skylineMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: .55, metalness: .0, color: 0xffffff }); return enhance(m, { key: 'skyl', vc: true, fpars: 'uniform float uLit,uDayIn; float gW=0.0; vec3 gE=vec3(0.0);',
    fcolor: /* glsl */`{ float u=vWPos.x*abs(vWNor.z)+vWPos.z*abs(vWNor.x); vec2 g=vec2(u/3.2,vWPos.y/3.8); vec2 f=abs(fract(g)-.5); float aa=clamp(1.6-length(fwidth(g))*1.3,0.0,1.0); float w=step(f.x,.36)*step(f.y,.30)*(1.0-abs(vWNor.y)); gW=mix(.34*(1.0-abs(vWNor.y)),w,aa); diffuseColor.rgb*=mix(1.0,.22,gW); float on=step(hash12(floor(g)+floor(vWNor.xz*3.0)*17.0),uLit); gE=mix(vec3(1.0,.74,.45),vec3(.85,.93,1.0),step(.7,hash12(floor(g)+5.0)))*mix(uLit*.34,w*on,aa)*uNight*.55*(1.0-abs(vWNor.y)); }`,
    frough: 'roughnessFactor=mix(.75,.10,gW);', fmaterial: 'material.specularColor=mix(vec3(.04),vec3(.16,.19,.22),gW); material.specularColorBlended=material.specularColor;', flight: 'outgoingLight+=gE;' });
}
export function leafMaterial(tx) {
  const m = new THREE.MeshStandardMaterial({ map: tx.leaves, alphaTest: .42, side: THREE.DoubleSide, roughness: .62 }); m.name = 'leaves'; m.alphaToCoverage = true; return enhance(m, { key: 'leaf', vc: true, fcolor: 'diffuseColor.rgb*=mix(1.0,.50,uNight);', vpars: 'uniform float uTime;', vmain: '',
    fafter: 'normal=normalize(vNormal);', fmaterial: 'material.specularColor=vec3(.018); material.specularColorBlended=material.specularColor; material.specularF90=.10;', flight: /* glsl */`{ vec3 L=uSunDir; vec3 v=normalize(vWPos-cameraPosition); float back=pow(max(dot(v,L),0.0),3.0)*.8+.22; float sh=clamp(dot(reflectedLight.directDiffuse,vec3(3.0))+.12,0.0,1.0); outgoingLight+=diffuseColor.rgb*vec3(1.15,1.25,.42)*uSunCol*back*.055*sh; }` });
}
export function signMaterial(tex, k = 1) { const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1, roughness: .45 }); return enhance(m, { key: 'sign' + k, vc: true, flight: `outgoingLight+=diffuseColor.rgb*${(.55 * k).toFixed(2)}*(uNight*1.0+.03)-totalEmissiveRadiance;` }); }
