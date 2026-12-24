"""blender -b -P build_assets.py  → assets/models.glb(車頭朝 -Y,匯出後為 three.js 的 +Z)"""
import bpy, bmesh, math, os
import numpy as np
from mathutils import Euler, Matrix, Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
MATS = {}
def mat(name, hexc, rough=.6, metal=0, glow=0):
    if name in MATS: return MATS[name]
    c = [int(hexc[i:i+2], 16)/255 for i in (0, 2, 4)]
    c = [x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4 for x in c] + [1]
    m = MATS[name] = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = c
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if glow:
        b.inputs['Emission Color'].default_value = c
        b.inputs['Emission Strength'].default_value = glow
    return m

parts = []
def done(m, scale=(1,1,1), smooth=True, bevel=0, bseg=2):
    o = bpy.context.object
    o.scale = scale
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = bseg
        bpy.ops.object.modifier_apply(modifier='b')
    o.data.materials.clear(); o.data.materials.append(m)
    if smooth: bpy.ops.object.shade_smooth_by_angle(angle=math.radians(42))
    parts.append(o)
    return o
def ball(m, loc, s, seg=16, rot=(0,0,0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=max(6, seg//2), location=loc, rotation=rot)
    return done(m, s if isinstance(s, tuple) else (s,)*3)
def box(m, loc, s, bevel=.04, rot=(0,0,0), bseg=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    return done(m, s, bevel=bevel, bseg=bseg)
def cone(m, loc, r1, r2, h, rot=(0,0,0), seg=18, scale=(1,1,1)):
    bpy.ops.mesh.primitive_cone_add(vertices=seg, radius1=r1, radius2=r2, depth=h, location=loc, rotation=rot)
    return done(m, scale)
def cyl(m, loc, r, h, rot=(0,0,0), seg=18): return cone(m, loc, r, r, h, rot, seg)
def ring(m, loc, R, r, rot=(0,0,0), mseg=20, nseg=8):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=mseg, minor_segments=nseg, location=loc, rotation=rot)
    return done(m)
def finish(name, parent=None, loc=(0,0,0)):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    o = bpy.context.object; o.name = name; o.location = loc
    if parent: o.parent = parent
    parts.clear()
    return o

X90 = (math.pi/2, 0, 0); Y90 = (0, math.pi/2, 0)
dark = mat('rubber', '20202A', .88)
steel = mat('steel', 'D0D6DE', .25, .85); gunmetal = mat('gunmetal', '3B3E4B', .4, .7)
chrome = mat('chrome', 'EEF3FA', .12, .95); gold = mat('gold', 'F4B942', .3, .6)
white = mat('white', 'FFF6E8', .5); black = mat('black', '15131C', .3)
wood = mat('wood', '7A4A2B', .8); leather = mat('leather', '3A2428', .65)
lamp = mat('lamp', 'FFE29A', .2, 0, 4.5); tail = mat('tail', 'FF2E2E', .2, 0, 3.2)
glass = mat('glass', '9CE8FF', .1, .2)
scarf_red = mat('scarf_red', 'E8382F', .65); scarf_teal = mat('scarf_teal', '1FA59A', .65)

# ---- 程式畫的貼圖:u、v 皆 0–1,u 方向可重複 ----
def C(h): return np.array([int(h[i:i+2], 16)/255 for i in (0, 2, 4)])
def mix(a, b, t): return a+(b-a)*np.clip(t, 0, 1)[..., None]
def ss(a, b, x): t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)
def noise(u, v, fu, fv, seed=0):                                  # 可無縫重複的平滑雜訊
    g = np.random.default_rng(seed).random((fv, fu)); x, y = u*fu, v*fv; i, j = np.floor(x).astype(int), np.floor(y).astype(int); a, b = ss(0, 1, x-i), ss(0, 1, y-j)
    q = lambda p, r: g[(j+r) % fv, (i+p) % fu]
    return (q(0, 0)*(1-a)+q(1, 0)*a)*(1-b)+(q(0, 1)*(1-a)+q(1, 1)*a)*b
def tex(name, fn, w=512, h=256, rough=.6, metal=0, glow=0):
    if name in MATS: return MATS[name]
    m = mat(name, 'FFFFFF', rough, metal); u, v = np.meshgrid((np.arange(w)+.5)/w, (np.arange(h)+.5)/h)
    im = bpy.data.images.new(name, w, h); px = np.ones((h, w, 4), np.float32); px[..., :3] = np.clip(fn(u, v), 0, 1); im.pixels.foreach_set(px.ravel()); im.pack()
    t = m.node_tree; n = t.nodes.new('ShaderNodeTexImage'); n.image = im
    b = next(b for b in t.nodes if b.type == 'BSDF_PRINCIPLED'); t.links.new(n.outputs['Color'], b.inputs['Base Color'])
    if glow: t.links.new(n.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = glow
    return m

def grid(m, rows, urep=1, vs=None, wrap=True):                    # 點陣曲面 + UV;重合點自動併成三角
    k = len(rows[0]); n = len(rows); c = k if wrap else k-1; vs = vs or [i/(n-1) for i in range(n)]
    me = bpy.data.meshes.new('g'); me.from_pydata([p for r in rows for p in r], [], [(i*k+j, i*k+(j+1) % k, (i+1)*k+(j+1) % k, (i+1)*k+j) for i in range(n-1) for j in range(c)])
    uv = me.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv', [x for i in range(n-1) for j in range(c) for a, b in ((j, i), (j+1, i), (j+1, i+1), (j, i+1)) for x in (a/c*urep, vs[b])])
    b = bmesh.new(); b.from_mesh(me); bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(me); b.free()
    o = bpy.data.objects.new('g', me); bpy.context.scene.collection.objects.link(o); only(o); return done(m)
def lathe(m, prof, loc=(0,0,0), rot=(0,0,0), scale=(1,1,1), seg=20, urep=1, vs=None, flute=0):   # 旋轉成形,prof = [(半徑, z)]
    M = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
    return grid(m, [[M @ Vector((r*math.cos(j/seg*math.tau), r*math.sin(j/seg*math.tau), z+flute*r*(j % 2*2-1))) for j in range(seg)] for r, z in prof], urep, vs)
def tube(m, pts, r, seg=6):                                       # 沿折線的連續圓管;r 可逐點給
    pts = [Vector(p) for p in pts]; n = len(pts); rows = []; x = None
    for i, p in enumerate(pts):
        t = (pts[min(i+1, n-1)]-pts[max(i-1, 0)]).normalized(); x = (x or t.orthogonal()); x = (x-t*x.dot(t)).normalized(); y = t.cross(x); R = r[i] if isinstance(r, (list, tuple)) else r
        rows.append([p+(x*math.cos(a/seg*math.tau)+y*math.sin(a/seg*math.tau))*R for a in range(seg)])
    return grid(m, rows)
def face(m, p, d, r, seg=20):                                     # 平面圓片,貼圖正面投影
    q = Vector(d).to_track_quat('Z', 'Y'); r = r if isinstance(r, tuple) else (r, r); cs = [(math.cos(i/seg*math.tau), math.sin(i/seg*math.tau)) for i in range(seg)]
    o = mesh_part(m, [Vector(p)+q@Vector((a*r[0], b*r[1], 0)) for a, b in cs], [tuple(range(seg))])
    o.data.uv_layers.new(name='UVMap').data.foreach_set('uv', [x for l in o.data.loops for x in (.5+cs[l.vertex_index][0]*.5, .5+cs[l.vertex_index][1]*.5)]); return o

FACES = {'kart_bear': 2644, 'kart_cat': 3624, 'kart_magpie': 2736, 'kart_pangolin': 3136}      # 車手面數上限
TOTAL = {'kart_bear': 10428, 'kart_cat': 12964, 'kart_magpie': 9296, 'kart_pangolin': 10808}   # 整台(車+車手+四輪)面數上限
def tris(ps): return sum(len(f.vertices)-2 for p in ps for f in p.data.polygons)
def tire_tex(u, v):                                               # v:胎側 → 胎面 → 胎側;u 為一圈的 1/6
    c = mix(C('2B2B36')*np.ones((*u.shape, 3)), C('1C1C25'), noise(u, v, 24, 24)*.6); s = np.abs(v-.5)
    z = (u*3+np.abs(v-.5)*3.2) % 1; tread = s < .24
    c = np.where((tread & ((z < .2) | (s < .018) | (np.abs(s-.15) < .012)))[..., None], C('0B0B11'), c)
    c = np.where((tread & (z > .2) & (z < .29))[..., None], C('474754'), c)
    for a, h in ((.3, '4A4A58'), (.46, '4A4A58')): c = np.where((np.abs(s-a) < .008)[..., None], C(h), c)
    return np.where(((np.abs(s-.38) < .03) & (np.abs(u-.5) < .2) & ((u*30) % 1 < .62))[..., None], C('D8D3C4'), c)   # 胎側白字
def wheel(r, side, accent):
    lathe(tex('tire', tire_tex, 512, 256, .85), [(r*a, z) for a, z in ((.62, -.105), (.86, -.128), (1, -.08), (1, .08), (.86, .128), (.62, .105))], rot=Y90, seg=24, urep=6, vs=[0, .14, .27, .73, .86, 1])
    x = lambda z: side*z; out = Vector((side, 0, 0))
    lathe(chrome, [(r*.67, x(.106)), (r*.65, x(.132)), (r*.57, x(.125))], rot=Y90, seg=20)
    lathe(gunmetal, [(r*.57, x(.125)), (r*.54, x(.045)), (0, x(.045))], rot=Y90, seg=14); face(gunmetal, (x(-.1), 0, 0), -out, r*.64, 12)
    face(steel, (x(.055), 0, 0), out, r*.42, 12)                                                       # 煞車碟盤
    box(accent, (x(.07), r*.3, r*.24), (.05, r*.2, r*.34), 0, (.65, 0, 0))                             # 卡鉗
    for k in range(5): a = k*math.tau/5; box(chrome, (x(.108), math.cos(a)*r*.34, math.sin(a)*r*.34), (.035, r*.52, r*.15), 0, (a, 0, 0))
    dome(accent, (x(.12), 0, 0), out, (r*.21,)*2, .04, 10)

def kart(name, body, driver, accent=scarf_red):
    # 底盤、側裙、懸吊
    box(gunmetal, (0, 0, .28), (1.02, 2.15, .14), .03, bseg=1)
    for s in (-1, 1):
        box(accent, (s*.58, .02, .31), (.15, 1.0, .16), .045, bseg=2)          # 側裙
        tube(chrome, [(s*.67, -.46, .3), (s*.68, 0, .285), (s*.67, .4, .3)], .022, 6)
        cyl(gunmetal, (s*.52, -.75, .3), .035, .45, Y90, 8); cyl(gunmetal, (s*.54, .72, .34), .04, .48, Y90, 8)
        for k in range(3): ring(accent, (s*.49, -.75, .35+k*.045), .05, .014, mseg=8, nseg=4)                         # 前避震彈簧
        A = [math.radians(200-i*17) for i in range(11)]                         # 後輪擋泥板:圓弧斷面,邊緣內收
        grid(accent, [[Vector((s*.72+x, .72+math.cos(a)*R, .35+math.sin(a)*R)) for a in A] for x, R in ((-.145, .385), (-.12, .42), (0, .435), (.12, .42), (.145, .385))], wrap=False)
    # 賽車桶椅
    box(leather, (0, .32, .62), (.62, .52, .12), .04, bseg=1)
    box(leather, (0, .58, .92), (.58, .12, .56), .05, (math.radians(-14), 0, 0), bseg=2)
    for s in (-1, 1): box(accent, (s*.28, .54, .88), (.09, .18, .48), .035, (math.radians(-14), 0, 0), bseg=1)
    body()
    # 引擎、上翹喇叭排氣管、尾燈
    box(gunmetal, (0, .96, .48), (.52, .32, .26), .03, bseg=1)
    for k in range(4): box(steel, (0, 1.13, .40+k*.05), (.36, .03, .022), 0)                                           # 散熱片
    for s in (-1, 1):
        tube(chrome, [(s*.3, .9, .44), (s*.34, 1.08, .46), (s*.37, 1.26, .53), (s*.385, 1.36, .59)], [.06, .062, .066, .098], 12)
        d = Vector((s*.015, .1, .06)).normalized(); face(black, Vector((s*.383, 1.345, .582)), d, .086, 12)
        lathe(chrome, [(0, .13), (.075, .11), (.125, .0), (.132, -.045), (.108, -.045), (.1, -.02)], (s*.4, -1.17, .54), (-math.pi/2, 0, 0), seg=16)   # 頭燈燈杯
        dome(lamp, (s*.4, -1.19, .54), Vector((0, -1, 0)), (.105, .105), .055, 14); cyl(gunmetal, (s*.4, -1.1, .4), .03, .16, seg=6)
        dome(tail, (s*.41, 1.085, .37), Vector((0, 1, 0)), (.085, .05), .035, 10); ring(chrome, (s*.41, 1.085, .37), .078, .014, X90, 10, 4)
    # 雙管保險桿
    for z, r in ((.25, .05), (.38, .036)): tube(chrome, [(-.64, -1.08, z), (-.54, -1.23, z), (-.2, -1.29, z), (.2, -1.29, z), (.54, -1.23, z), (.64, -1.08, z)], r, 8)
    for s in (-1, 1): tube(steel, [(s*.26, -1.285, .24), (s*.26, -1.285, .39)], .028, 6); ball(dark, (s*.64, -1.08, .25), .062, 8); ball(dark, (s*.64, -1.08, .38), .046, 6)
    # 方向盤組
    cyl(gunmetal, (0, -.30, .86), .032, .44, (math.radians(58), 0, 0), 10)
    ring(dark, (0, -.16, .98), .19, .034, (math.radians(58), 0, 0), 18, 8)
    cyl(gold, (0, -.16, .98), .055, .04, (math.radians(58), 0, 0), 10)
    for a in (0, 2.1, -2.1):
        box(steel, (math.sin(a)*.09, -.16, .98-math.cos(a)*.05), (.03, .025, .15), .005, (math.radians(58), a, 0), bseg=1)
    n = len(parts); driver(); t = tris(parts[n:]); assert t <= FACES[name], '車手超過面數上限'; car = tris(parts)-t; root = finish(name)
    wt = 0
    for n, x, y, r in (('FL',.68,-.75,.29),('FR',-.68,-.75,.29),('BL',.72,.72,.35),('BR',-.72,.72,.35)):
        wheel(r, 1 if x > 0 else -1, accent); wt += tris(parts); finish(f'wheel_{n}_{name}', root, (x, y, r))
    print(name, '面數 車', car, '車手', t, '輪', wt, '共', car+t+wt, '/', TOTAL[name]); assert car+t+wt <= TOTAL[name], '整台超過面數上限'

# ---- 四台精緻小吃車 ----
def bamboo_tex(u, v):                                             # 竹片直編;u 為一圈的 1/4
    k = 12; i = np.floor(u*k).astype(int); f = u*k % 1; tone = np.random.default_rng(3).random(k)[i % k]
    c = mix(C('C98F4B')*np.ones((*u.shape, 3)), C('F0CC8C'), tone*.75+.25*noise(u, v, 96, 3)); r = np.floor(v*4).astype(int)
    c = c*(1-.32*((i+r) % 2 == 0)*ss(.0, .5, np.abs(v*4 % 1-.5)))[..., None]                                          # 上下交錯的編織陰影
    return c*(.45+.55*ss(0, .14, f)*ss(0, .14, 1-f))[..., None]
def mat_tex(u, v):                                                # 蒸籠蓋的十字竹編
    n = 13; a, b = u*n % 1, v*n % 1; h = (np.floor(u*n)+np.floor(v*n)) % 2 == 0; e = np.where(h, np.minimum(a, 1-a), np.minimum(b, 1-b)); w = np.where(h, np.minimum(b, 1-b), np.minimum(a, 1-a))
    c = np.where(h[..., None], C('E3B570'), C('C68E4B')); c = c*(.55+.45*ss(0, .16, e)*ss(-.1, .3, w))[..., None]*(.9+.2*noise(u, v, 40, 40))[..., None]
    return c*(1-.35*ss(.8, 1, np.hypot(u-.5, v-.5)*2))[..., None]
def bun_tex(u, v):                                                # 小籠包旋轉褶子
    p = np.abs(((u*14+v*2.2) % 1)-.5)*2; k = ss(.25, .55, v)
    c = mix(C('FFF4E2')*np.ones((*u.shape, 3)), C('C9A27C'), k*ss(.55, 1, p)*.8); c = mix(c, C('FFFFFF'), k*ss(.5, 0, p)*.7)
    return c*(.78+.22*ss(0, .25, v))[..., None]
def leaf_tex(u, v): a = np.abs((u*9 % 1)-.5)*2; return mix(mix(C('4E9A45')*np.ones((*u.shape, 3)), C('A9D86F'), v*.8+.3*noise(u, v, 30, 8)), C('DDF0AE'), ss(.86, .97, a)*(1-v*.5))
def steamer():                                                    # 蒸籠車(竹編雙層籠 + 紅繩 + 高麗菜葉 + 三顆摺紋小籠包)
    d = mat('bamboo_dark', '96632E', .8); rope = mat('rope', 'C8352A', .85); sc = (.86, 1.24, 1); L = (0, .06, 0); w = tex('bamboo', bamboo_tex, rough=.75)
    for z in (.37, .61): lathe(w, [(.785, z), (.785, z+.22)], L, scale=sc, seg=28, urep=4)
    for z in (.37, .60, .83): lathe(d, [(.77, z-.035), (.82, z-.03), (.835, z), (.82, z+.03), (.74, z+.035)], L, scale=sc, seg=28)
    face(tex('bamboo_mat', mat_tex, 512, 512, .75), (0, .06, .845), (0, 0, 1), (.655, .945), 28)
    for i in range(8):                                            # 綁繩
        a = (i+.5)/8*math.tau; p = Vector((math.cos(a)*.835*.86, .06+math.sin(a)*.835*1.24, 0))
        for z in (.37, .60, .83): tube(rope, [p*.98+Vector((0, 0, z-.05)), p*1.012+Vector((0, 0, z)), p*.98+Vector((0, 0, z+.05))], .022, 5)
    for s in (-1, 1): tube(d, [(s*.66, -.08, .55), (s*.77, -.04, .6), (s*.8, .06, .62), (s*.77, .16, .6), (s*.66, .2, .55)], .028, 7)   # 竹提把
    lathe(tex('cabbage', leaf_tex, 512, 128, .65), [(0, .86), (.32, .865), (.49, .89), (.56, .93)], (0, -.58, 0), (0, 0, 0), (1, .9, 1), 22, flute=.035)
    for x, y in ((-.24, -.52), (.24, -.52), (0, -.78)):
        lathe(tex('bun', bun_tex, 512, 256, .5), [(.17, .87), (.215, .93), (.2, 1.01), (.145, 1.075), (.07, 1.11), (.05, 1.135), (.055, 1.155), (0, 1.15)], (x, y, 0), seg=18)
    lathe(white, [(0, .85), (.09, .85), (.125, .9), (.115, .905), (.085, .88)], (.5, -.18, 0), seg=14); face(mat('chili_oil', 'C8281B', .15), (.5, -.18, .884), (0, 0, 1), .09, 12)
    for s in (-1, 1): tube(wood, [(-.52+s*.025, -.42, .875), (-.47+s*.02, .2, .885)], .015, 5)                         # 竹筷

def paw(c, x, y, s, h):                                           # 貓掌圖案,y 為上
    for a, b, rx, ry in ((0, -.25, .5, .4), (-.58, .22, .2, .26), (-.22, .55, .2, .27), (.22, .55, .2, .27), (.58, .22, .2, .26)):
        c = mix(c, C(h), ss(1.06, .94, np.hypot((x-a*s)/(rx*s), (y-b*s)/(ry*s))))
    return c
def cup_tex(u, v):                                                # 黑糖虎紋杯身;v:車尾 → 車頭
    c = mix(C('E9BC8D')*np.ones((*u.shape, 3)), C('C98A57'), noise(u, v, 6, 4)*.6); f = 1-v
    drip = noise(u, v*0, 17, 1, 5)*.55+noise(u, v*0, 41, 1, 6)*.2; c = mix(c, C('6A3216'), ss(.1, -.04, f-.12-drip+.06*np.sin(u*math.tau*9+v*14)))
    c = mix(c, C('3E1B0D'), ss(.22, .0, f))
    b = np.abs(v-.52); c = np.where((b < .15)[..., None], C('FFF3DD')*(.94+.06*noise(u, v, 60, 60))[..., None], c)
    c = np.where((np.abs(b-.122) < .008)[..., None], C('1FA59A'), c); z = (u*28 % 1); c = np.where((np.abs(b-.1) < .012*np.abs(z-.5)*2)[..., None], C('1FA59A'), c)
    for q, sg in ((0, 1), (.5, -1)): c = paw(c, (v-.52)*1.86*sg, ((u-q+.5) % 1-.5)*3.1*sg, .17, 'F2698F')
    return c
def film_tex(u, v):                                               # 封膜:放射條紋 + 貓掌
    x, y = (u-.5)*2, (v-.5)*2; r = np.hypot(x, y); k = (np.arctan2(y, x)/math.tau*18) % 1
    c = np.where(((k < .5) & (r > .62))[..., None], C('FF8FAE'), C('FFF6EA')); c = np.where((np.abs(r-.62) < .025)[..., None], C('E8527E'), c); return paw(c, x, y+.03, .5, 'F2698F')
def straw_tex(u, v): return np.where(((u+v*5) % 1 < .5)[..., None], C('FF5C8A'), C('FFF6E8'))
def boba():                                                       # 珍奶車(黑糖虎紋杯身 + 貓掌封膜 + 珍珠 + 條紋吸管)
    pearl = mat('pearl', '22120E', .15); film = tex('film', film_tex, 512, 512, .35); R = lambda y: .425+.145*(y+.88)/1.86
    lathe(tex('cup', cup_tex, 1024, 512, .25), [(.57, -.93), (.52, -.3), (.472, .3), (.425, .93)], (0, .05, .64), X90, seg=30)
    for y in (.29, -.27): ring(gold, (0, y-.07, .64), R(y-.07)+.004, .017, X90, 26, 5)
    for y, r in ((.99, .565), (-.89, .43)): lathe(white, [(r-.04, -.045), (r+.03, -.04), (r+.05, 0), (r+.03, .04), (r-.04, .045)], (0, y, .64), X90, seg=26)
    face(film, (0, 1.02, .64), (0, 1, 0), .54, 26); face(film, (0, -.925, .64), (0, -1, 0), .41, 24)
    for i in range(30):                                           # 黏在杯壁的黑糖珍珠
        a = i*2.4; y = -.8+(i % 12)*.042+(i % 5)*.012
        if math.sin(a) > -.8: d = Vector((math.cos(a), 0, math.sin(a))); dome(pearl, d*(R(y)-.015)+Vector((0, y, .64)), d, (.066+.01*(i % 3),)*2, .075, 9)
    for ix, iy, iz in ((-.2, .66, 1.08), (.12, .8, 1.09), (-.06, .84, 1.12)): box(glass, (ix, iy, iz), (.17, .17, .17), .025, (.4, .6, .2+ix), bseg=1)
    o = Vector((.34, .92, 1.24)); rt = (math.radians(-26), 0, 0); lathe(tex('straw', straw_tex, 128, 256, .35), [(.077, -.69), (.077, .69)], o, rt, seg=14); d = Euler(rt).to_matrix() @ Vector((0, 0, 1))
    ring(white, o+d*.69, .072, .014, rt, 14, 5); face(black, o+d*.685, d, .07, 12)

def crust(u, v, s=1):                                             # 烘烤酥皮底色:焦斑 + 細孔
    n = noise(u, v, 7, 7, 1)*.6+noise(u, v, 19, 19, 2)*.4; c = mix(C('F6C66B')*np.ones((*u.shape, 3)), C('D08A35'), ss(.35, .85, n)); return mix(c, C('A4621F'), ss(.8, .95, noise(u, v, 90, 90, 4))*.7)
def top_tex(u, v):
    c = crust(u, v); e = np.minimum(np.minimum(u, 1-u), np.minimum(v, 1-v)*1.7); c = mix(c, C('A8601F'), ss(.12, 0, e)*.8)
    x, y = u*8+v*13, u*8-v*13; g = np.minimum(np.abs(x % 1-.5), np.abs(y % 1-.5)); c = mix(c, C('9C5A1E'), ss(.075, .03, g)*.85); c = mix(c, C('FFE09A'), ss(.05, .02, np.abs(g-.11))*.5)     # 菱格壓紋
    r = np.random.default_rng(8)                                  # 白芝麻
    for _ in range(90):
        a, b, t = r.random(3); dx, dy = (u-a)*1.16, (v-b)*1.96; t *= 3.14; p, q = dx*math.cos(t)+dy*math.sin(t), dy*math.cos(t)-dx*math.sin(t); c = mix(c, C('FFF5DC'), ss(1.1, .8, np.hypot(p/.02, q/.011)))
    return c
def side_tex(u, v):                                               # 側面:酥皮 / 垂流內餡 / 酥皮
    c = crust(u, v)*(.75+.25*ss(0, .2, v))[..., None]; low = .5-.24*noise(u, v*0, 9, 1, 7)**1.5; j = ss(low-.02, low+.02, v)*ss(.66, .62, v)
    c = mix(c, C('8A4A17'), ss(low-.07, low, v)*ss(.72, .64, v)*.7); return mix(c, mix(C('E8791E')*np.ones((*u.shape, 3)), C('FFC04A'), ss(.5, .9, noise(u, v, 14, 6, 9))+ss(.05, 0, np.abs(v-.59))*.7), j)
def paper_tex(u, v): c = np.where((u % 1 < .5)[..., None], C('D93A2B'), C('F4B942')); return c*(.7+.3*ss(0, .4, v))[..., None]
def pineapple():                                                  # 鳳梨酥車(菱格芝麻酥皮 + 爆漿內餡 + 皺褶紙托 + 鳳梨冠葉)
    jam = mat('jam', 'E8791E', .22); leaf = mat('leaf', '389C56', .55); leaf_d = mat('leaf_d', '246B39', .6)
    o = box(tex('crust_top', top_tex, 512, 1024, .7), (0, .05, .65), (1.16, 1.96, .48), .12, bseg=3); o.data.materials.append(tex('crust_side', side_tex, 1024, 256, .6))
    uv = o.data.uv_layers.active or o.data.uv_layers.new(name='UVMap')
    for f in o.data.polygons:
        up = f.normal.z > .5; f.material_index = 0 if up else 1
        for i in f.loop_indices: x, y, z = o.data.vertices[o.data.loops[i].vertex_index].co; uv.data[i].uv = ((x+.58)/1.16, (y+.93)/1.96) if up else ((y if abs(f.normal.x) > abs(f.normal.y) else x)+.5, (z-.41)/.48)
    for i in range(14):                                           # 垂流的鳳梨餡
        s = 1 if i % 2 else -1; h = .05+.03*((i*7) % 3); dome(jam, (s*.578, -.72+(i//2)*.25+.06*(i % 2), .66-h*.6), Vector((s, 0, 0)), (.05, .06+h), .04, 9)
    for x, h in ((-.36, .09), (-.12, .13), (.16, .07), (.36, .11)): dome(jam, (x, -.928, .66-h*.6), Vector((0, -1, 0)), (.055, .05+h), .04, 9)
    P = []                                                        # 皺褶紙托
    for (x0, y0), (x1, y1), n in (((-.6, -.96), (.6, -.96), 14), ((.6, -.96), (.6, 1.06), 22), ((.6, 1.06), (-.6, 1.06), 14), ((-.6, 1.06), (-.6, -.96), 22)): P += [(x0+(x1-x0)*i/n, y0+(y1-y0)*i/n) for i in range(n)]
    def skirt(z, k): return [Vector((x*(k+.022*(i % 2)), .05+(y-.05)*(k+.012*(i % 2)), z)) for i, (x, y) in enumerate(P)]
    grid(tex('paper', paper_tex, 64, 64, .6), [skirt(.34, .95), skirt(.52, 1.03)], len(P)//2)
    for k, (n, rad, H) in enumerate(((7, .3, .42), (6, .19, .58), (4, .08, .7))):                                      # 三層鳳梨冠葉
        for i in range(n):
            a = (i+k*.5)/n*math.tau; d = Vector((math.cos(a), math.sin(a)*.62, 0)); b = Vector((0, .93, .84))
            strip(lambda t, m=(leaf_d if k == 0 else leaf): m, [b+d*(.06+rad*(t/4)**1.5)+Vector((0, .1*(t/4), H*(t/4)-.12*(t/4)**3)) for t in range(5)], lambda t: .125*(1-t)**.7+.008, (-d.y, d.x, 0), .035)

def bowl_tex(u, v):                                               # 青花瓷:碗腹海浪紋 + 上下雙線;u 為一圈的 1/6
    B, W = C('2454B8'), C('F7FAFF'); c = W*np.ones((*u.shape, 3)); a, b = .36, .66; y = (v-a)/(b-a)*4
    for k in range(5, -2, -1):                                    # 由上往下疊的魚鱗狀波浪
        d = np.hypot(((u*3+(k % 2)*.5) % 1-.5)*2, (y-k)*.9); i = (d < 1) & (y > k-.0); s = np.where((d*3.2 % 1 < .42)[..., None], B, W); c = np.where(i[..., None], s, c)
    c = np.where(((v < a) | (v > b+.01))[..., None], W, c)
    for p, w in ((.335, .012), (.36, .005), (.67, .006), (.70, .016), (.765, .018)): c = np.where((np.abs(v-p) < w)[..., None], B, c)
    return c
def mango():                                                      # 芒果冰車(青花瓷碗 + 綿密雪花冰 + 芒果丁 + 淋醬煉乳 + 湯匙尾翼)
    mgo = mat('mango', 'FFB01F', .22); syrup = mat('syrup', 'FF9614', .12); milk = mat('milk', 'FFF5DC', .18)
    prof = [(0, .30), (.42, .30), (.45, .36), (.6, .46), (.73, .62), (.81, .8), (.84, .84), (.82, .87), (.76, .85), (.66, .74)]
    n = [0]
    for (a, b), (c, d) in zip(prof, prof[1:]): n.append(n[-1]+math.hypot(c-a, d-b))
    lathe(tex('porcelain', bowl_tex, 512, 512, .15), prof, (0, .05, 0), scale=(.86, 1.24, 1), seg=30, urep=6, vs=[x/n[-1] for x in n])
    k = len(parts); ball(white, (0, .1, .72), (.6, .86, .13), 24); ball(white, (0, -.56, .86), (.43, .34, .27), 20)
    for i in range(46): a = i*2.399; r = math.sqrt((i+.5)/46); ball(white, (math.cos(a)*r*.44, -.56+math.sin(a)*r*.34, .84+.3*math.sqrt(max(0, 1-r*r))), .065+.025*(i % 3), 8)
    fuse(k, 'snow_ice', 900, 'F4FBFF', [(blob((0, -.58, 1.14), (.4, .32, .2), .9), 'FFC75A'), (blob((0, .1, .74), (.7, 1, .05), 1), 'D5ECFF')], .05, 256)
    for i in range(11): a = i*2.399+.4; r = .16+.22*math.sqrt(i/11); box(mgo, (math.cos(a)*r, -.57+math.sin(a)*r*.8, 1.2-r*r*1.5), (.135, .135, .12), .022, (a, a*.7, a*1.3), bseg=1)
    for m, z, rad, L in ((syrup, 1.245, .03, ((-2.2, .36), (-1.2, .4), (-.2, .36), (.9, .34), (2.4, .35))), (milk, 1.265, .024, ((-1.7, .4), (-.7, .37), (-2.8, .35)))):
        for a, l in L: tube(m, [(math.cos(a)*r, -.57+math.sin(a)*r*.8, z-r*r*1.6) for r in (.04, .16, .27, l)], [rad, rad, rad*1.1, rad*1.4], 6)
    ball(mgo, (0, -.57, 1.29), (.14, .14, .13), 12)
    for s in (-1, 1): dome(mat('mint', '36A852', .5), (s*.06, -.57, 1.42), Vector((s*.5, -.3, 1)).normalized(), (.075, .045), .02, 8)
    tube(chrome, [(.42, .66, .8), (.44, .84, 1.08), (.45, .98, 1.32)], [.022, .026, .034], 8)                          # 湯匙尾翼
    lathe(chrome, [(0, -.05), (.09, -.035), (.15, .01), (.16, .02), (.14, .02), (0, -.03)], (.46, 1.06, 1.47), (math.radians(70), 0, 0), (.85, 1.25, 1), 14)

# ---- 四位精緻車手:高面數融合成一體並畫花紋 → 烘成貼圖 → 貼到低面數身體 ----
def lin(h):
    c = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    return [x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4 for x in c]
def blob(c, r, soft=.12):                                         # 橢球遮罩:中心 1 → 邊緣 0
    return lambda p: max(0, min(1, (1-math.sqrt(sum(((p[i]-c[i])/r[i])**2 for i in range(3))))/soft + .5))
def line(a, b, r, soft=.35):                                      # 線段遮罩(條紋)
    a, b = Vector(a), Vector(b); ab = b-a; L = ab.length_squared
    return lambda p: max(0, min(1, (1-(p-a-ab*max(0, min(1, (p-a).dot(ab)/L))).length/r)/soft + .5))
def mirror(f):
    for s in (-1, 1): f(s)
def limb(pts, rs):                                                # 沿折線排球,之後融合
    for (p, q), (a, b) in zip(zip(pts, pts[1:]), zip(rs, rs[1:])):
        p, q = Vector(p), Vector(q); n = max(2, int((q-p).length/(min(a, b)*.45)))
        for i in range(n+1): ball(white, p.lerp(q, i/n), a+(b-a)*i/n, 12)
def only(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def fuse(start, name, faces, base, masks, fuzz=.14, size=512):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts[start:]: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[start]; bpy.ops.object.join()
    hi = bpy.context.object; del parts[start:]
    def mod(o, kind, **k):
        m = o.modifiers.new('m', kind)
        for a, v in k.items(): setattr(m, a, v)
        only(o); bpy.ops.object.modifier_apply(modifier='m')
    mod(hi, 'REMESH', mode='VOXEL', voxel_size=.024); mod(hi, 'SMOOTH', iterations=7, factor=.5)
    lo = hi.copy(); lo.data = hi.data.copy(); bpy.context.scene.collection.objects.link(lo)
    mod(lo, 'TRIANGULATE'); mod(lo, 'DECIMATE', ratio=faces/len(lo.data.polygons), use_symmetry=True, symmetry_axis='X')
    mod(hi, 'SUBSURF', subdivision_type='SIMPLE', levels=1); only(hi); bpy.ops.object.shade_smooth()
    # 高面數:花紋頂點色 × 毛絨雜訊 × 縫隙陰影
    col = hi.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); b = lin(base); ps = [(f, lin(h)) for f, h in masks]; out = []
    for v in hi.data.vertices:
        c = b
        for f, k in ps:
            w = f(v.co)
            if w > 0: c = [x+(y-x)*w for x, y in zip(c, k)]
        out += (*c, 1)
    col.data.foreach_set('color', out)
    m = bpy.data.materials.new('hi_'+name); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N, K = t.nodes.new, t.links.new
    ca = N('ShaderNodeVertexColor'); ca.layer_name = 'Col'; ao = N('ShaderNodeAmbientOcclusion'); ao.only_local = True; ao.inputs['Distance'].default_value = .16; ao.samples = 16
    nz = N('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 38; g = N('ShaderNodeNewGeometry'); K(g.outputs['Position'], nz.inputs['Vector'])
    r1 = N('ShaderNodeMapRange'); r1.inputs['To Min'].default_value = .5; K(ao.outputs['AO'], r1.inputs['Value'])
    r2 = N('ShaderNodeMapRange'); r2.inputs['From Min'].default_value = .3; r2.inputs['From Max'].default_value = .7; r2.inputs['To Min'].default_value = 1-fuzz; r2.inputs['To Max'].default_value = 1+fuzz; K(nz.outputs['Fac'], r2.inputs['Value'])
    mu = N('ShaderNodeMath'); mu.operation = 'MULTIPLY'; K(r1.outputs[0], mu.inputs[0]); K(r2.outputs[0], mu.inputs[1])
    sc = N('ShaderNodeVectorMath'); sc.operation = 'SCALE'; K(ca.outputs['Color'], sc.inputs[0]); K(mu.outputs[0], sc.inputs['Scale'])
    em = N('ShaderNodeEmission'); K(sc.outputs[0], em.inputs['Color']); K(em.outputs[0], N('ShaderNodeOutputMaterial').inputs['Surface'])
    hi.data.materials.clear(); hi.data.materials.append(m)
    # 低面數:展 UV、烘焙
    lm = mat(name, 'FFFFFF', .8); im = bpy.data.images.new(name, size, size); tx = lm.node_tree.nodes.new('ShaderNodeTexImage'); tx.image = im
    lo.data.materials.clear(); lo.data.materials.append(lm); only(lo); bpy.ops.object.shade_smooth()
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=.012); bpy.ops.object.mode_set(mode='OBJECT')
    lm.node_tree.nodes.active = tx; s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 8
    hi.select_set(True); bpy.ops.object.bake(type='EMIT', use_selected_to_active=True, cage_extrusion=.05, max_ray_distance=.12, margin=8)
    lm.node_tree.links.new(tx.outputs['Color'], next(n for n in lm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color']); im.pack()
    bpy.data.objects.remove(hi); parts.append(lo)

def mesh_part(m, verts, faces):
    me = bpy.data.meshes.new('p'); me.from_pydata(verts, [], faces); o = bpy.data.objects.new('p', me)
    bpy.context.scene.collection.objects.link(o); only(o); return done(m)
def dome(m, p, d, r, h=.03, seg=12):                              # 貼在表面的半圓蓋:3×seg 面
    q = d.to_track_quat('Z', 'Y'); p = Vector(p)
    v = [p+q@Vector((math.cos(i/seg*math.tau)*r[0]*k, math.sin(i/seg*math.tau)*r[1]*k, z)) for k, z in ((1, 0), (.72, h*.72)) for i in range(seg)]+[p+q@Vector((0, 0, h))]
    return mesh_part(m, v, [(i, (i+1) % seg, seg+(i+1) % seg, seg+i) for i in range(seg)]+[(seg+i, seg+(i+1) % seg, 2*seg) for i in range(seg)])
def strip(mf, pts, w, side=(1, 0, 0), th=.03):                    # 沿路徑的布條/羽毛;mf(t) 選材質
    pts = [Vector(p) for p in pts]; n = len(pts); side = Vector(side); rows = []
    for i, p in enumerate(pts):
        up = side.cross((pts[min(i+1, n-1)]-pts[max(i-1, 0)]).normalized()).normalized()*th/2; h = side*w(i/(n-1))/2; rows.append((p-h, p+up, p+h, p-up))
    for i in range(n-1): mesh_part(mf(i/(n-1)), [*rows[i], *rows[i+1]], [(a, (a+1) % 4, 4+(a+1) % 4, 4+a) for a in range(4)]+([(4, 5, 6, 7)] if i == n-2 else []))
def thin(m, pts, r):                                              # 細線(嘴、鬍鬚)
    for p, q in zip(pts, pts[1:]):
        p, q = Vector(p), Vector(q); bpy.ops.mesh.primitive_cylinder_add(vertices=4, radius=r, depth=(q-p).length*1.1, end_fill_type='NOTHING', location=(p+q)/2, rotation=(q-p).to_track_quat('Z', 'Y').to_euler()); done(m)

HC, HR = Vector((0, .16, 1.62)), (.41, .37, .37)                  # 頭部中心與半徑
def on_head(yaw, pitch, k=1.0):                                   # 頭部表面點;yaw 0 = 正前方(-Y)
    d = Vector((math.sin(yaw)*math.cos(pitch), -math.cos(yaw)*math.cos(pitch), math.sin(pitch)))
    return HC + d*k/math.sqrt(sum((d[i]/HR[i])**2 for i in range(3))), d
shine = mat('shine', 'FFFFFF', .2, 0, .6); claw = mat('claw', 'F3E6CF', .5)
def big_eyes(iris, yaw=.42, pitch=.06, r=.1, rim=None, k=.97):
    for s in (-1, 1):
        p, d = on_head(s*yaw, pitch, k); d = (d + Vector((0, -.5, 0))).normalized(); q = p-Vector((s*.012, 0, 0))
        if rim: dome(rim, p-d*.01, d, (r*1.24, r*1.32), .03)
        dome(white, p, d, (r, r*1.12), .035, 14); dome(iris, q+d*.018, d, (r*.8, r*.92), .028); dome(black, q+d*.032, d, (r*.5, r*.62), .02, 10)
        dome(shine, q+d*.048+Vector((-.03, 0, .036)), d, (r*.22,)*2, .008, 6); dome(shine, q+d*.048+Vector((.026, 0, -.03)), d, (r*.12,)*2, .006, 5)
def arms(r=.095, hand=.115):                                      # 雙手握方向盤
    mirror(lambda s: limb([(s*.27, .2, 1.16), (s*.39, -.02, 1.02), (s*.2, -.19, 1.02)], [r*1.1, r, hand*.9]))
    mirror(lambda s: ball(white, (s*.19, -.2, 1.03), hand, 12))
def claws(): mirror(lambda s: [cone(claw, (s*.19+x, -.325, 1.0), .02, .004, .06, X90, 5) for x in (-.055, 0, .055)])
def scarf(m):                                                     # 圍巾:布結與向後飄的兩條尾端
    o = ring(m, (0, .17, 1.27), .275, .078, mseg=16, nseg=6)
    ball(m, (.16, .43, 1.28), .08, 8)
    for k, (dx, dz) in enumerate(((.05, .12), (.24, -.02))): strip(lambda t: m, [(.16+dx*t/6, .43+.6*t/6, 1.28+dz*t/6+math.sin(t*1.2+k*1.6)*.045) for t in range(7)], lambda t: .13+.05*t)
def goggles(band_mat, rim_mat, yaw=.36, pitch=.74, k=1.03):       # 護目鏡推到額頭上
    n = 20; v = []
    for i in range(n):
        p, d = on_head(i/n*math.tau, .6+.12*math.cos(i/n*math.tau), k); v += [p-d*.02+Vector((0, 0, .04)), p+d*.012, p-d*.02-Vector((0, 0, .04))]
    mesh_part(band_mat, v, [(a*3+b, a*3+b+1, (a+1) % n*3+b+1, (a+1) % n*3+b) for a in range(n) for b in (0, 1)])
    for s in (-1, 1): p, d = on_head(s*yaw, pitch, k); dome(rim_mat, p, d, (.125, .115), .045, 14); dome(glass, p+d*.022, d, (.1, .09), .035)

def bear():                                                       # 台灣黑熊:胸前 V、紅圍巾
    n = len(parts); tan = 'D9A871'; V = 'FFF3DC'
    ball(white, HC, HR); mirror(lambda s: ball(white, (s*.21, .06, 1.5), .2)); ball(white, (0, -.17, 1.51), (.18, .16, .135))
    mirror(lambda s: ball(white, (s*.31, .2, 1.93), (.145, .08, .145)))
    ball(white, (0, .26, .98), (.36, .31, .38)); arms(.115, .13); ball(white, (0, .57, .92), .1)
    P = [(blob((0, -.27, 1.5), (.2, .2, .15), .3), tan)]
    for s in (-1, 1): P += [(blob((s*.31, .1, 1.94), (.09, .08, .09), .5), '8A625A'), (line((0, -.05, .98), (s*.24, 0, 1.2), .06), V),
                            (blob((s*.17, -.16, 1.8), (.07, .1, .035), .6), '625C6E'), (blob((s*.3, -.14, 1.5), (.075, .12, .05), .9), 'B4585C')]
    fuse(n, 'fur_bear', 1800, '302D3A', P)
    dome(black, (0, -.315, 1.565), Vector((0, -1, .25)), (.07, .05), .045); dome(shine, (-.022, -.353, 1.588), Vector((0, -1, .5)), (.016, .01), .005, 5)
    thin(black, [(0, -.335, 1.53), (0, -.33, 1.475)], .011); mirror(lambda s: thin(black, [(0, -.33, 1.475), (s*.035, -.32, 1.452), (s*.075, -.295, 1.462)], .011))
    claws(); big_eyes(mat('iris_bear', '9A602C', .25), .44, .16, .092); scarf(scarf_red)

def leopard_cat():                                                # 石虎:額頭白線、耳後白斑、環紋大尾
    n = len(parts); dk, cr = '5A3A22', 'FFF4E0'
    ball(white, HC, HR); mirror(lambda s: ball(white, (s*.2, .02, 1.49), .19)); mirror(lambda s: ball(white, (s*.07, -.2, 1.495), (.1, .1, .08)))
    for s in (-1, 1):
        for i in range(6): ball(white, (s*(.25+i*.012), .2, 1.86+i*.045), (.13-i*.018, .075-i*.006, .06), 12)
    ball(white, (0, .26, .98), (.31, .28, .37)); arms()
    tail = [Vector(p) for p in ((0, .5, .86), (-.12, .78, .95), (-.3, .92, 1.2), (-.36, .86, 1.5), (-.28, .8, 1.72))]; limb(tail, [.09, .1, .115, .12, .09])
    P = [(blob((0, -.05, .95), (.2, .2, .32), .4), cr), (blob((0, -.22, 1.45), (.22, .18, .12), .4), cr)]
    for s in (-1, 1):
        P += [(line((s*.075, -.2, 1.68), (s*.09, .0, 1.98), .032), cr), (line((s*.035, -.22, 1.72), (s*.03, .1, 2.0), .02), dk), (line((s*.14, -.16, 1.76), (s*.16, .1, 1.98), .025), dk),
              (line((s*.27, -.12, 1.56), (s*.42, .1, 1.5), .026), dk), (line((s*.24, -.13, 1.47), (s*.38, .08, 1.4), .024), dk), (blob((s*.28, .12, 1.95), (.07, .08, .1), .5), 'E9A7A0'),
              (blob((s*.28, .29, 1.94), (.13, .09, .16), .3), dk), (blob((s*.28, .31, 1.94), (.06, .09, .06), .4), cr)]
        for y, z in ((.42, 1.75), (.5, 1.6), (.4, 1.46)): P.append((blob((s*(.17 if z > 1.5 else .24), y, z), (.055, .08, .045), .5), dk))
        for x, y, z in ((.12, .53, 1.14), (.2, .5, .96), (.09, .56, .92), (.33, .28, 1.02), (.34, .12, 1.12), (.37, 0, 1.06)): P.append((blob((s*x, y, z), (.05, .07, .04), .5), dk))
    for t in (.25, .42, .58, .74, .9): k = t*4; j = min(int(k), 3); P.append((blob(tail[j].lerp(tail[j+1], k-j), (.16, .16, .055), .4), dk))
    fuse(n, 'fur_cat', 2780, 'CFA063', P)
    dome(mat('nose', 'E0726B', .4), (0, -.295, 1.545), Vector((0, -1, .3)), (.045, .032), .03, 10)
    for s in (-1, 1):
        thin(black, [(0, -.315, 1.52), (s*.03, -.31, 1.485), (s*.07, -.295, 1.495)], .009)
        for k in (-1, 0, 1): thin(white, [(s*.15, -.24, 1.5+k*.012), (s*.42, -.26, 1.5+k*.055)], .007)
    big_eyes(mat('iris_cat', '9BBF3B', .25), .45, .1, .1, black); scarf(scarf_teal)

def magpie():                                                     # 藍鵲:紅喙黃眼、分層翅膀、長尾羽、護目鏡
    n = len(parts); red = mat('beak', 'EB4230', .3); bk = '1C1B26'
    ball(white, HC, (.37, .36, .36)); ball(white, (0, .26, .98), (.31, .3, .39)); ball(white, (0, .2, 1.28), .25)
    mirror(lambda s: limb([(s*.27, .22, 1.16), (s*.4, .02, 1.02), (s*.21, -.18, 1.03)], [.1, .1, .08]))
    fuse(n, 'fur_magpie', 1290, '2C6BE0', [(blob((0, .14, 1.62), (.6, .6, .46), .12), bk), (blob((0, -.02, 1.16), (.27, .22, .17), .3), bk), (blob((0, -.08, .88), (.24, .25, .22), .4), 'F6F3EA'), (blob((0, .42, 1.9), (.12, .22, .1), .6), 'C9D6EE')])
    k = 10; prof = [(0, .115, .1), (.12, .1, .085), (.22, .068, .06), (.3, .03, .028)]                    # 微微下彎的喙
    v = [(math.cos(a/k*math.tau)*rx, -.15-y, 1.57-y*y*.9+math.sin(a/k*math.tau)*rz) for y, rx, rz in prof for a in range(k)]+[(0, -.485, 1.465)]
    mesh_part(red, v, [(r*k+a, r*k+(a+1) % k, (r+1)*k+(a+1) % k, (r+1)*k+a) for r in range(3) for a in range(k)]+[(3*k+a, 3*k+(a+1) % k, 4*k) for a in range(k)])
    mirror(lambda s: thin(mat('beak_line', '8E1E16', .5), [(s*.108, -.2, 1.55), (s*.072, -.36, 1.525), (s*.02, -.46, 1.48)], .008))
    big_eyes(mat('eye', 'FFC21F', .25), .5, .08, .088, mat('eye_rim', 'F08A24', .6), .93); goggles(red, gold, pitch=.86, k=.97)
    b1, b2 = mat('blue', '296BE0', .5), mat('blue_l', '5C98F5', .55)
    for s in (-1, 1):                                             # 翅膀:三層羽片
        for r, c in ((0, 4), (1, 4), (2, 3)):
            for i in range(c): dome((b2, b1, white)[r], Vector((s*(.335+.02*r), .13+i*.1+r*.07, 1.12-r*.1-i*.025)), Vector((s, .25, .25)).normalized(), (.075, .13), .03, 7)
    for x, L, z in ((0, 1.25, .1), (-.11, 1.05, .05), (.11, 1.05, .05), (-.2, .8, 0), (.2, .8, 0)):       # 尾羽:藍 → 黑帶 → 白端
        strip(lambda t, b=(b2 if x else b1): white if t > .8 else black if t > .6 else b, [(x*(1+t/7*1.5), .5+t/7*L, .95+z*t/7+.62*math.sin(t/7*1.9)) for t in range(8)], lambda t: .13+.03*math.sin(t*3)-(.08 if t == 1 else 0))

def scale_plate(m, p, d, up, w, h):                               # 單片鱗:中央起脊的盾形,6 面
    d = Vector(d).normalized(); x = Vector(up).cross(d).normalized(); y = d.cross(x)
    mesh_part(m, [Vector(p)+x*a*w+y*b*h+d*c*w for a, b, c in ((-.5, .45, 0), (.5, .45, 0), (.5, -.12, 0), (0, -.62, .02), (-.5, -.12, 0), (0, -.02, .2))], [(5, (i+1) % 5, i) for i in range(5)])
def pangolin():                                                   # 穿山甲:疊瓦狀鱗片、長吻、捲尾、護目鏡
    n = len(parts); ball(white, HC+Vector((0, .02, 0)), (.35, .36, .34)); limb([(0, -.08, 1.55), (0, -.3, 1.49), (0, -.45, 1.47)], [.22, .13, .075])
    mirror(lambda s: ball(white, (s*.35, .2, 1.6), (.05, .09, .1))); mirror(lambda s: ball(white, (s*.17, -.06, 1.49), .15))
    ball(white, (0, .26, .98), (.33, .3, .38)); arms(.1, .11)
    tail = [Vector(p) for p in ((0, .5, .9), (0, .85, .95), (0, 1.08, 1.2), (0, 1.02, 1.48), (0, .84, 1.5))]; limb(tail, [.2, .17, .13, .09, .06])
    fuse(n, 'skin_pangolin', 1560, 'F0C9A4', [(blob((0, .48, 1.3), (.6, .42, 1.0), .25), '8A5A36'), (blob((0, .24, 1.98), (.4, .4, .2), .4), '8A5A36'), (blob((0, .95, 1.2), (.4, .5, .6), .3), '8A5A36')]
        + [(blob((s*.24, -.13, 1.49), (.08, .1, .055), .8), 'F29A8C') for s in (-1, 1)], .03)
    ms = [mat('scale', '9C6942', .55), mat('scale_l', 'B9824F', .55), mat('scale_d', '7F4F2E', .6)]
    def shell(c, r, rows, az, w, h, tilt=.28):                    # 由下往上鋪,上排壓下排
        for j, e in enumerate(rows):
            k = max(3, int(round(az*2*math.cos(e)*max(r)/(w*.84))))
            for i in range(k):
                a = -az+(i+.5+(j % 2)*.5-.25)*2*az/k; d = Vector((math.sin(a)*math.cos(e), math.cos(a)*math.cos(e), math.sin(e)))
                nn = Vector([d[q]/r[q] for q in range(3)]).normalized()
                scale_plate(ms[(i*2+j) % 3], c+Vector([d[q]*r[q] for q in range(3)])*1.02+nn*.012, nn+Vector((0, 0, tilt)), (0, 0, 1) if e < 1.2 else (0, -1, 0), w, h)
    shell(Vector((0, .26, .98)), (.33, .3, .38), [-.15, .15, .45, .75], 1.7, .165, .22)
    shell(HC+Vector((0, .02, 0)), (.35, .36, .34), [-.35, 0, .35, .7, 1.02, 1.35], 1.62, .175, .23)
    for i in range(2):                                            # 額頭鱗片往前蓋
        for x in range(-1-(i < 1), 2+(i < 1)): p, d = on_head(x*.4, .95+i*.25, .93); scale_plate(ms[(x+i) % 3], p+d*.015, d+Vector((0, .25, .1)), (0, .5, 1), .17, .2)
    for j in range(10):                                           # 尾巴鱗片
        k = j/9*4; q = min(int(k), 3); c = tail[q].lerp(tail[q+1], k-q); ax = (tail[q+1]-tail[q]).normalized(); R = .2-.015*j; u = Vector((1, 0, 0)); v = ax.cross(u)
        for i in range(5): a = (i+(j % 2)*.5)/5*math.tau; d = u*math.cos(a)+v*math.sin(a); scale_plate(ms[(i+j) % 3], c+d*(R+.008), d+ax*.25, -ax, R*1.25, .21)
    dome(black, (0, -.5, 1.475), Vector((0, -1, .15)), (.05, .04), .04, 10); mirror(lambda s: thin(black, [(0, -.49, 1.425), (s*.05, -.4, 1.415), (s*.09, -.31, 1.44)], .009))
    claws(); big_eyes(mat('iris_pan', '6B4028', .25), .52, .06, .09, None, .9); goggles(mat('g_band', 'FFB01F', .5), steel, pitch=.72, k=.97)

kart('kart_bear', steamer, bear, scarf_red)
kart('kart_cat', boba, leopard_cat, scarf_teal)
kart('kart_magpie', pineapple, magpie, mat('accent_blue', '296BE0', .5))
kart('kart_pangolin', mango, pangolin, mat('accent_mango', 'FFB01F', .4))

# ---- 場景共用 ----
SCENE = dict(lantern=284, palm=808, stall0=1548, stall1=1548, stall2=1548, tea_bush=400, tealamp=128, cedar=172, teahouse=188, cloud=400, gondola=116, saltpile=52, egret=276, windmill=132, windmill_blades=388,
             saltshed=132, waterwheel_stand=176, waterwheel=956, windsock=28, windsock_sock=176, boat=240, container0=264, container1=264, container2=264, neon_fish=204, neon_bowl=160, neon_arrow=128, crane=200, tetrapod=112)   # 面數上限
def prop(name):
    t = tris(parts); print(name, t, '/', SCENE[name]); assert t <= SCENE[name], name+' 超過面數上限'; finish(name)
def tbox(m, loc, s, rep=None, rot=(0,0,0), atlas=None):           # 有貼圖的方塊;rep = 貼圖一格幾公尺,None 為每面鋪滿;atlas[軸] = (u0, v0, u1, v1)
    o = box(m, (0, 0, 0), s, 0); uv = o.data.uv_layers.active or o.data.uv_layers.new(name='UVMap')
    for f in o.data.polygons:
        k = max(range(3), key=lambda a: abs(f.normal[a])); a, b = ((1, 2), (0, 2), (0, 1))[k]; u0, v0, u1, v1 = (atlas or {}).get(k, (0, 0, 1, 1))
        for i in f.loop_indices:
            p = o.data.vertices[o.data.loops[i].vertex_index].co; uv.data[i].uv = (p[a]/rep+.5, p[b]/rep+.5) if rep else (u0+(p[a]/s[a]+.5)*(u1-u0), v0+(p[b]/s[b]+.5)*(v1-v0))
    o.data.transform(Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4()); return o
def quad(m, p, d, w, h):                                          # 單面貼圖片,d 為朝向(水平)
    d = Vector(d).normalized(); x = Vector((0, 0, 1)).cross(d); z = Vector((0, 0, 1)); p = Vector(p)
    return grid(m, [[p-x*w/2+z*(k-.5)*h, p+x*w/2+z*(k-.5)*h] for k in (0, 1)], wrap=False)
def plain(u, h): return C(h)*np.ones((*u.shape, 3))
def plank_tex(u, v):                                              # 直向木板
    i = np.floor(u*5).astype(int); f = u*5 % 1; t = np.random.default_rng(2).random(5)[i % 5]; g = noise(u, v, 70, 5, 1)*.6+noise(u, v, 24, 3, 2)*.4
    c = mix(plain(u, '6B4226'), C('A87446'), t*.5+g*.6); return c*(.35+.65*ss(0, .06, f)*ss(0, .06, 1-f))[..., None]
planks = tex('planks', plank_tex, 256, 256, .8)
def roof_tex(u, v):                                               # 瓦片:一格 8 欄 6 列
    r = np.floor(v*6); f = v*6 % 1; a = (u*8+(r % 2)*.5) % 1; t = noise(np.floor(u*8+(r % 2)*.5)/8, r/6, 8, 6, 4)
    return mix(plain(u, '27323B'), C('566775'), .25+.5*np.sin(a*math.pi)+.3*t)*(.45+.55*ss(0, .25, f)*ss(0, .1, a)*ss(0, .1, 1-a))[..., None]
rooft = tex('roof_tiles', roof_tex, 256, 256, .7)
def plaster(u, v, h, h2, s=0): return mix(plain(u, h), C(h2), ss(.45, .9, noise(u, v, 9, 7, s)*.6+noise(u, v, 31, 27, s+1)*.4))

# ---- 道具(路上的道具箱 = itembox + 裡面的 chili,合計原本 760 面) ----
ITEM = dict(pearl=168, puddle=300, chili=420, lid=324, itembox=340)                             # 面數上限
def item(name): t = tris(parts); print(name, t, '/', ITEM[name]); assert t <= ITEM[name], name+' 超過面數上限'; finish(name)
def pearl_tex(u, v):                                              # 黑糖珍珠:糖漿流紋 + 焦糖透光邊
    w = v+.07*np.sin(u*math.tau*2)+.04*np.sin(u*math.tau*5+1); c = mix(plain(u, '1C0D09'), C('6B3216'), ss(.35, .75, noise(u, v, 8, 6, 1))*.55)
    c = mix(c, C('B5682A'), ss(.09, .02, np.abs(w-.34))*.8+ss(.05, .01, np.abs(w-.6))*.6); c = mix(c, C('F3C98A'), ss(.86, .94, noise(u, v, 44, 26, 3))*.7)
    for s in (-1, 1):                                             # 氣噗噗的表情:眼白、瞳孔、亮點、斜眉
        x = (u-.75)*3.45-s*.2; y = (v-.56)*1.73; c = np.where((np.hypot(x/.13, y/.17) < 1)[..., None], C('FFF6E6'), c); c = np.where((np.hypot((x+s*.03)/.065, (y+.02)/.09) < 1)[..., None], C('120805'), c)
        c = np.where((np.hypot(x+s*.03-.02, y-.02) < .022)[..., None], C('FFFFFF'), c); c = np.where(((np.abs(x) < .17) & (np.abs(y-.13-s*x*.55) < .035))[..., None], C('E8402F'), c)
    return c
lathe(tex('pearl_skin', pearl_tex, 512, 256, .12), [(math.sin(i/7*math.pi)*.55, -math.cos(i/7*math.pi)*.55) for i in range(8)], seg=14); item('pearl')

def jam_tex(u, v):                                                # v:邊緣 → 中心
    n = noise(u, v, 12, 5, 2); c = mix(plain(u, 'D97708'), C('FFC02E'), ss(0, .4, v)*.8+.3*n); return mix(c, C('FFF0B0'), ss(.68, .8, noise(u, v, 16, 5, 7))*ss(.12, .3, v)*.85)
R = [1.13+.15*math.sin(i/28*math.tau*5)+.08*math.sin(i/28*math.tau*3+1) for i in range(28)]                         # 潑濺狀的邊
grid(tex('jam_splat', jam_tex, 256, 128, .1), [[Vector((math.cos(i/28*math.tau)*r*k, math.sin(i/28*math.tau)*r*k, z)) for i, r in enumerate(R)] for k, z in ((1, 0), (.93, .075), (.55, .1), (0, .085))])
def cube_tex(u, v): e = np.minimum(np.minimum(u, 1-u), np.minimum(v, 1-v)); return mix(mix(plain(u, 'FFB01F'), C('FFD667'), noise(u, v, 5, 5, 3)), C('FFF2B8'), ss(.12, .03, e)*.7)
mc = tex('mango_cube', cube_tex, 64, 64, .2, 0, .35)
for a, r, k in ((.3, .55, 1), (1.7, .72, .8), (2.9, .4, 1.1), (4.1, .74, .9), (5.3, .5, .8)): tbox(mc, (math.cos(a)*r, math.sin(a)*r, .13), (.3*k, .27*k, .24*k), rot=(.25, .2*a, a))
for a, r, k in ((.9, 1.3, .13), (2.5, 1.32, .1), (4.7, 1.3, .12)): dome(mat('syrup', 'FFB01F', .12), (math.cos(a)*r, math.sin(a)*r, 0), Vector((0, 0, 1)), (k, k), .06, 6)
item('puddle')

def chili_tex(u, v):                                              # v:蒂 → 尖端;u 帶一道亮面
    c = mix(plain(u, 'F03A22'), C('B3120F'), .55*noise(u, v, 6, 9, 1)+.35*ss(.5, 1, np.abs(u-.75)*2)); c = mix(c, C('FF9A3C'), ss(.72, 1, v)*.8); return mix(c, C('FFD9C4'), ss(.05, .015, np.abs((u-.72+.04*np.sin(v*9)+.5) % 1-.5))*ss(.05, .15, v)*ss(.8, .6, v)*.9)
P = [(0, -.62*t**2.2, .3-1.25*t+.18*t**3) for t in (0, .04, .12, .24, .38, .52, .66, .78, .88, .95, 1)]
tube(tex('chili_skin', chili_tex, 128, 256, .18), P, [.02, .17, .235, .25, .225, .19, .15, .108, .066, .034, .004], 12)
lf = mat('leaf', '389C56', .55); lathe(lf, [(.235, .2), (.17, .3), (.06, .36)], seg=12, flute=.12); tube(lf, [(0, 0, .33), (0, .02, .46), (0, .09, .58), (0, .17, .63)], [.055, .045, .04, .052], 6)
item('chili')

def lid_tex(u, v):                                                # 鎚目鍋蓋:同心刷紋 + 反光;v:邊 → 頂
    c = mix(plain(u, '9AA4B2'), C('EEF3FA'), .5+.5*np.sin(u*math.tau*4)*ss(0, .4, v)); c = c*(.93+.07*np.sin(v*math.tau*26))[..., None]; h = np.hypot((u*22 % 1-.5), (v*9 % 1-.5)); c = c*(.86+.14*ss(.12, .42, h))[..., None]
    c = np.where((np.abs(v-.17) < .018)[..., None], C('E8402F'), c); return np.where((v > .9)[..., None], C('E0A63A'), c)
lathe(tex('lid_metal', lid_tex, 512, 256, .25, .35), [(.86, -.05), (.92, -.03), (.92, .02), (.85, .045), (.72, .16), (.45, .29), (.16, .345), (0, .35)], seg=20, vs=[0, .03, .06, .1, .3, .62, .92, 1])
lathe(planks, [(.07, .34), (.07, .41), (.17, .45), (.18, .52), (.1, .57), (0, .575)], seg=7, urep=.4); item('lid')

# 道具箱:六角竹骨燈籠;item_glass 由遊戲換成半透明發光材質
def band_tex(u, v): x = u*3 % 1; return np.where(((np.abs(v-.5) > .4) | ((np.abs(x-.5)+np.abs(v-.5)*.7 < .3) & (np.abs(x-.5)+np.abs(v-.5)*.7 > .2)))[..., None], C('FFD166'), C('D93A2B'))
bd = tex('item_band', band_tex, 128, 64, .45); H = [(math.cos(k*math.pi/3), math.sin(k*math.pi/3)) for k in range(6)]
lathe(mat('item_glass', 'FFD98A', .3), [(.72, -.78), (1.0, -.32), (1.0, .32), (.72, .78)], seg=6)
for s in (-1, 1): lathe(bd, [(.74, s*.74), (.8, s*.78), (.8, s*.92), (.7, s*.98), (0, s*.98)], seg=6, urep=2)
for x, y in H: tube(planks, [(x*.75, y*.75, -.78), (x*1.03, y*1.03, -.32), (x*1.03, y*1.03, .32), (x*.75, y*.75, .78)], .05, 3)
for z in (-.32, .32): grid(gold, [[Vector((x*r, y*r, z+d)) for x, y in H] for r, d in ((1.0, -.05), (1.07, 0), (1.0, .05))])
lathe(gold, [(.2, .96), (.24, 1.05), (0, 1.12)], seg=6); lathe(mat('tassel', 'E8402F', .8), [(.05, -.97), (.12, -1.08), (.09, -1.42)], seg=6)
item('itembox')

# ---- 燈籠海島 (island) ----
def lantern_tex(u, v):                                            # 骨架 + 金色圖紋,自發光
    r = np.abs((u*12) % 1-.5)*2; c = mix(plain(u, 'FF5A33'), C('C41F16'), ss(.7, 1, r)+ss(.3, .5, np.abs(v-.5))*.6)
    d = np.hypot((u*4 % 1-.5)*1.15, (v-.5)*1.0); return mix(c, C('FFD27A'), ss(.2, .18, d)*ss(.1, .12, np.abs(d-.12)+.09)+ss(.045, .03, d)+ss(.02, .012, np.abs(np.abs(v-.5)-.36)))
lathe(tex('lantern', lantern_tex, 512, 128, .5, glow=1.5), [(.28, -.52), (.55, -.4), (.7, -.15), (.7, .15), (.55, .4), (.28, .52)], seg=16)
for s in (-1, 1): lathe(gold, [(.33, s*.48), (.3, s*.6), (0, s*.6)], seg=10)
lathe(mat('tassel', 'E8402F', .8), [(.03, -.58), (.05, -.8), (.1, -.86), (.075, -1.25)], seg=6); prop('lantern')

def trunk_tex(u, v): f = v*4 % 1; return mix(plain(u, '5B3B25'), C('A27C55'), .2+.6*f+.3*noise(u, v, 20, 24))*(.55+.45*ss(0, .18, f))[..., None]
def frond_tex(u, v):                                              # u:葉緣 → 葉脈 → 葉緣;v:葉柄 → 葉尖
    s = np.abs(u-.5)*2; k = (v*16-s*1.6) % 1; c = mix(plain(u, '1F6B42'), C('6DBB5A'), .25+.5*v+.25*noise(u, v, 8, 30)); return mix(c*(.5+.5*ss(0, .3, k)*ss(0, .2, 1-k))[..., None], C('C9D67E'), ss(.08, .03, s))
P = [Vector((math.sin(i*.215)*.55, 0, i*.76)) for i in range(8)]
o = tube(tex('palm_trunk', trunk_tex, 128, 128, .9), P, [.27, .22, .2, .185, .175, .165, .16, .15], 7)
for l in o.data.uv_layers.active.data: l.uv = (l.uv[0], l.uv[1]*4)
fr = tex('palm_frond', frond_tex, 128, 512, .8); top = P[-1]
for i in range(14):                                               # 兩層下垂的鋸齒葉片
    a = i*2.399; low = i % 2; L = 2.3+.35*(i % 3); d = Vector((math.cos(a), math.sin(a), 0)); w = Vector((-d.y, d.x, 0)); rows = []
    for j in range(11):
        t = j/10; c = top+d*(L*t)+Vector((0, 0, (.55 if low else 1.0)*t-(1.9 if low else 1.75)*t*t)); b = .5*math.sin(math.pi*min(1, t*.92+.09))**.7*(1 if j % 2 else .74)*(j < 10)
        rows.append([c-w*b-Vector((0, 0, b*.45))+d*b*.35, c, c+w*b-Vector((0, 0, b*.45))+d*b*.35])
    grid(fr, rows, wrap=False)
for a in (.4, 2.6): ball(mat('coconut', '6B4A2A', .7), top+Vector((math.cos(a)*.22, math.sin(a)*.22, -.16)), .17, 6)
prop('palm')

def icon(c, X, Y, k):                                             # 招牌圖案:湯碗 / 珍奶 / 烤串
    cr = C('FFF3D6')
    if k == 0:
        c = mix(c, cr, ss(.36, .345, np.hypot(X, Y-.02))*(Y < .02)+(np.abs(X) < .42)*(np.abs(Y-.03) < .03)+(np.abs(X) < .15)*(np.abs(Y+.34) < .03))
        for x in (-.16, 0, .16): c = mix(c, cr, ss(.03, .018, np.abs(X-x-.035*np.sin(Y*22)))*(Y > .11)*(Y < .36))
    elif k == 1:
        c = mix(c, cr, (np.abs(X) < .2+.12*(Y+.36))*(Y > -.36)*(Y < .16)+(np.abs(X) < .3)*(np.abs(Y-.18) < .025)+(np.abs(X-.05-Y*.2) < .025)*(Y > .18)*(Y < .4))
        c = mix(c, C('D59A63'), (np.abs(X) < .17+.12*(Y+.36))*(Y > -.33)*(Y < .08))
        for x, y in ((-.1, -.27), (.02, -.28), (.12, -.25), (-.04, -.19), (.08, -.17)): c = mix(c, C('2A150D'), ss(.05, .038, np.hypot(X-x, Y-y)))
    else:
        for x in (-.24, 0, .24):
            c = mix(c, cr, (np.abs(X-x) < .014)*(np.abs(Y) < .4))
            for y, h in ((.2, 'FFC34D'), (0, 'B5482A'), (-.2, 'FFC34D')): c = mix(c, C(h), ss(.105, .09, np.hypot(X-x, (Y-y)*1.05)))
    return c
def sign_tex(k, h):
    def f(u, v):
        X, Y = (u-.5)*3.4, v-.5; c = mix(plain(u, h), C('2A1030'), ss(.2, 1.7, np.abs(X))*.45); e = np.minimum(1.7-np.abs(X), .5-np.abs(Y))
        c = mix(c, C('FFD166'), ss(.02, .012, np.abs(e-.07))); c = icon(c, X, Y, k); q = np.abs(X)
        for y in (-.2, 0, .2): c = mix(c, C('FFE9B0'), (np.abs(Y-y) < .032)*(q > .62)*(q < 1.45-.12*(y != 0)))
        return mix(c, C('FFF6D0'), ss(.03, .02, np.hypot((X*5 % 1-.5)/5, e-.07)))
    return f
def awn_tex(h):
    return lambda u, v: mix(np.where((u*8 % 1 < .5)[..., None], C(h), C('FFF6E8')), C('3A2030'), .35*ss(.55, 1, v)+.22*noise(u, v, 30, 12))
def food_tex(h, h2): return lambda u, v: mix(mix(plain(u, h), C(h2), ss(.35, .7, noise(u, v, 9, 9, 3))), C('5E9A45'), ss(.86, .9, noise(u, v, 26, 26, 5)))
for i, (col, f1, f2) in enumerate((('E8402F', 'F6C667', 'C9812F'), ('1FA59A', '8A4A2B', 'D35D3A'), ('F08A24', 'FFE3B0', 'E0A050'))):
    aw = tex(f'awning{i}', awn_tex(col), 256, 128, .85); sg = tex(f'stall_sign{i}', sign_tex(i, col), 512, 160, .5, glow=.55); fd = tex(f'stall_food{i}', food_tex(f1, f2), 128, 128, .5)
    tbox(planks, (0, 0, .52), (3.9, 1.5, 1.04), 1.3); tbox(planks, (0, -.05, 1.12), (4.25, 1.85, .12), 1.7); tbox(white, (0, -.97, 1.12), (4.25, .03, .1))
    grid(aw, [[Vector((-1.95+3.9*j/16, -.84, 1.04-(.3+.12*(j % 2))*k)) for j in range(17)] for k in (0, 1)], wrap=False)                                             # 檯面垂布
    quad(sg, (0, -.8, .42), (0, -1, 0), 2.1, .62)
    for x in (-1.9, 1.9):
        for y in (-.8, .8): cyl(steel, (x, y, 1.6), .05, 3.2, seg=6)
    A = [(-1.62, 2.72), (-1.0, 2.98), (-.3, 3.2), (.5, 3.36), (1.15, 3.4)]                                                                                              # 弧形棚布 + 波浪垂邊
    grid(aw, [[Vector((-2.2+4.4*j/8, y, z)) for j in range(9)] for y, z in A][::-1], wrap=False)
    grid(aw, [[Vector((-2.2+4.4*j/16, -1.63, 2.72-k*(.2+.13*(j % 2)))) for j in range(17)] for k in (0, 1)], wrap=False)
    tbox(sg, (0, .7, 4.0), (3.4, .14, 1.0), atlas={0: (0, 0, .02, .1), 2: (0, 0, .02, .1)})
    for x in (-1.2, 1.2): cyl(steel, (x, .74, 3.45), .035, .5, seg=5)
    for k in range(7): ball(lamp, (-1.8+k*.6, -1.5, 2.6-.05*(k % 2)), .075, 6)
    for n, x in enumerate((-1.25, 0, 1.25)):                       # 鍋具與食物
        lathe(steel, [(.27, 1.18), (.36, 1.24), (.36, 1.5), (.39, 1.53), (.33, 1.53), (.31, 1.45)], (x, -.1, 0), seg=12)
        face(fd, (x, -.1, 1.47), (0, 0, 1), .31, 12)
        for k in range(4): a = k*2.4+n; tbox(fd, (x+math.cos(a)*.15, -.1+math.sin(a)*.15, 1.53), (.15, .13, .11), rot=(a, .4, a*2))
    for k, x in enumerate((-1.5, -.9, .9, 1.5)): quad(fd if k % 2 else sg, (x, .78, 2.35), (0, -1, 0), .42, .8)                                                          # 後方菜單牌
    tbox(planks, (0, .83, 1.95), (3.8, .05, 1.6), 1.3)
    for x in (-1.75, 1.75): lathe(MATS['lantern'], [(0, 2.3), (.12, 2.3), (.2, 2.12), (.12, 1.94), (0, 1.94)], (x, -1.2, 0), seg=8)
    prop(f'stall{i}')

# ---- 高山茶園 (tea) ----
def bush_tex(u, v):                                               # 密葉 + 頂端嫩芽
    n = noise(u, v, 40, 26, 1); m = noise(u, v, 90, 60, 2); c = mix(plain(u, '1D5A35'), C('4C9A4B'), n*.7+m*.4); return mix(c, C('A8D65C'), ss(.45, .95, v)*ss(.5, .75, m))*(.5+.5*ss(0, .35, v))[..., None]
bt = tex('tea_leaves', bush_tex, 256, 256, .85); r = np.random.default_rng(5); rows = []
for z, k in ((0, .82), (.22, 1), (.5, 1.02), (.74, .9), (.92, .62), (1.0, .28)):
    rows.append([Vector((math.cos(j/16*math.tau)*.98*k*q, math.sin(j/16*math.tau)*1.3*k*q, z+(r.random()-.5)*.09)) for j in range(16) for q in (1+(r.random()-.5)*.17,)])
grid(bt, rows+[[Vector((0, 0, 1.03))]*16], 2)
for i in range(30):                                               # 冒出來的嫩芽
    a = i*2.399; q = math.sqrt((i+.5)/30); p = Vector((math.cos(a)*q*.72, math.sin(a)*q*.95, 1.0-.2*q*q)); w = Vector((math.cos(a*3), math.sin(a*3), 0))*.09
    mesh_part(mat('tea_top', '8CCB52', .8), [p-w, p+w, p+Vector((w.y, -w.x, 0)), p+Vector((w.x*.4, w.y*.4, .2))], [(0, 1, 3), (1, 2, 3), (2, 0, 3)])
prop('tea_bush')

def paper_lamp(u, v):                                             # 和紙燈罩木格
    g = np.minimum(np.abs(u*3 % 1-.5), np.abs(v*4 % 1-.5)); c = mix(plain(u, 'FFF0BE'), C('FFC65C'), np.hypot(u-.5, v-.5)*1.3); return np.where(((np.abs(u*3 % 1-.5) > .455) | (np.abs(v*3 % 1-.5) > .465))[..., None], C('5A3318'), c)
cyl(wood, (0, 0, 1.45), .085, 2.9, seg=6); tbox(planks, (0, 0, .12), (.42, .42, .24), 1); tbox(planks, (0, 0, 2.76), (.56, .56, .08), 1)
tbox(tex('tealamp', paper_lamp, 128, 128, .3, glow=3.2), (0, 0, 3.04), (.4, .4, .5))
lathe(rooft, [(.56, 3.27), (.36, 3.4), (.1, 3.62), (0, 3.64)], rot=(0, 0, math.pi/4), seg=4, urep=.5); lathe(gold, [(.05, 3.6), (.07, 3.7), (0, 3.8)], seg=5); prop('tealamp')

def needle_tex(u, v):                                             # v:枝梢 → 樹幹
    n = noise(u, v, 80, 7, 1); return mix(mix(plain(u, '4F9A5A'), C('16402F'), ss(0, .75, v)), C('8CC46E'), ss(.62, .9, n)*(1-v)*.8)*(.65+.5*n)[..., None]
nd = tex('cedar_needles', needle_tex, 256, 128, .9); cyl(wood, (0, 0, 1.2), .24, 2.4, seg=6)
for k in range(7): z = 1.7+k*1.12; R = 2.0-k*.25; lathe(nd, [(R, z), (.12, z+1.95-k*.08)], (0, 0, 0), (0, 0, k*.7), seg=10, urep=2, flute=.09)
prop('cedar')

def house_tex(u, v):                                              # 白牆木構架;左半正面、右半側面
    c = plaster(u, v, 'F3EAD7', 'CDBD9C', 2); c = mix(c, C('8E8574'), ss(.2, 0, v)*.6); x = u*2 % 1; wd = C('5A3A22')
    f = (np.abs(v-.97) < .03) | (np.abs(v-.62) < .018) | (np.abs(v-.06) < .06) | (x < .03) | (x > .97) | (np.abs(x-.33) < .014) | (np.abs(x-.67) < .014); return np.where(f[..., None], wd*(.8+.4*noise(u, v, 60, 60))[..., None], c)
def win_tex(u, v): g = (np.abs(u*4 % 1-.5) > .44) | (np.abs(v*4 % 1-.5) > .45); return np.where(g[..., None], C('4A2A15'), mix(plain(u, 'FFE2A0'), C('FFB553'), ss(.1, .7, np.hypot(u-.5, v-.4))))
wt = tex('tea_window', win_tex, 128, 128, .4, glow=1.3); tbox(tex('tea_wall', house_tex, 512, 256, .85), (0, 0, 1.95), (5.4, 4.2, 3.3), atlas={1: (0, 0, .5, 1), 0: (.5, 0, 1, 1), 2: (.4, .7, .45, .75)})
tbox(planks, (0, -.3, .16), (6.2, 5.6, .32), 1.6)
for x, w in ((-1.75, 1.3), (0, 1.5), (1.75, 1.3)): quad(wt, (x, -2.13, 1.75 if x else 1.45), (0, -1, 0), w, 1.5 if x else 2.2)
for s in (-1, 1): quad(wt, (s*2.73, 0, 1.9), (s, 0, 0), 1.6, 1.3); cyl(wood, (s*2.75, -2.75, 1.75), .1, 3.2, seg=5)
lathe(rooft, [(4.75, 3.3), (3.5, 3.75), (2.4, 4.5), (1.5, 5.6)], (0, -.25, 0), (0, 0, math.pi/4), (1.02, .92, 1), 4, 4, [0, .9, 1.9, 3])
tbox(rooft, (0, -.25, 5.65), (2.5, .5, .32), 1); tbox(planks, (0, -2.75, 3.2), (5.9, .16, .2), 1)
for s in (-1, 1): lathe(MATS['lantern'], [(0, 3.05), (.16, 2.95), (.2, 2.75), (0, 2.6)], (s*1.6, -2.75, 0), seg=6)
prop('teahouse')

r = np.random.default_rng(3); n = len(parts)                      # 雲:小尺寸融合烘焙後放大
for x, y, z, q in ((0, 0, 0, .34), (-.3, .08, -.05, .25), (.33, -.05, -.03, .26), (.06, .2, .02, .24), (-.12, -.16, .08, .22), (.16, .02, .16, .23), (-.52, .05, -.09, .15), (.56, .02, -.08, .16), (-.18, .06, .17, .2), (.36, .12, .06, .17)): ball(white, (x, y, z), (q, q*.85, q*.72), 14)
fuse(n, 'cloud', 396, 'FFFFFF', [(blob((0, 0, -.3), (1.2, .9, .3), .9), 'C3D3E6')], .02, 256); parts[-1].data.transform(Matrix.Scale(4.6, 4)); prop('cloud')

def cabin_tex(u, v):                                              # 纜車廂:紅底、腰線、整圈車窗
    c = mix(plain(u, 'E8402F'), C('A82318'), ss(.35, 0, v)); c = np.where((np.abs(v-.36) < .03)[..., None], C('FFF1D6'), c); w = (v > .43) & (v < .7); x = u*8 % 1
    c = np.where((w & (x > .08) & (x < .92))[..., None], mix(plain(u, '2E5570'), C('BFE9F7'), ss(.3, .8, (x*.6+(v-.43)*2) % 1)), c); return np.where((v > .76)[..., None], C('FFF1D6'), c)
lathe(tex('gondola', cabin_tex, 512, 128, .4), [(0, -2.6), (.7, -2.52), (.9, -2.2), (.9, -1.25), (.68, -.98), (0, -.94)], (0, 0, 0), (0, 0, math.pi/8), (.86, 1.06, 1), 8, 1, [0, .14, .3, .78, .9, 1])
tube(gunmetal, [(0, 0, -.95), (0, .22, -.6), (0, .22, -.2), (0, 0, 0)], .05, 5); box(gunmetal, (0, 0, .04), (.16, .8, .14), 0); prop('gondola')

# ---- 七股鹽田 (salt) ----
def salt_tex(u, v): return mix(mix(plain(u, 'FBFDFF'), C('B9CFE2'), ss(.45, .8, noise(u, v, 16, 4, 1))*.8), C('FFFFFF'), ss(.75, .9, noise(u, v, 90, 60, 2)))*(.82+.18*ss(0, .2, v))[..., None]
lathe(tex('salt', salt_tex, 256, 128, .5), [(2.35, 0), (1.45, .85), (.55, 2.1), (0, 2.6)], seg=10, flute=.03); prop('saltpile')

tube(white, [(0, .62, .86), (0, .42, .93), (0, .1, .98), (0, -.2, 1.05), (0, -.33, 1.2), (0, -.27, 1.4), (0, -.2, 1.55), (0, -.27, 1.7), (0, -.38, 1.74), (0, -.48, 1.71)], [.03, .12, .2, .16, .075, .05, .045, .06, .075, .03], 8)
cone(gold, (0, -.62, 1.69), .032, .004, .34, X90, 4)
for s in (-1, 1):
    dome(white, (s*.16, .16, 1.0), Vector((s, .1, .35)).normalized(), (.13, .36), .06, 8); dome(black, (s*.055, -.4, 1.76), Vector((s, 0, .2)), (.018, .018), .01, 4)
    tube(gunmetal, [(s*.08, .08, .85), (s*.08, .14, .45), (s*.08, .04, 0)], .02, 3); tube(gunmetal, [(s*.08, .1, .02), (s*.08, -.14, .01)], .02, 3)
prop('egret')

def mill_tex(u, v):                                               # 白灰磚塔 + 藍色腰帶 + 拱窗
    r = np.floor(v*22); a = (u*26+(r % 2)*.5) % 1; f = v*22 % 1; c = plaster(u, v, 'FFFFFF', 'D9DDE0', 3)*(.84+.16*ss(0, .12, a)*ss(0, .16, f))[..., None]; c = mix(c, C('B7A88C'), ss(.12, 0, v)*.7)
    c = np.where(((np.abs(v-.94) < .03) | (np.abs(v-.12) < .012))[..., None], C('2E6C9E'), c); x = (u*4+.5) % 1-.5
    for y in (.45, .75): d = np.maximum(np.abs(x)/.11, np.where(v > y, np.hypot(x/.11, (v-y)/.05), (y-v)/.07)); c = np.where((d < 1.35)[..., None], C('2E6C9E'), c); c = np.where((d < 1)[..., None], C('24384A'), c); c = np.where(((d < 1) & (np.abs(x) < .012))[..., None], C('FFFFFF'), c)
    return c
lathe(tex('mill_wall', mill_tex, 1024, 512, .85), [(1.8, 0), (1.32, 3.2), (1.05, 6.0)], seg=12, vs=[0, .53, 1])
lathe(mat('mill_cap', '2E6C9E', .55), [(1.28, 5.95), (1.05, 6.55), (.5, 7.05), (0, 7.2)], seg=12)
def door_tex(u, v): c = plank_tex(u, v*.5); return np.where(((u < .08) | (u > .92) | (v > .94) | (np.abs(v-.3) < .03) | (np.abs(v-.7) < .03))[..., None], C('2E6C9E'), c)
quad(tex('mill_door', door_tex, 128, 128, .8), (0, -1.76, .95), (0, -1, 0), .95, 1.9); tbox(planks, (0, -1.95, .06), (1.4, .6, .12), 1); prop('windmill')

def sail_tex(u, v): return mix(plain(u, 'FFF6E0'), C('D9C39A'), ss(.4, .8, noise(u, v, 5, 14, 2))*.8)*(.8+.2*ss(0, .08, np.minimum(u, 1-u)))[..., None]
st = tex('sail', sail_tex, 64, 256, .85); lathe(wood, [(0, -.3), (.16, -.28), (.25, -.1), (.25, .22)], rot=X90, seg=7)
for k in range(4):
    R = Matrix.Rotation(k*math.pi/2, 4, 'Y'); n = len(parts); tbox(planks, (0, 0, 1.6), (.13, .1, 3.2), 1)
    for x in (.5,): tbox(planks, (x, 0, 1.85), (.05, .05, 2.5), 1)
    for i in range(5): tbox(planks, (.24, 0, .65+i*.6), (.56, .045, .05), 1)
    grid(st, [[Vector((x, .04+.05*(i == 1), z)) for x in (.06, .48)] for i, z in enumerate((.65, 1.85, 3.05))], wrap=False)
    for p in parts[n:]: p.data.transform(R)
prop('windmill_blades')

def tin_tex(u, v): n = ss(.55, .85, noise(u, v, 7, 5, 6)*.6+noise(u, v, 30, 20, 7)*.4); return mix(mix(plain(u, '3F6F8C'), C('86B4C9'), .5+.5*np.sin(u*24*math.tau)), C('9A5230'), n*.85)*(1-.3*ss(.03, 0, np.abs(v*2 % 1-.02)))[..., None]
tin = tex('tin_roof', tin_tex, 512, 256, .55); tbox(planks, (0, 0, 1.4), (5.8, 3.8, 2.8), 1.5)
for s in (-1, 1):
    tbox(tin, (0, s*1.12, 3.28), (6.5, 2.6, .12), rot=(math.radians(-24*s), 0, 0)); mesh_part(wood, [(s*2.9, -1.9, 2.8), (s*2.9, 1.9, 2.8), (s*2.9, 0, 3.72)], [(0, 1, 2)])
    quad(MATS['mill_door'], (s*1.7, -1.93, 1.15), (0, -1, 0), 1.1, 2.2); quad(MATS['mill_door'], (0, s*1.93, 1.3), (0, s, 0), 1.5, 1.2)
    lathe(MATS['salt'], [(.42, 0), (.45, .35), (.2, .6), (0, .62)], (s*.55, -2.35, 0), seg=6, flute=.05)
tbox(tin, (0, 0, 3.86), (6.5, .4, .08)); prop('saltshed')

for s in (-1, 1):
    for a in (18, -18): tbox(planks, (0, s*.55, 1.15), (.2, .16, 2.6), 1, (0, math.radians(a), 0))
    tbox(planks, (0, s*.55, .75), (1.1, .1, .12), 1); lathe(gunmetal, [(.2, -.07), (.2, .07), (0, .07)], (0, s*.62, 2.1), X90, seg=8)
tbox(planks, (0, 0, .2), (.18, 1.3, .16), 1); prop('waterwheel_stand')

for y in (-.24, .24):                                             # 雙輪圈 + 斜輻 + 水斗
    grid(planks, [[Vector((math.cos(j/20*math.tau)*R, y+d, math.sin(j/20*math.tau)*R)) for j in range(20)] for R, d in ((1.56, -.05), (1.74, -.05), (1.74, .05), (1.56, .05), (1.56, -.05))], 8)
    for k in range(8): a = k*math.pi/4; tbox(planks, (math.sin(a)*.85, y, math.cos(a)*.85), (.11, .07, 1.55), 1, (0, a, 0))
for k in range(16): a = k*math.pi/8; tbox(planks, (math.sin(a)*1.7, 0, math.cos(a)*1.7), (.06, .56, .42), 1, (0, a+.35, 0))
cyl(wood, (0, 0, 0), .2, .9, X90, 10); lathe(gunmetal, [(.24, -.34), (.24, -.2), (.2, -.2)], rot=X90, seg=10); prop('waterwheel')

cyl(steel, (0, 0, 2.28), .06, 4.56, seg=5); cone(mat('ws_o', 'FF5A1F', .55), (0, 0, 4.62), .1, .0, .12, seg=6); prop('windsock')
def sock_tex(u, v): return np.where((v*5 % 2 < 1)[..., None], C('FF5A1F'), C('FFF6E8'))*(.8+.2*np.sin(u*math.tau*6)*.5+.1)[..., None]
lathe(tex('windsock', sock_tex, 128, 128, .8), [(.28, 0), (.26, .36), (.225, .72), (.2, 1.08), (.165, 1.44), (.13, 1.8)], (0, 0, 0), X90, seg=12); ring(steel, (0, 0, 0), .28, .02, X90, 9, 3); prop('windsock_sock')

# ---- 漁港夜雨 (port) ----
def hull_tex(u, v):                                               # v:船舷 → 龍骨 → 船舷;u:船尾 → 船頭
    s = 1-np.abs(v-.5)*2; c = plaster(u, v, '2B5FA8', '1C3F73', 1); c = np.where((s < .16)[..., None], C('F4F1E6'), c); c = np.where(((s > .16) & (s < .22))[..., None], C('E8402F'), c); c = np.where((s > .62)[..., None], C('9C2F24'), c)
    d = np.hypot((u-.84)*6.2, (s-.4)*2.4); c = np.where((d < .26)[..., None], C('FFFFFF'), c); c = np.where((np.hypot((u-.85)*6.2, (s-.4)*2.4) < .13)[..., None], C('15131C'), c); return mix(c, C('7A4A2B'), ss(.7, .9, noise(u, v, 24, 20, 4))*.5)
rows = []; dk = []
for y, w, zt, zb in ((3.1, .95, 1.05, .1), (2.0, 1.18, .95, -.15), (.4, 1.25, .92, -.2), (-1.2, 1.15, 1.0, -.2), (-2.3, .75, 1.25, -.05), (-3.3, .06, 1.62, .55)):
    rows.append([Vector((-w, y, zt)), Vector((-w*.86, y, zb+.25)), Vector((0, y, zb)), Vector((w*.86, y, zb+.25)), Vector((w, y, zt))]); dk.append([Vector((-w*.97, y, zt-.16)), Vector((w*.97, y, zt-.16))])
o = grid(tex('hull', hull_tex, 512, 256, .5), rows, wrap=False)
for l in o.data.uv_layers.active.data: l.uv = (l.uv[1], l.uv[0])
grid(planks, dk, 2, [0, 1, 2, 3, 4, 5], wrap=False); mesh_part(MATS['hull'], rows[0], [(0, 1, 2, 3, 4)])
def cab_tex(u, v): c = plaster(u, v, 'F2F5F7', 'B9C4CC', 6); w = (v > .5) & (v < .85) & (np.abs(u*3 % 1-.5) < .4); c = np.where(w[..., None], C('FFD98A'), c); return np.where((np.abs(v-.12) < .06)[..., None], C('2B5FA8'), c)
tbox(tex('cabin', cab_tex, 256, 128, .5, glow=.35), (0, 1.0, 1.55), (1.5, 1.9, 1.4), atlas={2: (.0, .3, .1, .4)}); tbox(white, (0, .9, 2.3), (1.8, 2.4, .1))
tube(steel, [(0, -1.3, .8), (0, -1.3, 3.5)], .05, 5); tube(steel, [(0, 1.5, 2.3), (0, 1.5, 3.4)], .04, 5); tube(steel, [(0, 1.5, 3.3), (0, -1.3, 3.3)], .02, 3)
for k in range(5): dome(lamp, (0, 1.0-k*.5, 3.26), Vector((0, 0, -1)), (.12, .12), .17, 5)                     # 集魚燈
for s in (-1, 1): tube(steel, [(s*.7, -2.2, 1.5), (s*1.1, -1.1, 1.35), (s*1.18, .4, 1.3)], .025, 3); lathe(mat('fender', 'FF7A2A', .7), [(.18, 0), (.18, s*.1), (0, s*.1)], (s*1.2, .9, .6), Y90, seg=6)
prop('boat')

def cont_tex(h, k):                                               # 左 7 成:浪板側面 + 色帶標誌;右 3 成:櫃門
    def f(u, v):
        side = u < .7; x = np.where(side, u/.7, (u-.7)/.3); w = np.sin(x*np.where(side, 30, 8)*math.tau); c = plain(u, h)*(.86+.2*np.clip(w*1.8, -1, 1))[..., None]
        X, Y = (x-.5)*5.8, (v-.5)*2.6; lg = side & (np.abs(v-.58) < .2)
        if k == 0: m = lg & (np.abs((X*.9+Y*1.2) % 1.1-.55) < .3) & (np.abs(X) < 1.6)
        elif k == 1: m = side & (np.abs(X) < 1.8) & (np.abs(Y-.2-.22*np.sin(X*3.4)) < .13) | side & (np.abs(X) < 1.8) & (np.abs(Y+.2-.22*np.sin(X*3.4)) < .07)
        else: d = np.hypot(X, Y-.15); m = side & ((np.abs(d-.55) < .11) | (d < .24))
        c = np.where(m[..., None], C('F4F1E6')*(.9+.1*w)[..., None], c)
        dr = ~side; c = np.where((dr & (np.abs(x-.5) < .015))[..., None], C(h)*.35, c)
        for a in (.16, .36, .64, .84): c = np.where((dr & (np.abs(x-a) < .018))[..., None], C('C9CED6'), c); c = np.where((dr & (np.abs(x-a) < .05) & (np.abs(v-.42) < .025))[..., None], C('E8E2D0'), c)
        c = np.where((dr & (np.abs(x-.74) < .16) & (np.abs(v-.74) < .07))[..., None], C('F4F1E6'), c); return mix(c, C('6B3A22'), ss(.62, .85, noise(u, v, 26, 9, k+3)*.6+(1-v)*.3)*.8)*(.75+.25*ss(0, .1, v))[..., None]
    return f
for i, col in enumerate(('C9382B', '2563A6', '2F855A')):
    m = tex(f'container{i}', cont_tex(col, i), 1024, 256, .65); fr = mat(f'cont{i}', col, .6)
    tbox(m, (0, 0, 1.31), (2.38, 5.7, 2.5), atlas={0: (0, 0, .7, 1), 1: (.7, 0, 1, 1), 2: (.0, .9, .12, 1)})
    for x in (-1.19, 1.19):
        for z in (.08, 2.54): tbox(fr, (x, 0, z), (.12, 5.8, .16))
        for y in (-2.85, 2.85):
            tbox(fr, (x, y, 1.31), (.14, .14, 2.62))
            for z in (.09, 2.53): tbox(gunmetal, (x, y, z), (.2, .2, .18))
    for y in (-2.85, 2.85): tbox(fr, (0, y, 2.54), (2.4, .1, .16))
    prop(f'container{i}')

def neon_bg(h):                                                   # 招牌底板:鐵格 + 霓虹暈光
    return lambda u, v: mix(plain(u, '10131F')*(.7+.5*((np.abs(u*14 % 1-.5) < .42) & (np.abs(v*8 % 1-.5) < .4)))[..., None], C(h), ss(.62, .1, np.hypot((u-.5)*1.1, (v-.5)*.9))*.5)
for name, col in (('neon_fish', '35E6FF'), ('neon_bowl', 'FF4FA3'), ('neon_arrow', 'FFC93C')):
    nm = mat(name, col, .2, 0, 4.5); bg = tex(name+'_bg', neon_bg(col), 256, 128, .6, glow=.5); Y = -.16; cyl(gunmetal, (0, 0, 2.3), .09, 4.6, seg=5); tbox(bg, (0, 0, 4.2), (2.9, .16, 1.6), atlas={0: (0, 0, .02, .02), 2: (0, 0, .02, .02)})
    v = lambda L, r=.045: tube(nm, [(x, Y, 4.2+z) for x, z in L], r, 3)
    if name == 'neon_fish':
        v([(-1.05, 0), (-.75, .34), (-.2, .48), (.3, .28), (.62, .04), (1.1, .42), (.98, 0), (1.1, -.42), (.62, -.04), (.3, -.28), (-.2, -.48), (-.75, -.34), (-1.05, 0)], .05); v([(-.42, .3), (-.3, 0), (-.42, -.3)]); v([(0, .22), (.1, 0), (0, -.22)]); dome(nm, (-.75, Y, 4.28), Vector((0, -1, 0)), (.07, .07), .03, 6)
        v([(-1.32, -.68), (-.5, -.6), (.3, -.68), (1.32, -.6)])
    elif name == 'neon_bowl':
        v([(-.8, .02), (.8, .02), (.6, -.38), (.25, -.6), (-.25, -.6), (-.6, -.38), (-.8, .02)], .05)
        for x in (-.4, 0, .4): v([(x, .15), (x+.1, .3), (x-.06, .46), (x+.05, .64)])
    else:
        for x in (-.95, -.15, .65): v([(x-.12, .48), (x+.38, 0), (x-.12, -.48)], .075)
        for s in (-1, 1): v([(-1.35, s*.7), (1.35, s*.7)], .03)
    prop(name)

def crane_tex(u, v): c = plaster(u, v, 'E0622B', 'A8401A', 2); c = np.where((np.minimum(np.abs(u-.5), np.abs(v-.5)) > .46)[..., None], C('8A3214'), c); return mix(c, C('5E3A28'), ss(.7, .9, noise(u, v, 14, 14, 5))*.7)
def haz_tex(u, v): return np.where((((u+v)*3) % 1 < .5)[..., None], C('FFC93C'), C('1C1C25'))
cm = tex('crane_paint', crane_tex, 256, 256, .6); hz = tex('hazard', haz_tex, 128, 128, .6)
for x in (-2.2, 2.2):
    for y in (-1.6, 1.6): tbox(cm, (x, y, 6.3), (.46, .46, 11.4), 1.4); tbox(hz, (x, y, .5), (.7, .8, 1.0), 1)
    tbox(cm, (x, 0, 7.9), (.22, 7.8, .22), 1.4, (math.radians(66), 0, 0))
    tbox(cm, (x*.45, 0, 12.2), (.6, 16, 1.0), 1.4)
tbox(cm, (0, 1.6, 9.2), (4.4, .3, .5), 1.4); tbox(MATS['cabin'], (0, -2.5, 10.7), (1.9, 2.3, 1.7), atlas={2: (0, .3, .1, .4)})
tube(gunmetal, [(0, -5.6, 11.8), (0, -5.6, 7.4)], .05, 3); tbox(hz, (0, -5.6, 7.1), (1.8, .7, .5), 1)
dome(tail, (0, -7.8, 12.75), Vector((0, 0, 1)), (.22, .22), .3, 4); prop('crane')

def conc_tex(u, v): return mix(mix(plaster(u, v, 'A3A9B2', '6F757E', 1), C('4C6B4A'), ss(.55, .8, noise(u, v, 8, 5, 3))*(1-v)*.8), C('3D434C'), ss(.85, .93, noise(u, v, 60, 60, 4))*.7)
ct = tex('concrete', conc_tex, 256, 128, .92)
for rot in ((0,0,0), (math.radians(109.5),0,0), (math.radians(109.5),0,math.radians(120)), (math.radians(109.5),0,math.radians(240))): lathe(ct, [(.5, -.1), (.32, .82), (.25, .9), (0, .9)], rot=rot, seg=5)
prop('tetrapod')

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets', 'models.glb')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_image_format='JPEG')
print('OK', out, len(bpy.data.objects), 'objects')
