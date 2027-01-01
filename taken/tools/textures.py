#!/usr/bin/env python3
"""Converts the CC0 character textures used by the cast to compact WebP. usage: textures.py <proxy_assets_dir> <chr_dir> <out_dir>"""
import sys, glob, gzip, struct, json, os
from PIL import Image
from multiprocessing import Pool
A, C, O = sys.argv[1:4]; os.makedirs(O, exist_ok=True); need = {'eyes_brown.png': (512, 88)}
def want(f, s, q): need[f] = max(need.get(f, (0, 0)), (s, q))
for f in glob.glob(f'{C}/*.chr'):
    b = gzip.open(f).read(); h = json.loads(b[8:8+struct.unpack('<I', b[4:8])[0]]); m = h['mats']
    want(f"skin_{m['skin']}.jpg", 2048, 84); want(f"eyes_{m['eyes']}.png", 512, 88)
    for p in h['parts']:
        if not p['mat']: continue
        k = p['kind']; d = p['mat']
        if k == 'hair': want(d['dye'] if m.get('hairTint') and d.get('dye') else d['diffuse'], 1024, 80)
        elif k in ('brows', 'lashes'): want(d['diffuse'], 256, 86)
        elif k == 'teeth': want(d['diffuse'], 256, 80)
        elif k == 'tongue': want(d['diffuse'], 128, 80)
        else:
            want(d['dye'] if k == 'outfit' and m.get('dye') and d.get('dye') else d['diffuse'], 1024 if k != 'shoes' else 512, 82)
            if d.get('normal'): want(d['normal'], 1024 if k != 'shoes' else 512, 78)
def one(a):
    f, (s, q) = a; o = f"{O}/{os.path.splitext(f)[0]}.webp"
    if os.path.exists(o): return os.path.getsize(o)          # delete the file to force a rebuild
    i = Image.open(f'{A}/textures/{f}'); i = i.convert('RGBA' if i.mode in ('P', 'RGBA', 'LA') else 'RGB')
    if f.startswith('eyes_'): i = i.convert('RGB')
    if max(i.size) > s: i = i.resize((s, s*i.size[1]//i.size[0]), Image.LANCZOS)
    i.save(o, 'WEBP', quality=q, method=4); return os.path.getsize(o)
if __name__ == '__main__':
    with Pool(4) as p: t = p.map(one, sorted(need.items()), 1)
    print(len(t), 'textures', sum(t)//1024, 'KB')
