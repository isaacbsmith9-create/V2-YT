#!/usr/bin/env python3
"""TAKEN character builder.

Builds skinned, morphable characters from CC0 MakeHuman data (MPFB2 base mesh, targets, rig and weights
plus CC0 proxies/textures) and writes compact .chr files the game loads (see src/actors/chrloader.js).

usage: build_characters.py <mpfb_data_dir> <proxy_assets_dir> <out_dir> [name ...]
"""
import sys, os, json, gzip, struct, random, zlib
import numpy as np
from cast import CAST

MP, PX, OUT = sys.argv[1:4]
ONLY = sys.argv[4:]
CATALOG = json.load(open(f'{PX}/catalog.json'))

# ---------------------------------------------------------------- data access
def pack(path):
    b = gzip.open(path).read(); n = struct.unpack('<I', b[4:8])[0]
    h = json.loads(b[8:8+n]); base = 8+n; out = {}
    ty = dict(Float32Array='<f4', Uint32Array='<u4', Uint16Array='<u2', Int16Array='<i2', Uint8Array='u1')
    for a in h['arrays']:
        out[a['name']] = np.frombuffer(b, ty[a['type']], a['length'], base+a['offset']).copy()
    return h['meta'], out

def load_obj(path):
    v, vt, f, ft, grp, cur = [], [], [], [], [], ''
    for l in open(path):
        p = l.split()
        if not p: continue
        if p[0] == 'v': v.append([float(x) for x in p[1:4]])
        elif p[0] == 'vt': vt.append([float(x) for x in p[1:3]])
        elif p[0] == 'g': cur = p[1]
        elif p[0] == 'f':
            a = [q.split('/') for q in p[1:]]
            f.append([int(q[0])-1 for q in a]); ft.append([int(q[1])-1 for q in a]); grp.append(cur)
    return np.array(v), np.array(vt), f, ft, grp

BV, BUV, BF, BFT, BG = load_obj(f'{MP}/3dobjs/base.obj')
NV = len(BV)
groups = json.load(open(f'{MP}/mesh_metadata/basemesh_vertex_groups.json'))
def grp_idx(name):
    out = []
    for r in groups[name]: out += list(range(r[0], r[1]+1)) if isinstance(r, list) else [r]
    return np.array(out)

_tc = {}
def target(name):
    if name in _tc: return _tc[name]
    p = f'{MP}/targets/{name}.target.gz'
    if not os.path.exists(p): _tc[name] = None; return None
    idx, d = [], []
    for l in gzip.open(p, 'rt'):
        q = l.split()
        if len(q) == 4 and q[0][0] != '#': idx.append(int(q[0])); d.append([float(x) for x in q[1:]])
    _tc[name] = (np.array(idx, int), np.array(d).reshape(-1, 3)); return _tc[name]

def apply(V, name, w):
    if abs(w) < 1e-4: return
    t = target(name)
    if t is None: raise SystemExit(f'missing target {name}')
    if len(t[0]): V[t[0]] += t[1]*w

rig = json.load(open(f'{MP}/rigs/standard/rig.game_engine.json')); rig = rig.get('bones', rig)
weights = json.load(open(f'{MP}/rigs/standard/weights.game_engine.json'))['weights']
def order():
    done = []
    def add(b):
        if b in done: return
        p = rig[b]['parent']
        if p: add(p)
        done.append(b)
    for b in rig: add(b)
    return done
BONES = [b for b in order()] + ['eye_l', 'eye_r']
BI = {b: i for i, b in enumerate(BONES)}
PARENT = [BI[rig[b]['parent']] if b in rig and rig[b]['parent'] else (BI['head'] if b.startswith('eye') else -1) for b in BONES]
W = np.zeros((NV, len(BONES)))
for b, lst in weights.items():
    if b in BI:
        for i, w in lst: W[i, BI[b]] += w
W[W.sum(1) == 0, BI['head']] = 1
W /= W.sum(1, keepdims=True)

# ---------------------------------------------------------------- geometry helpers
def quads_to_tris(faces):
    t = []
    for f in faces:
        for k in range(1, len(f)-1): t.append((f[0], f[k], f[k+1]))
    return np.array(t, int).reshape(-1, 3)

def normals(V, tris):
    n = np.zeros_like(V)
    fn = np.cross(V[tris[:, 1]]-V[tris[:, 0]], V[tris[:, 2]]-V[tris[:, 0]])
    for k in range(3): np.add.at(n, tris[:, k], fn)
    l = np.linalg.norm(n, axis=1, keepdims=True); l[l == 0] = 1
    return n/l

class Proxy:
    def __init__(s, file):
        s.meta, a = pack(f'{PX}/{file}')
        s.ref = a['refs'].reshape(-1, 3).astype(int); s.w = a['weights'].reshape(-1, 3); s.off = a['offsets'].reshape(-1, 3)
        s.uv = a['uvs'].reshape(-1, 2); s.delete = a['deleteVerts'].astype(int)
        s.faces, s.fuv = [], []; k = 0
        for n in map(int, a["faceSizes"]):
            s.faces.append(a['faceVerts'][k:k+n].tolist()); s.fuv.append(a['faceUVs'][k:k+n].tolist()); k += n
    def fit(s, V):
        sc = [abs(V[t[0]][ax]-V[t[1]][ax])/t[2] if t else None for ax, t in enumerate(s.meta['scale'])]; k = [x for x in sc if x]; sc = np.array([x or (sum(k)/len(k) if k else 1) for x in sc])
        return (V[s.ref]*s.w[..., None]).sum(1) + s.off*sc
    def skin(s):
        w = np.clip(s.w, 0, None); w = w/np.maximum(w.sum(1, keepdims=True), 1e-6)
        return (W[s.ref]*w[..., None]).sum(1)

def top4(w):
    j = np.argsort(-w, axis=1)[:, :4]; x = np.take_along_axis(w, j, 1); x = x/x.sum(1, keepdims=True)
    q = np.round(x*255).astype(int); q[:, 0] += 255-q.sum(1)
    return j.astype('u1'), q.astype('u1')

# ---------------------------------------------------------------- expressions -> compact morph set
E = lambda r, n: f'expression/units/{r}/{n}'
MORPHS = {
  'jawOpen': [('mouth-open', 1)], 'wide': [('mouth-retraction', 1)], 'pucker': [('mouth-pursing', .9), ('mouth-protusion', .5)],
  'funnel': [('mouth-eversion', .7), ('mouth-protusion', .5)], 'press': [('mouth-compression', 1)],
  'smile': [('mouth-corner-puller', 1)], 'frown': [('mouth-depression', 1)],
  'sneer': [('mouth-upward-retraction', .7), ('nose-left-elevation', .8), ('nose-right-elevation', .8)],
  'part': [('mouth-parling', 1)],
  'browUp': [('eyebrows-left-up', 1), ('eyebrows-right-up', 1)], 'browIn': [('eyebrows-left-inner-up', 1), ('eyebrows-right-inner-up', 1)],
  'browDown': [('eyebrows-left-down', 1), ('eyebrows-right-down', 1)],
  'blink': [('eye-left-closure', 1), ('eye-right-closure', 1)], 'squint': [('eye-left-slit', 1), ('eye-right-slit', 1)],
  'eyeWide': [('eye-left-opened-up', 1), ('eye-right-opened-up', 1)], 'strain': [('neck-platysma', 1)],
}

def lerp3(v): return max(0, 1-2*v), 1-abs(2*v-1), max(0, 2*v-1)

FACE = ['head/head-oval','head/head-round','head/head-rectangular','head/head-square','head/head-triangular','head/head-invertedtriangular','head/head-diamond']
DETAIL = [('nose/nose-hump', .6), ('nose/nose-width1', .7), ('nose/nose-width2', .7), ('nose/nose-width3', .6), ('nose/nose-point', .6), ('nose/nose-base', .5),
  ('nose/nose-curve', .6), ('nose/nose-greek', .5), ('nose/nose-scale-vert', .4), ('nose/nose-scale-horiz', .5), ('mouth/mouth-scale-horiz', .5), ('mouth/mouth-scale-vert', .4),
  ('mouth/mouth-upperlip-volume', .6), ('mouth/mouth-lowerlip-volume', .6), ('mouth/mouth-cupidsbow', .6), ('chin/chin-width', .6), ('chin/chin-height', .4), ('chin/chin-prominent', .5),
  ('chin/chin-bones', .6), ('chin/chin-cleft', .5), ('cheek/l-cheek-bones', .6), ('cheek/l-cheek-volume', .5), ('cheek/l-cheek-inner', .4), ('eyes/l-eye-scale', .35), ('eyes/l-eye-height1', .4),
  ('eyes/l-eye-height2', .4), ('eyes/l-eye-height3', .4), ('eyes/l-eye-push1', .3), ('eyes/l-eye-bag', .4), ('eyes/l-eye-corner1', .5), ('eyes/l-eye-epicanthus', .0), ('eyebrows/eyebrows-angle', .5),
  ('eyebrows/eyebrows-trans', .4), ('forehead/forehead-scale-vert', .4), ('forehead/forehead-nubian', .4), ('forehead/forehead-trans', .4), ('ears/l-ear-scale', .4), ('ears/l-ear-rot', .4),
  ('neck/neck-scale-horiz', .3), ('neck/neck-double', .2), ('head/head-fat', .4), ('head/head-age', .0)]
PAIRS = [('decr', 'incr'), ('down', 'up'), ('backward', 'forward'), ('concave', 'convex'), ('deflate', 'inflate'), ('out', 'in'), ('compress', 'uncompress')]
ALL = {}
for root, _, fs in os.walk(f'{MP}/targets'):
    for f in fs:
        if f.endswith('.target.gz'): ALL[os.path.relpath(os.path.join(root, f), f'{MP}/targets')[:-10]] = 1

def apply_detail(V, name, v):
    """name without the -decr/-incr suffix; v in -1..1"""
    for a, b in PAIRS:
        n = f'{name}-{b if v > 0 else a}'
        if n in ALL:
            apply(V, n, abs(v))
            if '/l-' in n: apply(V, n.replace('/l-', '/r-'), abs(v))
            return True
    if name in ALL:
        apply(V, name, max(0, v)); return True
    return False

def shape(c):
    """height is given in metres; find the slider value that produces it"""
    lo, hi = 0., 1.; body = grp_idx('body')
    for _ in range(7):
        m = (lo+hi)/2; V = shape_at({**c, 'height': m}); y = V[body][:, 1]; h = (y.max()-y.min())*.1
        if h < c['height']: lo = m
        else: hi = m
    return V

def shape_at(c):
    V = BV.copy(); g = c['gender']; a = max(.5, min(1, .5 + (c['age']-25)/(90-25)*.5))
    old = a*2-1; ages = [('young', 1-old), ('old', old)]; gs = [('female', 1-g), ('male', g)]
    ms = list(zip(('minmuscle', 'averagemuscle', 'maxmuscle'), lerp3(c['muscle']))); ws = list(zip(('minweight', 'averageweight', 'maxweight'), lerp3(c['weight'])))
    for r, rw in c['race'].items():
        for gn, gw in gs:
            for an, aw in ages: apply(V, f'macrodetails/{r}-{gn}-{an}', rw*gw*aw)
    hmin, _, hmax = lerp3(c['height']); pmin, _, pmax = lerp3(c.get('prop', .75))
    for gn, gw in gs:
        for an, aw in ages:
            for mn, mw in ms:
                for wn, ww in ws:
                    w = gw*aw*mw*ww
                    if w <= 0: continue
                    k = f'{gn}-{an}-{mn}-{wn}'
                    apply(V, f'macrodetails/universal-{k}', w)
                    for hn, hw in (('minheight', hmin), ('maxheight', hmax)): apply(V, f'macrodetails/height/{k}-{hn}', w*hw)
                    for pn, pw in (('idealproportions', pmax), ('uncommonproportions', pmin)):
                        n = f'macrodetails/proportions/{k}-{pn}'
                        if n in ALL: apply(V, n, w*pw)
    if g < .5:                                   # neutral adult bust shape
        for an, aw in ages:
            for mn, mw in ms:
                for wn, ww in ws:
                    n = f'breast/female-{an}-{mn}-{wn}-mincup-averagefirmness'
                    if n in ALL: apply(V, n, (1-g)*aw*mw*ww*.35)
    rnd = random.Random(c['seed'])
    f = rnd.choice(FACE); apply(V, f, rnd.uniform(.15, .5))
    for n, s in DETAIL: apply_detail(V, n, rnd.uniform(-s, s)*c.get('facevar', .8))
    for n, v in c.get('detail', {}).items():
        if not apply_detail(V, n, v): print('  ! unknown detail', n)
    return V

# ---------------------------------------------------------------- build one character
class Writer:
    def __init__(s): s.h = {'parts': []}; s.b = bytearray()
    def arr(s, a, dt):
        a = np.ascontiguousarray(a, dtype=dt)
        while len(s.b) % 4: s.b.append(0)
        o = len(s.b); s.b += a.tobytes(); return [o, int(a.size), np.dtype(dt).str[1:]]

def split(faces, fuv, UV):
    key = {}; vi, ui, tris = [], [], []
    for f, t in zip(faces, fuv):
        ids = []
        for v, u in zip(f, t):
            k = (v, u)
            if k not in key: key[k] = len(vi); vi.append(v); ui.append(u)
            ids.append(key[k])
        for k in range(1, len(ids)-1): tris.append((ids[0], ids[k], ids[k+1]))
    return np.array(vi, int), np.array(ui, int), np.array(tris, int).reshape(-1, 3)

def q16(v, lo, sz): return np.round((v-lo)/sz*65535).clip(0, 65535)

def build(name, c):
    V = shape(c); race = max(c['race'], key=c['race'].get)
    parts = []; deleted = np.zeros(NV, bool)
    cat = lambda sec, i: next(x for x in CATALOG[sec] if x['id'] == i)
    def prox(kind, sec, pid, bone=None):
        e = cat(sec, pid) if sec else None; p = Proxy(e['file'] if e else pid)
        parts.append((kind, p, e['material'] if e else None, bone)); return p
    outfit = prox('outfit', 'outfits', c['outfit']); deleted[outfit.delete] = True
    if c.get('shoes'): p = prox('shoes', 'shoes', c['shoes']); deleted[p.delete] = True
    if c.get('hair'): prox('hair', 'hair', c['hair'])
    prox('brows', 'eyebrows', c['brows']); prox('lashes', 'eyelashes', c.get('lashes', 'eyelashes01'))
    prox('teeth', 'teeth', 'teeth_base'); prox('tongue', None, CATALOG['tongue']['file']); prox('eyes', None, CATALOG['eyeMesh'])
    if c.get('hat'): prox('hat', 'hats', c['hat'])

    # expression bases
    morphV = {}
    for m, lst in MORPHS.items():
        M = V.copy()
        for n, w in lst:
            for r, rw in c['race'].items(): apply(M, E(r, n), w*rw)
        morphV[m] = M

    ground = min(V[grp_idx('joint-ground')].mean(0)[1], 1e9)
    lows = [p.fit(V)[:, 1].min() for k, p, _, _ in parts if k in ('shoes', 'outfit')]
    ground = min(lows + [V[grp_idx('body')][:, 1].min()])
    TR = np.array([0, -ground, 0])
    S = .1
    joint = lambda n: (V[grp_idx(n)].mean(0)+TR)*S
    J = []
    for b in BONES:
        if b.startswith('eye'): J.append(joint(f'joint-{b[-1]}-eye')); continue
        h = rig[b]['head']
        if b == 'Root': J.append(np.zeros(3)); continue
        J.append(joint(h['cube_name']) if h.get('strategy', 'CUBE') == 'CUBE' else
                 ((V[h['vertex_index']]+TR)*S if 'vertex_index' in h else (V[h['vertex_indices']].mean(0)+TR)*S))
    J = np.array(J)

    wr = Writer(); h = wr.h
    h.update(name=name, bones=BONES, parent=PARENT, joints=[round(float(x), 5) for x in J.ravel()], morphs=list(MORPHS),
             mats=dict(skin=c['skin'], skinTint=c.get('skinTint', '#ffffff'), eyes=c['eyes'], hairTint=c.get('hairTint'), outfitTint=c.get('outfitTint'), dye=c.get('dye'), shoesTint=c.get('shoesTint')))

    def emit(kind, P0, faces, fuv, UV, skinW, mat, Mfn=None, flat=None):
        vi, ui, tris = split(faces, fuv, UV)
        if not len(tris): return
        ft = quads_to_tris(faces)
        P = (P0+TR)*S; N = normals(P, flat if flat is not None else ft)
        p = P[vi]; lo = p.min(0); sz = float((p.max(0)-lo).max()) or 1
        j, w = top4(skinW[vi])
        part = dict(kind=kind, n=len(vi), lo=[float(x) for x in lo], sz=sz, mat=mat,
            pos=wr.arr(q16(p, lo, sz), '<u2'), nrm=wr.arr(np.round(N[vi]*127), 'i1'), uv=wr.arr(UV[ui].astype('f4'), '<f4'),
            j=wr.arr(j, 'u1'), w=wr.arr(w, 'u1'), idx=wr.arr(tris, '<u2' if len(vi) < 65536 else '<u4'), morph={})
        if Mfn:
            for m in MORPHS:
                M = (Mfn(morphV[m])+TR)*S; d = (M-P)[vi]; mag = np.abs(d).max(1); k = np.where(mag > 2e-5)[0]
                if not len(k): continue
                mx = float(np.abs(d[k]).max()); dn = (normals(M, flat if flat is not None else ft)-N)[vi][k]
                part['morph'][m] = [wr.arr(k, '<u2'), wr.arr(np.round(d[k]/mx*32767), '<i2'), mx, wr.arr(np.round(dn.clip(-1, 1)*127), 'i1')]
        h['parts'].append(part)

    # body (only the real body faces, minus what clothes hide)
    fb = [(f, t) for f, t, g in zip(BF, BFT, BG) if g == 'body' and not all(deleted[i] for i in f)]
    allbody = quads_to_tris([f for f, g in zip(BF, BG) if g == 'body'])
    emit('skin', V, [x[0] for x in fb], [x[1] for x in fb], BUV, W, None, lambda M: M, flat=allbody)
    for kind, p, mat, bone in parts:
        sk = p.skin()
        if kind == 'eyes':
            sk = np.zeros((len(p.ref), len(BONES))); X = p.fit(V)[:, 0]
            sk[X > 0, BI['eye_l']] = 1; sk[X <= 0, BI['eye_r']] = 1
        if kind in ('brows', 'lashes', 'teeth', 'tongue', 'hat'): sk = np.zeros((len(p.ref), len(BONES))); sk[:, BI['head']] = 1
        if kind == 'hair':                                       # keep strands on the head/neck/upper torso only
            keep = [BI[b] for b in ('head', 'neck_01', 'spine_03')]; k2 = np.zeros_like(sk); k2[:, keep] = sk[:, keep]; k2[:, BI['head']] += 1e-3; sk = k2/k2.sum(1, keepdims=True)
            hy = p.fit(V)[:, 1]; top = V[grp_idx('joint-neck')].mean(0)[1]
            up = np.clip((hy-top)/1.2, 0, 1)[:, None]; hd = np.zeros_like(sk); hd[:, BI['head']] = 1; sk = sk*(1-up)+hd*up
        m = {k: mat.get(k) for k in ('diffuse', 'normal', 'dye', 'solid', 'average', 'alpha', 'roughness', 'doubleSided') if mat and mat.get(k) is not None} if mat else None
        emit(kind, p.fit(V), p.faces, p.fuv, p.uv, sk, m, p.fit if kind in ('brows', 'lashes', 'teeth', 'tongue') else None)
    hj = json.dumps(h, separators=(',', ':')).encode(); hj += b' '*(-len(hj) % 4)
    raw = b'TKC1'+struct.pack('<I', len(hj))+hj+bytes(wr.b)
    os.makedirs(OUT, exist_ok=True); z = gzip.compress(raw, 9, mtime=0); open(f'{OUT}/{name}.chr', 'wb').write(z)
    nt = sum(p['idx'][1]//3 for p in h['parts'])
    print(f"{name:10s} {len(z)//1024:5d} KB  {nt:6d} tris  height {(V[grp_idx('body')][:,1].max()+TR[1])*S:.2f} m")

if __name__ == '__main__':
    for n, c in CAST.items():
        if not ONLY or n in ONLY: build(n, c)
