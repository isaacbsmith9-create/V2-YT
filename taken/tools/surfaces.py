#!/usr/bin/env python3
"""Packs CC0 Poly Haven / ambientCG surfaces into colour, normal and ORM-style WebP maps, and shrinks HDR skies.
usage: surfaces.py <asset_library_dir> <tex_out> <hdri_out>"""
import sys, os, glob
import numpy as np
from PIL import Image
from multiprocessing import Pool
A, T, H = sys.argv[1:4]
SURF = dict(asphalt='clean_asphalt', pavement='concrete_pavement_02', bigtile='large_floor_tiles_02', floortile='floor_tiles_08', greyplaster='plaster_grey_04', lino='old_linoleum_flooring_01',
  parquet='rectangular_parquet', grass='leafy_grass', concrete='Concrete034', concrete2='Concrete028', brick='Bricks051', brick2='Bricks060', metal='Metal009', brushed='Metal032', rust='Metal041A', plate='DiamondPlate001',
  paint='PaintedPlaster004', carpet='Carpet011', acoustic='OfficeCeiling001', walltile='Tiles132A', marble='Marble012', paving='PavingStones038', paintwood='PaintedWood009C', wallpaper='Wallpaper002C', wood='Wood048', cloth='Fabric019', cloth2='Fabric031', rubber='Rubber004')
NEUTRAL = {'paint', 'carpet', 'greyplaster', 'cloth', 'cloth2', 'walltile'}     # kept as light grey so a tint fully decides the colour
def one(kv):
    n, src = kv; d = glob.glob(f'{A}/Textures/*/{src}')[0]; f = lambda *p: next((x for q in p for x in glob.glob(f'{d}/{q}')), None)
    c = f('*_Color.jpg', '*_diff_1k.jpg'); nm = f('*NormalGL.jpg', '*nor_gl_1k.jpg'); ms = f(f'{src}_MetallicSmoothness.png'); ao = f('*AmbientOcclusion.jpg', '*_ao_1k.jpg')
    im = Image.open(c).convert('RGB').resize((1024, 1024), Image.LANCZOS)
    if n in NEUTRAL: a = np.array(im.convert('L')).astype(float); a = (a-a.mean())/a.std()*min(a.std(), 20)+206; im = Image.fromarray(np.dstack([a]*3).clip(0, 255).astype('u1'))
    im.save(f'{T}/mat_{n}_c.webp', quality=78, method=4)
    Image.open(nm).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(f'{T}/mat_{n}_n.webp', quality=76, method=4)
    if ms:
        m = np.array(Image.open(ms).convert('RGBA').resize((512, 512), Image.LANCZOS)); a = np.array(Image.open(ao).convert('L').resize((512, 512), Image.LANCZOS)) if ao else np.full((512, 512), 255, 'u1')
        Image.fromarray(np.dstack([a, 255-m[..., 3], m[..., 0]])).save(f'{T}/mat_{n}_r.webp', quality=74, method=4)
    elif not os.path.exists(f'{T}/mat_{n}_r.webp'): Image.new('RGB', (64, 64), (255, 226, 0)).save(f'{T}/mat_{n}_r.webp')
    return n
def rgbe_read(p):
    b = open(p, 'rb').read(); i = b.index(b'\n\n')+2; j = b.index(b'\n', i); q = b[i:j].split(); h, w = int(q[1]), int(q[3]); o = j+1; out = np.zeros((h, w, 4), 'u1')
    for y in range(h):
        o += 4
        for c in range(4):
            x = 0
            while x < w:
                n = b[o]
                if n > 128: out[y, x:x+n-128, c] = b[o+1]; x += n-128; o += 2
                else: out[y, x:x+n, c] = np.frombuffer(b, 'u1', n, o+1); x += n; o += n+1
    e = np.ldexp(1., out[..., 3].astype(int)-136); return out[..., :3]*e[..., None]
def rgbe_write(p, im):
    h, w, _ = im.shape; m = im.max(2); f, e = np.frexp(np.maximum(m, 1e-32)); s = np.where(m < 1e-32, 0, f*256/np.maximum(m, 1e-32)); o = np.dstack([(im*s[..., None]).clip(0, 255), np.where(m < 1e-32, 0, e+128)]).astype('u1')
    with open(p, 'wb') as F:
        F.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y %d +X %d\n' % (h, w))
        for y in range(h):
            F.write(bytes([2, 2, w >> 8, w & 255]))
            for c in range(4):
                r = o[y, :, c]; x = 0
                while x < w:
                    k = x
                    while k < w and k-x < 127 and r[k] == r[x]: k += 1
                    if k-x > 2: F.write(bytes([128+k-x, int(r[x])])); x = k; continue
                    k = x
                    while k < w and k-x < 127 and not (k+2 < w and r[k] == r[k+1] == r[k+2]): k += 1
                    F.write(bytes([k-x])+r[x:k].tobytes()); x = k
def sky(kv):
    n, src = kv; im = rgbe_read(glob.glob(f'{A}/HDRIs/**/{src}*.hdr', recursive=True)[0]); im = im.reshape(im.shape[0]//2, 2, im.shape[1]//2, 2, 3).mean((1, 3)); rgbe_write(f'{H}/{n}.hdr', im); return n
def fabric(p):
    a = np.array(Image.open(p).convert('L')).astype(float); a = (a-a.mean())/max(1, a.std())*min(a.std(), 16)+206; Image.fromarray(np.dstack([a]*3).clip(0, 255).astype('u1')).save(p, quality=80)
def calm(n, k=.34):                                            # caps the mean saturation of woods and bricks that read as orange under warm light
    p = f'{T}/mat_{n}_c.webp'; a = np.array(Image.open(p).convert('RGB')).astype(float); g = a.mean(2, keepdims=True); s = np.mean((a.max(2)-a.min(2))/np.maximum(a.max(2), 1))
    if s > k: Image.fromarray((g+(a-g)*k/s).clip(0, 255).astype('u1')).save(p, quality=80)
if __name__ == '__main__':
    with Pool(4) as p:
        p.map(fabric, glob.glob(f'{T}/mat_fabric_*_c.webp')); [calm(n) for n in ('wall_walnut', 'wall_oak', 'floor_walnut', 'paintwood', 'wall_brick-red', 'wood', 'brick')]; print(len(p.map(one, SURF.items(), 1)), 'surfaces'); print(p.map(sky, dict(night='modern_buildings_night', dusk='highway_bridge_sunset', day='kloofendal').items(), 1))
