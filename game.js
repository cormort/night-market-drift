import * as THREE from 'three';
import { rig, pose } from './rig.js';
import { GLTFLoader } from './vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { createRace, buildTrack, threat, spinTime, TOW, fogAt, windZone, windAt, gust, waveAt, waveFront, step, lapOf, driftTier, newCup, scoreCup, cupOrder, POINTS, wrap, N, LAPS, RACERS, LESSONS, tiltSteer, wrongWay } from './sim.js';
import { makeSfx } from './sfx.js';
import { LEVELS, CUP, MENU_MUSIC, PODIUM_MUSIC } from './levels.js';

const $ = id => document.getElementById(id), DT = 1/60, TAU = Math.PI * 2;
const ITEM_LABEL = { chili: '辣椒加速', pearl: '珍珠彈', puddle: '芒果醬陷阱', lid: '鍋蓋護盾' };
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0x6a3f7d, 90, 420);
const camera = new THREE.PerspectiveCamera(62, 1, .1, 1200);
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const hemi = new THREE.HemisphereLight(0xb9a4ff, 0x59405c, 2.1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffb27a, 2.6); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .05;
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 160 });
scene.add(sun, sun.target);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
// ---------- 模型 ----------
let gltf;
try { gltf = await new GLTFLoader().loadAsync('./assets/models.glb'); }
catch (e) { console.error('模型載入失敗', e); $('start').textContent = '模型載入失敗'; throw e; }
const M = Object.fromEntries(gltf.scene.children.map(o => [o.name, o]));
gltf.scene.traverse(o => { if (o.isMesh) o.castShadow = true; });
if (M.tealamp) M.tealamp.traverse(o => { if (o.material?.name === 'tealamp') o.material.fog = false; });   // 燈光穿透濃霧

// 道具圖示與車手照片:開場時用模型各拍一張,比賽畫面與選單共用
const SHOT = {}, CARD = { bear: '#b5533c', cat: '#4a9c93', magpie: '#3f6fc4', pangolin: '#c98a2b', island: '#d2558c', tea: '#4f9a5c', salt: '#4fa3d1', port: '#3a55b8', practice: '#3aa899', cup: '#d99a26' };
{
  const s = new THREE.Scene(), c = new THREE.PerspectiveCamera(30, 1, .1, 50), k = new THREE.DirectionalLight(0xffffff, 2.2); s.background = new THREE.Color(0x3a2a6e); k.position.set(2, 4, 3); s.add(k, new THREE.HemisphereLight(0xffffff, 0x8a6bb0, 1.5));
  renderer.setSize(160, 160, false);
  for (const [n, y, d, tilt, roll] of [['chili', -.12, 3.5, 0, .6], ['pearl', 0, 2.5, .1, 0], ['puddle', 0, 5.6, .85, 0], ['lid', .12, 4.3, .5, 0]]) {
    const o = M[n].clone(), g = new THREE.Group(); o.position.y = -y; g.add(o); g.rotation.set(tilt, n === 'chili' ? -Math.PI/2 : 0, 0); const q = new THREE.Group(); q.rotation.z = roll; q.add(g); s.add(q);
    c.position.set(0, 0, d); renderer.render(s, c); SHOT[n] = renderer.domElement.toDataURL(); s.remove(q);
  }
  renderer.setSize(264, 222, false); c.aspect = 264/222; c.updateProjectionMatrix(); c.position.set(2.2, 1.9, 4.2); c.lookAt(0, 1.12, 0);
  for (const { id } of RACERS) { const o = M['kart_'+id].clone(); s.background.set(CARD[id]); s.add(o); renderer.render(s, c); SHOT[id] = renderer.domElement.toDataURL(); s.remove(o); }
  resize();
}
const icon = n => Object.assign(new Image(), { src: SHOT[n], alt: '', className: 'icon' });
document.querySelectorAll('[data-item]').forEach(e => e.replaceChildren(icon(e.dataset.item)));

const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x-a)/(b-a))); return x*x*(3-2*x); };
const std = o => new THREE.MeshStandardMaterial({ roughness: .85, ...o });

// ========== 建一關的場景(建好後快取,換關只切換顯示) ==========
function buildWorld(level) {
const L = level.look, isl = level.id === 'island' || !!level.practice, tea = level.id === 'tea', salt = level.id === 'salt', port = level.id === 'port';
const track = buildTrack(level.ctrl, level.half), { at, half: HALF, wall: WALL } = track;
const world = new THREE.Group(), anim = [];
// 固定種子,場景每次相同
let seed = 7; const rnd = () => (seed = seed*16807 % 2147483647) / 2147483647;
let seed2 = 11; const tr = () => (seed2 = seed2*16807 % 2147483647) / 2147483647;   // 畫貼圖專用,不影響場景擺放
const puff = (g, x, y, rx, ry, c, a) => {                  // 柔邊雲團;c 為 #rrggbb
  const q = g.createRadialGradient(0, 0, 0, 0, 0, rx); q.addColorStop(0, c); q.addColorStop(.45, c+'b0'); q.addColorStop(1, c+'00');
  g.save(); g.translate(x, y); g.scale(1, ry/rx); g.globalAlpha = a; g.fillStyle = q; g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fill(); g.restore();
};
// 可無縫重複的斑點:超出邊界的部分從另一側補畫
const spots = (g, w, h, n, cols, r0, r1, al, ratio = 1) => { for (let i = 0; i < n; i++) { const x = tr()*w, y = tr()*h, r = r0+tr()*(r1-r0); g.globalAlpha = al*(.4+.6*tr()); g.fillStyle = cols[Math.floor(tr()*cols.length)]; for (const a of new Set([0, x < r ? w : x > w-r ? -w : 0])) for (const b of new Set([0, y < r ? h : y > h-r ? -h : 0])) { g.beginPath(); g.ellipse(x+a, y+b, r, r*ratio, 0, 0, TAU); g.fill(); } } g.globalAlpha = 1; };

// ---------- 天空、海、地形 ----------
const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, transparent: true, depthWrite: false, map: canvasTex(2048, 1024, g => {
  g.scale(2, 2);
  const l = g.createLinearGradient(0, 0, 0, salt ? 512 : 300);
  L.sky.forEach((c, i) => { const t = [0, .45, .75, 1][i]; if (salt) { l.addColorStop(t/2, c); l.addColorStop(1-t/2, c); } else l.addColorStop(t, c); });
  g.fillStyle = l; g.fillRect(0, 0, 1024, 512); g.fillStyle = '#fff';
  if (salt) for (let i = 0; i < 26; i++) {              // 白雲,地平線以下畫鏡像 → 水面看到的就是倒影
    const x = 40+rnd()*944, y = 150+rnd()*84, w = 24+rnd()*46;
    for (let k = 0; k < 7; k++) { const dx = (rnd()-.5)*w*1.6, r = w*(.16+rnd()*.2); for (const [yy, e] of [[y-r*.4, 1], [512-y+r*.4, -1]]) { puff(g, x+dx, yy+e*r*.3, r*2, r*.75, '#a9c6de', .4); puff(g, x+dx, yy, r*1.9, r*.8, '#ffffff', .75); } }
  }
  for (let i = 0; i < L.stars; i++) { g.globalAlpha = rnd(); g.fillRect(rnd()*1024, rnd()*150, 1.3, 1.3); }
  g.globalAlpha = 1; if (salt) return;
  // 層雲:扁橢圓疊成長條,上緣亮、下緣暗
  const [hi, lo, cn] = isl ? ['#ffc9a0', '#8a3f78', 22] : tea ? ['#ffffff', '#b9d6e2', 20] : ['#2c3f66', '#060b1a', 46];
  for (let i = 0; i < cn; i++) {
    const x = tr()*1024, y = port ? 60+tr()*170 : 130+tr()*95, w = (port ? 60 : 34)+tr()*80;
    for (let k = 0; k < 16; k++) { const dx = (tr()-.5)*w*2, r = w*(.1+tr()*.16)*(1-Math.abs(dx)/w*.6); for (const [c, o, a] of [[lo, 2, .3], [hi, -1.5, .36]]) for (const q of [-1024, 0, 1024]) puff(g, x+dx+q, y+o, r*3, r*.62, c, a); }
  }
  g.globalAlpha = 1;
  // 地平線(y = 256)上的遠景:海島是離島,茶山是層層山稜,夜港是對岸燈火
  const ridge = (c, base, amp, ph) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, 270); for (let x = 0; x <= 1024; x += 2) { const t = x/1024*TAU; g.lineTo(x, base - amp*Math.max(0, .45*Math.sin(t*3+ph)+.3*Math.sin(t*7+ph*2)+.16*Math.sin(t*17+ph*3)+.09*Math.sin(t*41+ph)+(isl ? -.12 : .35))); } g.lineTo(1024, 270); g.fill(); };
  if (isl) { ridge('#a8527f', 256, 26, 1); ridge('#74407a', 257, 17, 3.2); }
  if (tea) { ridge('#a9cfda', 250, 46, .6); ridge('#86b5bd', 254, 34, 2.4); ridge('#6a9c98', 258, 22, 4.4); }
  if (port) {
    ridge('#101d3c', 255, 15, 2);
    for (let x = 0; x < 1024; x += 2.5+tr()*4) {
      const w = 2+tr()*4, h = 2+tr()*tr()*13; g.fillStyle = '#0c1730'; g.fillRect(x, 257-h, w, h+4);
      for (let a = x+.6; a < x+w-.6; a += 1) for (let b = 257.8-h; b < 256; b += 1.2) if (tr() < .3) { g.fillStyle = ['#ffd98a', '#ffb35c', '#bfe0ff'][Math.floor(tr()*3)]; g.globalAlpha = .4+.6*tr(); g.fillRect(a, b, .5, .6); } g.globalAlpha = 1;
    }
  }
}) }));
sky.renderOrder = -1; world.add(sky);
const sea = new THREE.Mesh(new THREE.CircleGeometry(900, 48).rotateX(-Math.PI/2), new THREE.MeshStandardMaterial(salt ? { color: 0x9fd8ee, roughness: .12, transparent: true, opacity: .1, depthWrite: false } : tea ? { color: 0xf4f7f2, roughness: 1 } : port ? { color: 0x0d1c3c, roughness: .3, metalness: .4 } : { color: 0x27488f, roughness: .25, metalness: .3 }));
const WY = salt ? -.55 : port ? -1 : -3;                             // 水面高度
sea.position.y = WY; world.add(sea);
if (isl || port) {                                       // 波紋凹凸貼圖,緩慢漂移
  const b = canvasTex(256, 256, g => { g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256); spots(g, 256, 256, 300, ['#fff', '#000'], 8, 34, .16, .3); }); b.repeat.set(70, 70); b.colorSpace = THREE.NoColorSpace;
  sea.material.bumpMap = b; sea.material.bumpScale = 2.5; anim.push(now => b.offset.set(now*.05 % 1, now*.08 % 1));
}
const mirror = new THREE.Group(); mirror.scale.y = -1; mirror.position.y = 2*WY; world.add(mirror);   // 倒影:放進來的東西會以水面上下翻轉
// 鹽田:地形格線每 18 格一道田埂,其餘是水池或鹽床;flats 是給建物用的平地 [x, z, 半徑]
const CELL = 460/180, flats = [], pan = (x, z) => { const a = Math.round((x+230)/CELL), b = Math.round((z+220)/CELL), i = Math.floor(a/18), j = Math.floor(b/18); return a%18 < 1 || b%18 < 1 ? 'dyke' : (i*7+j*13+i*j)%10 < 2 ? 'bed' : 'water'; };

const GN = N >> 1, gpx = new Float32Array(GN), gpz = new Float32Array(GN), gpy = new Float32Array(GN);
for (let i = 0; i < GN; i++) { const p = track.pts[i << 1]; gpx[i] = p.x; gpz[i] = p.z; gpy[i] = p.y; }
function ground(x, z) {                                // [高度, 離賽道中心距離]
  let sw = 0, sy = 0, m = 1e9, mi = 0;
  for (let i = 0; i < GN; i++) {
    const dx = gpx[i]-x, dz = gpz[i]-z, d = dx*dx+dz*dz, d4 = d+4, w = 1/(d4*d4*d4);
    sw += w; sy += w*gpy[i]; if (d < m) { m = d; mi = i; }
  }
  m = Math.sqrt(m);
  if (tea) {                                           // 路內側往上成梯田,外側往下沒入雲海
    const p = track.pts[mi << 1], out = (x-p.x)*p.tz - (z-p.z)*p.tx > 0, k = Math.max(0, (m-17)/3.4), n = Math.floor(k), h = n + smooth(.55, 1, k-n);
    return [out ? sy/sw - Math.min(h, 4)*1.5 - 34*smooth(26, 75, m) : sy/sw + Math.min(h, 5)*1.1, m];
  }
  if (salt) {
    const base = sy/sw*(1-smooth(WALL+4, WALL+7, m)), t = pan(x, z);
    if (t === 'dyke' && m >= WALL+7) return [Math.max(base, -.22), m];
    const dry = m < WALL+5.5 || flats.some(f => (f[0]-x)**2 + (f[1]-z)**2 < f[2]*f[2]);
    return [dry ? base : t === 'bed' ? -.3 : -1.1, m];
  }
  if (port) {                                          // 碼頭平台:外側是海(浪區更窄),內側中央是船渠
    const i = mi << 1, p = track.pts[i], out = (x-p.x)*p.tz - (z-p.z)*p.tx > 0, z0 = level.waves.some(w => w.side > 0 && i > w.from-6 && i < w.to+6);
    const wet = out ? m > WALL + (z0 ? 5 : 15) : m > WALL+6 && x > -106 && x < 34 && z > -88 && z < 36;
    return [wet ? -6 : sy/sw, m];
  }
  const hills = 3 + 3*Math.sin(x*.045)*Math.cos(z*.05) + 1.5*Math.sin(x*.11+z*.07), shore = smooth(205, 165, Math.hypot(x, z-10));
  const t = smooth(16, 50, m), land = sy/sw*(1-t) + Math.max(sy/sw*.6, hills)*t;
  return [m < 22 ? land : land*shore - 8*(1-shore), m];
}
const mills = [], sheds = [];
if (salt) {
  [14, 62, 128, 232, 334, 380, 442, 562].forEach((i, n) => { const s = n % 2 ? 1 : -1, a = at(i, s*(WALL+11)); mills.push([a.x, 0, a.z, a.h - s*Math.PI/2, 1.35]); flats.push([a.x, a.z, 4.5]); });
  [100, 288, 415, 528].forEach(i => { const a = at(i, -(WALL+10)); sheds.push([a.x, 0, a.z, a.h + Math.PI/2, 1.25]); flats.push([a.x, a.z, 7]); });
}
{
  const geo = new THREE.PlaneGeometry(460, 460, 180, 180).rotateX(-Math.PI/2).translate(0, 0, 10), p = geo.attributes.position, col = [], c = new THREE.Color();
  const colDark = new THREE.Color(L.grass[1]), colSand = new THREE.Color(L.verge);
  for (let i = 0; i < p.count; i++) {
    const [y, d] = ground(p.getX(i), p.getZ(i));
    p.setY(i, y - .3*smooth(HALF+5, HALF+1, d) - .1);
    c.set(salt && y === -.3 ? 0xf6f8fa : y < -.6 && isl ? 0xe0bd86 : L.grass[0]).lerp(colDark, rnd()*(salt && y === -.3 ? .12 : .45)); if (d < WALL+1) c.lerp(colSand, .65);
    col.push(c.r, c.g, c.b);
  }
  if (salt) {                                          // 水池底挖空,才看得到倒影
    const o = geo.index.array, k = []; for (let i = 0; i < o.length; i += 3) if (Math.max(p.getY(o[i]), p.getY(o[i+1]), p.getY(o[i+2])) > -1) k.push(o[i], o[i+1], o[i+2]);
    geo.setIndex(k);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
  const gt = canvasTex(512, 512, g => {                  // 接近白色的細節,乘在頂點色上
    g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 512, 512);
    if (port) {                                          // 水泥板:接縫、水漬、裂痕
      spots(g, 512, 512, 60, ['#8d95a5', '#ffffff'], 16, 70, .16, .7); spots(g, 512, 512, 1800, ['#6c7484', '#ffffff'], .6, 1.8, .5);
      g.strokeStyle = '#4a5162'; g.lineWidth = 5; g.strokeRect(0, 0, 512, 512); g.lineWidth = 3; g.beginPath(); g.moveTo(256, 0); g.lineTo(256, 512); g.moveTo(0, 256); g.lineTo(512, 256); g.stroke();
      g.lineWidth = 1.5; for (let i = 0; i < 5; i++) { let x = 60+tr()*390, y = 60+tr()*390; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 7; k++) g.lineTo(x += (tr()-.5)*46, y += tr()*26); g.stroke(); }
    } else if (salt) {                                   // 鹽土:細粒與鹽霜
      spots(g, 512, 512, 80, ['#cdbb98', '#ffffff'], 14, 50, .3, .7); spots(g, 512, 512, 3200, ['#a08a64', '#ffffff', '#ffffff'], .6, 2.2, .6);
    } else {                                             // 草地:深淺草叢 + 一根根草葉
      spots(g, 512, 512, 90, ['#9fb890', '#ffffff', '#fff6c8'], 14, 54, .22, .8);
      for (let i = 0; i < 5200; i++) { const x = tr()*512, y = tr()*512, h = 5+tr()*9; g.strokeStyle = tr() < .5 ? '#5d7a55' : tr() < .7 ? '#ffffff' : '#fff2a0'; g.globalAlpha = .2+tr()*.35; g.lineWidth = 1+tr(); g.beginPath(); g.moveTo(x, y); g.lineTo(x+(tr()-.5)*6, y-h); g.stroke(); } g.globalAlpha = 1;
      spots(g, 512, 512, isl ? 60 : 36, isl ? ['#ffd1e6', '#fff', '#ffe27a'] : ['#fff', '#ffe27a'], 1.6, 3, .9);
    }
  }); gt.repeat.set(port ? 46 : 58, port ? 46 : 58);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, map: gt })); m.receiveShadow = true; world.add(m);
}

// ---------- 賽道 ----------
function ribbon(l0, l1, y0, y1, mat, rep, from = 0, to = N) {
  const pos = [], uv = [], idx = [];
  for (let i = from; i <= to; i++) {
    for (const [l, y, u] of [[l0, y0, 0], [l1, y1, 1]]) { const a = at(i, l); pos.push(a.x, a.y+y, a.z); uv.push(u, (i-from)*rep); }
    if (i < to) { const k = (i-from)*2; idx.push(k, k+2, k+1, k+1, k+2, k+3); }
  }
  const g = new THREE.BufferGeometry(); g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  mat.side = THREE.DoubleSide;
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; world.add(m); return m;
}
const road = ribbon(HALF, -HALF, .02, .02, std({ map: canvasTex(1024, 1024, g => {
  g.scale(4, 4);
  g.fillStyle = L.road[0]; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2500; i++) { g.fillStyle = rnd() < .5 ? L.road[1] : L.road[2]; g.fillRect(rnd()*256, rnd()*256, 1, 2); }
  spots(g, 256, 256, 26, [L.road[1], L.road[2]], 10, 34, .3, 1.4); spots(g, 256, 256, 5200, [L.road[1], L.road[2], '#00000060', '#ffffff50'], .25, .7, .8);
  for (const x of [58, 84, 172, 198]) { const q = g.createLinearGradient(x-9, 0, x+9, 0); q.addColorStop(0, '#0000'); q.addColorStop(.5, '#00000018'); q.addColorStop(1, '#0000'); g.fillStyle = q; g.fillRect(x-9, 0, 18, 256); }   // 輪痕
  g.fillStyle = '#ffe3a8'; g.fillRect(125, 0, 6, 120); g.fillRect(8, 0, 4, 256); g.fillRect(244, 0, 4, 256);
  g.strokeStyle = '#00000040'; g.lineWidth = .5; for (let i = 0; i < 2; i++) { let x = 24+tr()*208, y = 20+tr()*120; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) g.lineTo(x += (tr()-.5)*13, y += tr()*13); g.stroke(); }
  for (const x of [8, 125, 244]) for (let i = 0; i < 130; i++) { g.globalAlpha = .75; g.fillStyle = L.road[0]; g.fillRect(x+tr()*5.4, tr()*256, .3+tr()*.8, .3+tr()*1.6); } g.globalAlpha = 1;   // 標線磨損
}) }), 1/6);
if (port) { road.material.roughness = .32; road.material.metalness = .25; }   // 濕路面
const curb = canvasTex(64, 128, g => {                   // 路緣石:接縫、倒角亮邊、髒污
  for (const k of [0, 1]) { g.fillStyle = L.curb[k]; g.fillRect(0, k*64, 64, 64); g.fillStyle = '#ffffff55'; g.fillRect(0, k*64+2, 64, 3); g.fillStyle = '#00000059'; g.fillRect(0, k*64+61, 64, 3); }
  g.fillStyle = '#00000030'; g.fillRect(0, 0, 9, 128); spots(g, 64, 128, 90, ['#1a1420'], .8, 3.4, .28);
});
const railTex = canvasTex(256, 256, g => {               // 護欄:橫向是高度(左下右上),縱向沿賽道
  g.fillStyle = L.rail[0]; g.fillRect(0, 0, 256, 256);
  if (tea) for (const x of [96, 150, 212]) { g.fillStyle = '#00000066'; g.fillRect(x, 0, 5, 256); }                    // 木欄:橫木與木紋
  if (tea) for (let i = 0; i < 260; i++) { g.fillStyle = tr() < .5 ? '#3a200f55' : '#e2b98433'; g.fillRect(tr()*256, tr()*256, 1.5, 14+tr()*50); }
  g.fillStyle = L.rail[1]; g.fillRect(168, 0, 40, 256); g.fillStyle = '#ffffff70'; g.fillRect(168, 0, 4, 256); g.fillStyle = '#00000040'; g.fillRect(203, 0, 5, 256);
  g.fillStyle = L.rail[0]; for (let y = 0; y < 256; y += 64) { g.beginPath(); g.moveTo(172, y+8); g.lineTo(203, y+28); g.lineTo(172, y+48); g.lineTo(172, y+36); g.lineTo(186, y+28); g.lineTo(172, y+20); g.fill(); }   // 箭紋
  g.fillStyle = '#00000050'; for (const y of [0, 128]) g.fillRect(0, y, 256, 4); g.fillStyle = '#ffffff38'; for (const y of [4, 132]) g.fillRect(0, y, 256, 3);          // 板片接縫
  for (const y of [16, 112, 144, 240]) for (const x of [112, 226]) { g.fillStyle = '#00000070'; g.beginPath(); g.arc(x, y+1.5, 6, 0, TAU); g.fill(); g.fillStyle = '#e9edf2'; g.beginPath(); g.arc(x, y, 4.5, 0, TAU); g.fill(); }
  g.fillStyle = '#ffffff60'; g.fillRect(244, 0, 12, 256); const q = g.createLinearGradient(70, 0, 170, 0); q.addColorStop(0, '#0008'); q.addColorStop(1, '#0000'); g.fillStyle = q; g.fillRect(0, 0, 170, 256); spots(g, 256, 256, 60, ['#2a1c18'], 1, 5, .3);
});
for (const s of [1, -1]) {
  ribbon(s*HALF, s*(HALF+.9), .06, .1, std({ map: curb }), 1/2);
  ribbon(s*(WALL+1.2), s*(WALL+1.2), -.4, .9, std({ map: railTex }), 1/4);
}
const padTex = canvasTex(256, 256, g => {                // 加速板:漸層底、金屬邊條、發亮箭頭
  g.scale(4, 4); const q = g.createLinearGradient(0, 0, 0, 64); q.addColorStop(0, '#ffa02e'); q.addColorStop(.5, '#f2551c'); q.addColorStop(1, '#ffa02e'); g.fillStyle = q; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#00000022'; for (let y = 0; y < 64; y += 4) g.fillRect(0, y, 64, 1);
  for (const [c, o, w] of [['#b32a0c', 3, 0], ['#fff2a8', 0, 0], ['#ffffff', 0, 6]]) { g.fillStyle = c; g.beginPath(); [[6,36+w],[32,10+w],[58,36+w],[58,54-w],[32,28-w],[6,54-w]].forEach(([x, y]) => g.lineTo(x, y+o)); g.fill(); }
  for (const x of [0, 60]) { g.fillStyle = '#3b2a4a'; g.fillRect(x, 0, 4, 64); g.fillStyle = '#ffd166'; for (let y = 4; y < 64; y += 16) { g.beginPath(); g.arc(x+2, y+4, 1.3, 0, TAU); g.fill(); } }
});
for (const p of level.pads) ribbon(4, -4, .07, .07, new THREE.MeshBasicMaterial({ map: padTex }), 1/2, p-2, p+3);
ribbon(HALF, -HALF, .05, .05, std({ map: canvasTex(128, 32, g => { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i+j)%2 ? '#fff' : '#1b1440'; g.fillRect(i*8, j*8, 8, 8); } }) }), 1/2, 0, 2);

function scatter(name, spots) {                        // spots: [x, y, z, 旋轉, 縮放]
  const d = new THREE.Object3D();
  if (!spots.length) return;
  M[name].traverse(o => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, o.material, spots.length); im.castShadow = !['lantern', 'tea_bush', 'cloud'].includes(name); im.receiveShadow = name === 'tea_bush';
    spots.forEach(([x, y, z, r, s], i) => { d.position.set(x, y, z); d.rotation.y = r; d.scale.setScalar(s); d.updateMatrix(); im.setMatrixAt(i, d.matrix); });
    world.add(im); im.computeBoundingSphere();
    if (salt) { const r = new THREE.InstancedMesh(o.geometry, o.material, spots.length); r.instanceMatrix = im.instanceMatrix; r.boundingSphere = im.boundingSphere; mirror.add(r); }
  });
}
if (isl) {
  const stalls = [[], [], []], lanterns = [], palms = [], wires = [];
  for (let i = 6; i < N; i += 13) for (const s of [1, -1]) if (rnd() < .6) {
    const a = at(i, s*(WALL+4.5)), [y, d] = ground(a.x, a.z);
    if (d > WALL+3) stalls[Math.floor(rnd()*3)].push([a.x, y-.15, a.z, a.h - s*Math.PI/2, 1.25]);   // 正面朝向賽道
  }
  for (let i = 0; i < N; i += 20) {                    // 橫跨賽道的燈籠串
    const L = at(i, WALL+1.2), Rr = at(i, -WALL-1.2);
    for (const e of [L, Rr]) wires.push(new THREE.Vector3(e.x, e.y-.5, e.z), new THREE.Vector3(e.x, e.y+8, e.z));
    let prev = null;
    for (let k = 0; k <= 8; k++) {
      const t = k/8, v = new THREE.Vector3(L.x+(Rr.x-L.x)*t, L.y+8-6*t*(1-t), L.z+(Rr.z-L.z)*t);
      if (prev) wires.push(prev, v); prev = v;
      if (k % 2) lanterns.push([v.x, v.y-.6, v.z, 0, .8]);
    }
  }
  for (let i = 0; i < 700 && palms.length < 170; i++) {
    const x = rnd()*400-200, z = rnd()*400-190, [y, d] = ground(x, z);
    if (d > WALL+11 && y > -.5) palms.push([x, y-.2, z, rnd()*6, .8+rnd()*.7]);
  }
  stalls.forEach((s, i) => scatter('stall'+i, s)); scatter('lantern', lanterns); scatter('palm', palms);
  world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wires), new THREE.LineBasicMaterial({ color: 0x2a1d3d })));
}
if (tea) {
  const bushes = [], lamps = [], cedars = [], houses = [], clouds = [], wires = [];
  // 茶樹沿路成排;d 檢查避免種到另一段路上
  for (let i = 0; i < N; i += 3) for (const s of [1, -1]) for (let r = 0; r < 4; r++) {
    const lat = WALL + 5.2 + r*3.4, a = at(i, s*lat), [y, d] = ground(a.x, a.z);
    if (d > lat-1.2) bushes.push([a.x, y-.15, a.z, a.h, .82+rnd()*.25]);
  }
  for (let i = 0; i < N; i += 7) for (const s of [1, -1]) {   // 霧區茶燈加密
    if (!fogAt(level, i) && i % 28) continue;
    const a = at(i, s*(HALF+1.9)); lamps.push([a.x, a.y-.1, a.z, a.h, 1]);
  }
  for (const i of [30, 118, 245, 352, 405, 545]) {
    const a = at(i, -(WALL+8)), [y, d] = ground(a.x, a.z); if (d > WALL+6) houses.push([a.x, y-.3, a.z, a.h + Math.PI/2, 1.15]);
  }
  const near = (list, x, z, q) => list.some(b => (b[0]-x)**2 + (b[2]-z)**2 < q*q);
  for (let i = 0; i < 900 && cedars.length < 130; i++) {
    const x = rnd()*380-190, z = rnd()*380-180, [y, d] = ground(x, z);
    if (d > WALL+19 && y > -3 && !near(houses, x, z, 7)) cedars.push([x, y-.3, z, rnd()*6, .9+rnd()*.9]);
  }
  for (let i = 0; i < 90; i++) { const a = rnd()*TAU, d = 175+rnd()*330; clouds.push([Math.sin(a)*d, -4+rnd()*3, Math.cos(a)*d, rnd()*6, 2.5+rnd()*5]); }
  const keep = bushes.filter(b => !near(houses, b[0], b[2], 5.5));
  scatter('tea_bush', keep); scatter('tealamp', lamps); scatter('cedar', cedars); scatter('teahouse', houses); scatter('cloud', clouds);
  // 流籠:橫越山谷來回
  const A = new THREE.Vector3(-165, 34, -30), B = new THREE.Vector3(150, 58, 45);
  const sagInto = (t, out) => out.lerpVectors(A, B, t).setY(A.y+(B.y-A.y)*t - 34*t*(1-t) + 12);
  for (let i = 0; i < 30; i++) wires.push(sagInto(i/30, new THREE.Vector3()), sagInto((i+1)/30, new THREE.Vector3()));
  for (let i = 0; i < 4; i++) {
    const g = M.gondola.clone(); g.scale.setScalar(1.6); g.rotation.y = Math.atan2(B.x-A.x, B.z-A.z); world.add(g);
    anim.push(now => sagInto(.5 - .5*Math.cos(now*.05 + i*Math.PI/4), g.position));
  }
  const g = at(0); for (const s of [1, -1]) { const e = at(0, s*(WALL+1.2)); wires.push(new THREE.Vector3(e.x, g.y-.5, e.z), new THREE.Vector3(e.x, g.y+11.2, e.z)); }
  wires.push(new THREE.Vector3(at(0, WALL+1.2).x, g.y+11.2, at(0, WALL+1.2).z), new THREE.Vector3(at(0, -WALL-1.2).x, g.y+11.2, at(0, -WALL-1.2).z));
  world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wires), new THREE.LineBasicMaterial({ color: 0x3c3a33 })));
}
if (salt) {
  const piles = [], egrets = [], stands = [], socks = [], wires = [], near = (list, x, z, q) => list.some(b => (b[0]-x)**2 + ((b.length > 3 ? b[2] : b[1])-z)**2 < q*q);
  for (let i = 0; i < 1500 && piles.length < 190; i++) {
    const x = rnd()*440-220, z = rnd()*440-210, [y, d] = ground(x, z);
    if (y === -.3 && d > WALL+7 && !near(piles, x, z, 5.5)) piles.push([x, -.42, z, rnd()*6, .7+rnd()*.75]);
  }
  for (let i = 0; i < 900 && egrets.length < 46; i++) {
    const x = rnd()*380-190, z = rnd()*380-180, [y, d] = ground(x, z);
    if (y < -1 && d > WALL+6 && d < 60) egrets.push([x, WY-.1, z, rnd()*6, 1.1+rnd()*.4]);
  }
  // 會轉的東西:本體一份、倒影一份
  const spin = (name, x, y, z, h, s, speed) => { for (const g of [world, mirror]) { const o = M[name].clone(), q = new THREE.Group(); q.position.set(x, y, z); q.rotation.y = h; q.scale.setScalar(s); q.add(o); g.add(q); anim.push(now => { o.rotation.z = now*speed; }); } };
  mills.forEach(([x, , z, h, s], i) => { const f = 1.45*s; spin('windmill_blades', x+Math.sin(h)*f, 5.7*s, z+Math.cos(h)*f, h, s, .8+i%3*.25); });
  for (const i of [40, 150, 215, 310, 365, 470, 545]) {
    const a = at(i, WALL+8), [y, d] = ground(a.x, a.z); if (d < WALL+6) continue;
    stands.push([a.x, WY+.1, a.z, a.h+Math.PI/2, 1.2]); spin('waterwheel', a.x, WY+2.45, a.z, a.h+Math.PI/2, 1.2, -.9);
  }
  // 風向袋:比實際陣風早 0.7 秒反應,看到它鼓起來就先準備
  for (const z of level.wind) for (let i = z.from-10; i <= z.to; i += 20) for (const s of [1, -1]) {
    const a = at(i, s*(WALL+2.6)), sc = 1.15, gy = ground(a.x, a.z)[0]-.2, o = M.windsock_sock.clone(); socks.push([a.x, gy, a.z, a.h, sc]);
    o.position.set(a.x, gy+4.55*sc, a.z); o.scale.setScalar(sc); o.rotation.order = 'YXZ'; o.rotation.y = a.h + z.dir*Math.PI/2; world.add(o);
    anim.push(now => { const w = Math.abs(windAt(level, Math.max(z.from+9, Math.min(z.to-9, i)), R.t+.7)); o.rotation.x += (1.3*(1-w) + Math.sin(now*9+i)*.07*(w+.2) - o.rotation.x)*.12; });
  }
  // 橫掃路面的風線,只在風吹時出現
  const sg = new THREE.BoxGeometry(.06, .03, 3), sm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .55 });
  for (let j = 0; j < 24; j++) {
    const o = new THREE.Mesh(sg, sm), ph = rnd()*40, hy = .35+rnd()*2.4, off = 3+j*1.5; world.add(o);
    anim.push(now => {
      const i = me.idx+Math.round(off), w = windAt(level, (i+N)%N, R.t); o.visible = Math.abs(w) > .12; if (!o.visible) return;
      const a = at(i, Math.sign(w)*((now*24+ph)%40-20)); o.position.set(a.x, a.y+hy, a.z); o.rotation.y = a.h+Math.PI/2; o.scale.z = .4+Math.abs(w);
    });
  }
  scatter('saltpile', piles); scatter('egret', egrets); scatter('windmill', mills); scatter('saltshed', sheds); scatter('waterwheel_stand', stands); scatter('windsock', socks);
  const y = at(0).y, [e, f] = [1, -1].map(s => at(0, s*(WALL+1.2)));
  for (const q of [e, f]) wires.push(new THREE.Vector3(q.x, y-.5, q.z), new THREE.Vector3(q.x, y+11.2, q.z));
  wires.push(new THREE.Vector3(e.x, y+11.2, e.z), new THREE.Vector3(f.x, y+11.2, f.z));
  world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wires), new THREE.LineBasicMaterial({ color: 0x4b6475 })));
}
if (port) {
  const cont = [[], [], []], signs = [[], [], []], cranes = [], boats = [], pods = [], wires = [];
  const land = (x, z, r) => [[0,0],[r,0],[-r,0],[0,r],[0,-r]].every(([a, b]) => { const [y, d] = ground(x+a, z+b); return y > 0 && d > WALL+3; });
  for (const i of [96, 262, 352, 392, 548]) { const a = at(i, WALL+9); if (land(a.x, a.z, 4)) cranes.push([a.x, a.y-.1, a.z, a.h+Math.PI/2, 1]); }
  const near = (list, x, z, q) => list.some(b => (b[0]-x)**2 + (b[2]-z)**2 < q*q);
  for (let i = 3; i < N; i += 5) for (const s of [1, -1]) for (const r of [6.5, 10]) {      // 貨櫃沿路堆疊
    const a = at(i, s*(WALL+r)); if (rnd() < .3 || !land(a.x, a.z, 2.6) || near(cranes, a.x, a.z, 9) || near(cont.flat(), a.x, a.z, r === 10 ? 3 : 6.6)) continue;
    for (let k = 0, n = 1+Math.floor(rnd()*(r === 10 ? 3.4 : 2)); k < n; k++) cont[Math.floor(rnd()*3)].push([a.x, a.y-.15+k*2.62, a.z, a.h+Math.PI/2+(rnd()-.5)*.05, 1]);
  }
  // 霓虹招牌面向來車,濕地上加同色反光;箭頭牌只放在右彎前
  const glow = ['#35e6ff', '#ff4fa3', '#ffc93c'].map(c => new THREE.MeshBasicMaterial({ transparent: true, opacity: .8, depthWrite: false, blending: THREE.AdditiveBlending, map: canvasTex(64, 64, g => { const q = g.createRadialGradient(32, 32, 2, 32, 32, 32); q.addColorStop(0, c); q.addColorStop(1, '#000'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); }) }));
  [[4,1,0],[74,-1,1],[104,1,0],[146,-1,1],[180,1,0],[204,-1,1],[222,1,2],[246,-1,0],[268,1,2],[345,1,2],[366,-1,1],[396,1,0],[428,1,2],[452,-1,1],[530,1,2],[562,-1,0],[586,1,1]].forEach(([i, s, t]) => {
    const a = at(i, s*(WALL+2.8)); signs[t].push([a.x, a.y-.1, a.z, a.h+Math.PI+s*.45, 1.15]); ribbon(s*(HALF+1), s*(HALF-6), .045, .045, glow[t], 1/9, i-6, i+3);
  });
  for (const [x, z, h] of [[-84,-62,.4],[-60,-20,2.1],[-20,-66,1.2],[6,-10,2.8],[-88,18,.2],[165,-40,.6],[172,60,2.4],[40,176,1.3],[-172,-30,.3]]) {
    const o = M.boat.clone(), q = rnd()*6; o.scale.setScalar(1.5); o.rotation.order = 'YXZ'; o.rotation.y = h; world.add(o); boats.push([x, 0, z]);
    anim.push(now => { o.position.set(x, WY-.35+Math.sin(now*1.3+q)*.45, z); o.rotation.x = Math.sin(now*1.1+q)*.09; o.rotation.z = Math.sin(now*.9+q*2)*.14; });
  }
  for (let i = 0; i < N; i += 2) {                       // 外海側消波塊
    const zone = level.waves.some(w => w.side > 0 && i > w.from-6 && i < w.to+6), a = at(i, WALL+(zone ? 7 : 17)+rnd()*1.5), [, d] = ground(a.x, a.z);
    if (d > WALL+5) pods.push([a.x, WY+.3+rnd()*.8, a.z, rnd()*6, 1.5+rnd()*.7]);
  }
  cont.forEach((c, i) => scatter('container'+i, c)); ['neon_fish', 'neon_bowl', 'neon_arrow'].forEach((n, i) => scatter(n, signs[i])); scatter('crane', cranes); scatter('tetrapod', pods);

  // 海浪機關:淹水範圍的地面斜紋、警示燈、浪
  const hatch = canvasTex(64, 64, g => { g.strokeStyle = '#6fd3ff'; g.lineWidth = 9; for (let k = -64; k < 128; k += 32) { g.beginPath(); g.moveTo(k, 64); g.lineTo(k+64, 0); g.stroke(); } });
  const lampG = new THREE.SphereGeometry(.42, 12, 8), ROWS = 7;
  for (const z of level.waves) {
    const s = z.side, mid = (z.from+z.to) >> 1, n = z.to-z.from+1;
    ribbon(s*HALF, -s*.5, .035, .035, new THREE.MeshBasicMaterial({ map: hatch, transparent: true, opacity: .22, depthWrite: false }), 1/4, z.from+4, z.to-4);
    const lm = new THREE.MeshBasicMaterial({ color: 0x40200c }), spots = [];
    for (let i = z.from-14; i <= z.to; i += 8) for (const q of [1, -1]) { const a = at(i, q*(WALL+1.9)); spots.push(a); wires.push(new THREE.Vector3(a.x, a.y-.3, a.z), new THREE.Vector3(a.x, a.y+3, a.z)); }
    const lamps = new THREE.InstancedMesh(lampG, lm, spots.length), d = new THREE.Object3D();
    spots.forEach((a, i) => { d.position.set(a.x, a.y+3.2, a.z); d.updateMatrix(); lamps.setMatrixAt(i, d.matrix); }); lamps.computeBoundingSphere(); world.add(lamps);
    // 浪:每格一列頂點,由海側拉到浪頭,浪頭隆起、白沫
    const geo = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(n*ROWS*3), 3), col = [], idx = [];
    for (let i = 0; i < n; i++) for (let r = 0; r < ROWS; r++) {
      const f = r === ROWS-1 ? 1 : r === ROWS-2 ? .7 : r === ROWS-3 ? .2 : .1*rnd(); col.push(.10+.85*f, .32+.65*f, .50+.5*f);
      if (i < n-1 && r < ROWS-1) { const k = i*ROWS+r; idx.push(k, k+1, k+ROWS, k+1, k+ROWS+1, k+ROWS); }
    }
    geo.setIndex(idx); geo.setAttribute('position', pos); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const wave = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .88, side: THREE.DoubleSide })); wave.frustumCulled = false; world.add(wave);
    const H = [-.6, .5, .55, .7, 1.25, 1.1, .02];        // 各列高度
    anim.push(now => {
      const c = waveAt(level, mid, R.t); lm.color.setHex(c.warn && (R.t+20)*2 % 1 < .5 ? 0xff7a1a : c.warn ? 0x8a3510 : 0x40200c);
      wave.visible = c.reach > 0; if (!wave.visible) return;
      for (let i = 0; i < n; i++) {
        const w = waveAt(level, z.from+i, R.t), e = w?.reach ?? 0, far = WALL+9, wob = Math.sin(i*.9+now*5)*.35*e, front = Math.min(far, e > .02 ? waveFront(track, { reach: e }) + wob : far);
        for (let r = 0; r < ROWS; r++) {
          const t = r/(ROWS-1), a = at(z.from+i, s*(far+(front-far)*Math.pow(t, .75))); pos.setXYZ(i*ROWS+r, a.x, a.y+.05+H[r]*Math.min(1, e*1.6)*(1+.15*Math.sin(i*1.7+r)), a.z);
        }
      }
      pos.needsUpdate = true;
    });
  }
  // 斜雨:一批線段跟著鏡頭,整塊往下捲
  const RH = 24, rain = []; for (let i = 0; i < 420; i++) { const x = rnd()*44-22, y = rnd()*RH, z = rnd()*44-22; for (const o of [0, RH]) rain.push(x, y+o, z, x+.28, y+o+1.1, z); }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rain, 3));
  const rl = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xa9c8ff, transparent: true, opacity: .32, depthWrite: false })); rl.frustumCulled = false; world.add(rl);
  anim.push(now => { const f = now*30 % RH; rl.position.set(camera.position.x-f*.25+3, camera.position.y-RH*.75-f+6, camera.position.z); });
  const y = at(0).y, [e, f] = [1, -1].map(s => at(0, s*(WALL+1.2)));
  for (const q of [e, f]) wires.push(new THREE.Vector3(q.x, y-.5, q.z), new THREE.Vector3(q.x, y+11.2, q.z));
  wires.push(new THREE.Vector3(e.x, y+11.2, e.z), new THREE.Vector3(f.x, y+11.2, f.z));
  world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wires), new THREE.LineBasicMaterial({ color: 0x7f8db0 })));
}
{
  const g = at(0), sign = new THREE.Mesh(new THREE.BoxGeometry(18, 3.2, .4), new THREE.MeshBasicMaterial({ map: canvasTex(1024, 180, c => {
    c.fillStyle = L.sign; c.fillRect(0, 0, 1024, 180); c.strokeStyle = '#ffd166'; c.lineWidth = 14; c.strokeRect(12, 12, 1000, 156);
    c.fillStyle = '#ffe9b0'; c.font = '900 120px "PingFang TC",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText([...level.name].join(' '), 512, 94);
  }) }));
  sign.position.set(g.x, g.y+9.6, g.z); sign.rotation.y = g.h; world.add(sign); world.userData.sign = sign;
}
// 小地圖:海島沿用原比例,其他關依範圍縮放置中;預先快取靜態賽道底圖,避免每幀重描 600 段 Path2D
const xs = track.pts.map(p => p.x), zs = track.pts.map(p => p.z), mid = a => (Math.min(...a)+Math.max(...a))/2, span = a => Math.max(...a)-Math.min(...a);
const k = Math.min(.58, 170/Math.max(span(xs), span(zs))), ox = isl ? 95 : 95+mid(xs)*k, oz = isl ? 100 : 95+mid(zs)*k;
const bg = document.createElement('canvas'); bg.width = bg.height = 380;
{
  const g = bg.getContext('2d'), p2 = new Path2D(); g.scale(2, 2);
  track.pts.forEach(p => p2.lineTo(ox-p.x*k, oz-p.z*k)); p2.closePath();
  g.lineJoin = 'round'; g.lineWidth = 12; g.strokeStyle = '#0d0826'; g.stroke(p2); g.lineWidth = 7; g.strokeStyle = '#fff6e8'; g.stroke(p2);
  const a = at(0, -HALF*2), b = at(0, HALF*2); g.lineWidth = 4; g.strokeStyle = '#ff4a2e'; g.beginPath(); g.moveTo(ox-a.x*k, oz-a.z*k); g.lineTo(ox-b.x*k, oz-b.z*k); g.stroke();   // 起跑線
}
// 風區(藍)、海浪區(橘):底圖上色,旁邊的箭頭指出風或浪往哪邊去;吹起來或浪要來時由 hud 疊上亮色
const zones = [...(level.wind ?? []).map(z => ({ ...z, to2: z.dir, c: '#4fb4ff', on: '#1560ff', hot: t => gust(t) })), ...(level.waves ?? []).map(z => ({ ...z, to2: -z.side, c: '#ff9a2e', on: '#ff3b1f', hot: t => { const w = waveAt(level, (z.from+z.to) >> 1, t); return w.reach > 0 ? 1 : w.warn && t*4 % 2 < 1 ? .9 : 0; } }))].map(z => {
  const g = bg.getContext('2d'), path = new Path2D();
  for (let i = z.from; i <= z.to; i++) { const p = at(i); path.lineTo(ox-p.x*k, oz-p.z*k); }
  g.lineCap = 'butt'; g.lineWidth = 7; g.strokeStyle = z.c; g.stroke(path);
  const mid = (z.from+z.to) >> 1, P = l => { const p = at(mid, l/k); return [ox-p.x*k, oz-p.z*k]; }, [x0, y0] = P(-z.to2*17), [x1, y1] = P(-z.to2*7), dx = (x1-x0)/10, dy = (y1-y0)/10;
  for (const [w, c] of [[6, '#0d0826'], [2.8, z.c]]) { g.lineWidth = w; g.strokeStyle = c; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.moveTo(x1-dx*4-dy*4, y1-dy*4+dx*4); g.lineTo(x1, y1); g.lineTo(x1-dx*4+dy*4, y1-dy*4-dx*4); g.stroke(); }
  return { path, on: z.on, hot: z.hot };
});
const map = { x: x => ox-x*k, z: z => oz-z*k, bg, zones };
world.visible = false; scene.add(world);
return { level, track, world, sky, anim, map };
}

const worlds = {}, fogCol = new THREE.Color(); let W;
function setLevel(i) {
  const level = LEVELS[i], L = level.look;
  if (W) W.world.visible = false;
  W = worlds[level.id] ??= buildWorld(level); W.world.visible = true;
  fogCol.set(L.fog); scene.fog.color.copy(fogCol); scene.background = fogCol;
  hemi.color.set(L.hemi[0]); hemi.groundColor.set(L.hemi[1]); hemi.intensity = L.hemi[2];
  sun.color.set(L.sun[0]); sun.intensity = L.sun[1];
}

// ---------- 音效 ----------
let ac, sfx;
const sound = (name, arg, vol) => sfx?.play(name, vol, arg), near = o => Math.max(0, 1-Math.hypot(o.x-me.x, o.z-me.z)/45);   // 別台車:越遠越小聲
// 生成的曲子有收尾與靜音,所以不整首循環:播到 a+len 無縫跳回 a(levels.js 的 music,整數小節)
const getMute = () => { try { return localStorage.nmdMute === '1'; } catch { return false; } };
const setMute = v => { try { localStorage.nmdMute = v ? '1' : '0'; } catch {} };
const musicBufs = {};                                  // 檔名 → 解碼中的 Promise
let musicSrc, musicGain, master, wanted, muted = getMute();
function toggleMute() {
  muted = !muted; setMute(muted); if (master) master.gain.value = +!muted;   // 配樂和音效一起關
  for (const id of ['bMute', 'mMute']) $(id).textContent = muted ? '🔇' : '🔊';
}
if (muted) $('bMute').textContent = $('mMute').textContent = '🔇';
$('mMute').onclick = toggleMute;
addEventListener('keydown', e => { if (e.code === 'KeyM' && !e.repeat) toggleMute(); });
async function loadMusic({ file, a: LOOP_A, len, once }) {
  const LOOP_B = LOOP_A + len, r = await fetch(`./assets/${file}`); if (!r.ok) throw Error(`${file} ${r.status}`);
  const b = await ac.decodeAudioData(await r.arrayBuffer()), n = Math.round(.03*b.sampleRate);
  const a0 = Math.round(LOOP_A*b.sampleRate)-n, b0 = Math.round(LOOP_B*b.sampleRate)-n;
  if (once) {                                          // 短曲:尾端 0.4 秒淡出,避免硬切
    const f = Math.round(.4*b.sampleRate), e = Math.min(b.length, b0+n);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < f; i++) d[e-1-i] *= i/f; }
  } else if (a0 >= 0 && b0 + n <= b.length) {
    for (let c = 0; c < b.numberOfChannels; c++) {     // 接點前 30ms 淡入 LOOP_A 之前的聲音,避免爆音
      const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[b0+i] += (d[a0+i]-d[b0+i]) * i/n;
    }
  }
  return b;
}
function stopMusic() {                                 // 0.2 秒淡出
  wanted = null; if (!musicSrc) return; const n = ac.currentTime, g = musicSrc.fade.gain;
  g.cancelScheduledValues(n); g.setTargetAtTime(0, n, .06); musicSrc.stop(n+.3); musicSrc = null;
}
async function playMusic(m) {
  stopMusic(); wanted = m; let buf;
  try { buf = await (musicBufs[m.file] ??= loadMusic(m)); }
  catch (e) { delete musicBufs[m.file]; return console.warn('配樂無法播放', e); }
  if (wanted !== m || musicSrc) return;                // 解碼期間已換畫面
  if (!musicGain) { musicGain = ac.createGain(); musicGain.gain.value = paused ? .15 : .5; musicGain.connect(master); }
  musicSrc = ac.createBufferSource(); musicSrc.buffer = buf; const fade = musicSrc.fade = ac.createGain(); musicSrc.connect(fade).connect(musicGain);
  if (m.once) return musicSrc.start(0, m.a, m.len);
  fade.gain.value = 0; fade.gain.setTargetAtTime(1, ac.currentTime, .06);
  Object.assign(musicSrc, { loop: true, loopStart: m.a, loopEnd: m.a+m.len });
  musicSrc.playbackRate.value = playing && shownLap === LAPS ? 1.08 : 1;
  musicSrc.start();
}
function audioOn() {
  if (ac) return ac.resume();
  ac = new AudioContext(); master = ac.createGain(); master.gain.value = +!muted; master.connect(ac.destination); sfx = makeSfx(ac, master);
}

// ---------- 輸入 ----------
const keys = new Set(); let itemPressed = false;
const GAME = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'];
addEventListener('keydown', e => {
  if (!playing) return;
  if (e.code === 'Escape' && !e.repeat) return pause(!paused);
  if (paused) return;
  if (GAME.includes(e.code)) e.preventDefault();
  if (e.code === 'KeyE' && !e.repeat) itemPressed = true;
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); touchSteer = 0; });
const on = (...c) => c.some(k => keys.has(k)) ? 1 : 0;

// 觸控:自動油門;左半邊以按下處為中心左右滑,右側按鈕共用鍵盤的 keys
let touch = false, touchSteer = 0, tiltVal = 0, tiltAsk, tilt = false; try { tilt = localStorage.nmdTilt === '1'; } catch {}
function touchOn() { if (touch) return; touch = true; document.body.classList.add('touch'); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); }
if (matchMedia('(pointer: coarse)').matches) touchOn();
addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touchOn(); }, true);
addEventListener('contextmenu', e => { if (touch) e.preventDefault(); });
function hold(el, down, move, up) {
  let id = null;
  el.addEventListener('pointerdown', e => { if (id !== null) return; id = e.pointerId; el.setPointerCapture(id); el.classList.add('on'); down(e); });
  el.addEventListener('pointermove', e => { if (e.pointerId === id) move?.(e); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { if (e.pointerId === id) { id = null; el.classList.remove('on'); up?.(); } });
}
{
  const REACH = 55, knob = $('knob'), dot = knob.firstElementChild; let x0 = 0;
  const steerTo = dx => { dx = Math.max(-REACH, Math.min(REACH, dx)); touchSteer = Math.abs(dx) < 5 ? 0 : -dx/REACH; dot.style.translate = `${dx}px`; };
  hold($('pad'), e => { const r = $('pad').getBoundingClientRect(); x0 = e.clientX; knob.style.left = `${e.clientX-r.left}px`; knob.style.top = `${e.clientY-r.top}px`; steerTo(0); },
    e => steerTo(e.clientX-x0), () => { steerTo(0); knob.style.left = knob.style.top = ''; });
  for (const [id, code] of [['bDrift', 'Space'], ['bBrake', 'ArrowDown']]) hold($(id), () => keys.add(code), null, () => keys.delete(code));
  hold($('bItem'), () => { itemPressed = true; }); $('bMute').onclick = toggleMute; $('bPause').onclick = () => pause(true);

  // 傾斜轉向:選單和暫停畫面都能切換。iOS 每次重新載入都要在點擊當下再要一次權限,所以開賽時也會呼叫 tiltAsk
  const btns = [$('mTilt'), $('pTilt')], label = t => { for (const b of btns) b.textContent = t; };
  const show = () => { document.body.classList.toggle('tilt', tilt); label(tilt ? '轉向：傾斜手機' : '轉向：手指滑動'); $('how').textContent = tilt ? '手機像方向盤一樣左右傾斜' : '左半邊左右滑動轉向'; if (!tilt) { tiltVal = 0; steerTo(0); } };
  const setTilt = v => { tilt = v; try { localStorage.nmdTilt = v ? '1' : '0'; } catch {} show(); };
  const lean = e => { if (!tilt || e.beta === null || e.gamma === null) return; tiltSeen = true; tiltVal = tiltSteer(e.beta, e.gamma, screen.orientation?.angle ?? window.orientation ?? 0); dot.style.translate = `${-tiltVal*REACH}px`; };
  let tiltSeen = false, asked = false;
  tiltAsk = async () => {
    if (!tilt || asked) return; asked = true;
    let ok = 'DeviceOrientationEvent' in window;
    if (ok && DeviceOrientationEvent.requestPermission) ok = await DeviceOrientationEvent.requestPermission().catch(() => '') === 'granted';
    if (ok) { addEventListener('deviceorientation', lean); await new Promise(r => setTimeout(r, 1500)); ok = tiltSeen; }
    if (ok || !tilt) return;
    asked = false; removeEventListener('deviceorientation', lean); setTilt(false); label('讀不到傾斜，改用滑動'); if (playing) say('改用滑動轉向', 1.5);
  };
  for (const b of btns) b.onclick = () => { setTilt(!tilt); tiltAsk(); };
  show();
}

// ---------- 比賽物件 ----------
let R, me, playing = false, paused = false, shake = 0, danger = Infinity, warnT = 0, wrongT = 0, chosen = 0, dyn, views, boxViews, shotViews, acc = 0, camH = 0, msgT = 0, endTimer = 0;
const sparkGeo = new THREE.SphereGeometry(.09, 6, 4), sparks = [], sparkPool = [];
const boxMat = new THREE.MeshStandardMaterial({ color: 0xffd98a, emissive: 0xffa030, emissiveIntensity: 1.1, transparent: true, opacity: .5, side: THREE.DoubleSide, depthWrite: false });
M.itembox.traverse(o => { if (o.material?.name === 'item_glass') { o.material = boxMat; o.castShadow = false; } });
const liveShots = new Set();

// ---------- 衝刺特效:噴焰、輪後光帶、點火光環、速度線 ----------
// 頂點色 = 亮度(0 為透明,>1 會白熱),顏色由材質決定;每台車一組,換場重複使用
const BOOST = { chili: 0xff4a14, pad: 0xffa51e, small: 0x22d8f0, big: 0xff3fb4, slip: 0xbfe9ff }, TRAIL = 18, CALM = matchMedia('(prefers-reduced-motion:reduce)').matches;
const glowMesh = (pos, lum, idx, color) => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(lum.flatMap(l => [l, l, l]), 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); m.material.color = color; m.frustumCulled = false; m.visible = false; return m;
};
const strip = (idx, a, b, n) => { for (let j = 0; j < n; j++) { const k = (j+1) % n; idx.push(a+j, a+k, b+k, a+j, b+k, b+j); } };
const FX = RACERS.map(() => {
  const color = new THREE.Color(), pos = [], lum = [], idx = [], S = 10;
  for (const side of [-1, 1]) for (const [r, len, hot] of [[.19, 2.1, .8], [.1, 1.2, 3.2]]) [[.5, 0, 1], [1, .16, 1], [.7, .5, .5], [0, 1, 0]].forEach(([w, l, b], q) => {   // 外焰、焰心
    if (q) strip(idx, pos.length/3-S, pos.length/3, S);
    for (let j = 0; j < S; j++) { const a = j/S*TAU; pos.push(side*.385+Math.cos(a)*w*r, l*len*.16+Math.sin(a)*w*r, -l*len); lum.push(b*hot); }
  });
  const flame = glowMesh(pos, lum, idx, color); flame.position.set(0, .59, -1.36);              // 排氣管口
  const ringP = [], ringI = []; for (const w of [.8, .94, 1]) for (let j = 0; j < 28; j++) ringP.push(Math.cos(j/28*TAU)*w, Math.sin(j/28*TAU)*w, 0);
  strip(ringI, 0, 28, 28); strip(ringI, 28, 56, 28);
  const ring = glowMesh(ringP, Array.from({ length: 84 }, (_, j) => [0, 2.2, 0][j/28|0]), ringI, color); ring.position.set(0, .8, -1.5);
  const ti = [], tl = []; for (let b = 0; b < 2; b++) for (let j = 0; j < TRAIL; j++) { const o = (b*TRAIL+j)*3; tl.push(0, 1.5*(1-j/(TRAIL-1))**1.5, 0); if (j < TRAIL-1) ti.push(o, o+1, o+4, o, o+4, o+3, o+1, o+2, o+5, o+1, o+5, o+4); }
  const trail = glowMesh(new Array(TRAIL*18).fill(0), tl, ti, color); trail.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  return { color, flame, ring, trail, ember: new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), path: [], glow: 0, burst: 0 };
});
for (const f of FX) f.ember.color = f.color;
const lines = (() => {                                 // 掛在鏡頭前、沿視線方向流過的細線;前後兩段相同,循環看不出接縫
  const pos = [], lum = [], idx = [];
  for (let i = 0; i < 44; i++) {
    const a = Math.random()*TAU, r = 3.4+Math.random()*3, z = -Math.random()*12, l = 2+Math.random()*4, w = .012+Math.random()*.02, c = Math.cos(a), s = Math.sin(a);
    for (const q of [z, z-12]) { const o = pos.length/3; pos.push(c*r-s*w, s*r+c*w, q, c*r+s*w, s*r-c*w, q, c*r, s*r, q-l); lum.push(1, 1, 0); idx.push(o, o+1, o+2); }
  }
  const m = glowMesh(pos, lum, idx, new THREE.Color(0xfff3dc)); m.material.depthTest = false; m.material.opacity = 0; m.renderOrder = 9; camera.add(m); scene.add(camera); return m;
})();
function ignite(k, c) { const f = FX[k.racer]; f.hot = c === BOOST.chili; f.color.set(c); f.burst = 1; if (f.glow < .05) f.path.length = 0; }
function boostFx(k, f, dt, now) {
  const on = playing && k.boost > 0;
  f.glow += ((on ? 1 : 0) - f.glow) * Math.min(1, (on ? 14 : 6)*dt); f.burst = Math.max(0, f.burst-2.6*dt);
  const lit = f.glow > .02; f.flame.visible = f.trail.visible = lit; f.ring.visible = f.burst > 0;
  if (f.burst) { f.ring.scale.setScalar(.7+(1-f.burst)*2.1); f.ring.material.opacity = f.burst*f.burst; }
  if (!lit) return;
  const t = now*40+k.racer*9; f.flame.scale.set(1, f.glow*(.95+.1*Math.sin(t*1.3)), f.glow*(.9+.14*Math.sin(t)+.1*Math.sin(t*.63))); f.trail.material.opacity = f.glow*.8;
  const s = Math.sin(k.h), c = Math.cos(k.h), P = f.path, head = [k.x-s*.95, k.y+.1, k.z-c*.95, c, s];
  if (on) { if (P.length > 1 && Math.hypot(head[0]-P[1][0], head[2]-P[1][2]) < .7) P[0] = head; else { P.unshift(head); if (P.length > TRAIL) P.pop(); } }
  const a = f.trail.geometry.attributes.position; let o = 0;
  for (const side of [-.74, .74]) for (let j = 0; j < TRAIL; j++) { const [x, y, z, c, s] = P[Math.min(j, P.length-1)], w = .2*(1-.6*j/TRAIL); for (const e of [-w, 0, w]) a.setXYZ(o++, x+c*(side+e), y, z-s*(side+e)); }
  a.needsUpdate = true;
}

// ---------- 甩尾特效:輪胎煙、火花、輪光、胎痕 ----------
// ponytail: 只做玩家這台,電腦車手的規則是不甩尾(sim.js 的 drift: false)
const softTex = blobs => canvasTex(64, 64, c => { for (const [x, y, r, a] of blobs) { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); } });
const quads = (n, opt) => {                            // 一次繪製最多 n 片:中心 ± 軸A ± 軸B;live 是還活著的粒子
  const g = new THREE.BufferGeometry(), P = new THREE.BufferAttribute(new Float32Array(n*12), 3), C = new THREE.BufferAttribute(new Float32Array(n*16), 4), idx = [], uv = [];
  for (let o = 0; o < n*4; o += 4) { idx.push(o, o+1, o+2, o, o+2, o+3); uv.push(0, 0, 1, 0, 1, 1, 0, 1); }
  g.setAttribute('position', P.setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', C.setUsage(THREE.DynamicDrawUsage)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...opt })); m.frustumCulled = false; scene.add(m);
  let at = 0;
  const q = { m, live: [],
    add(o) { if (q.live.length > n-4) q.live.shift(); o.T = o.t; q.live.push(o); },
    put(p, a, b, c, alpha) { for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.setXYZ(at, p.x+a.x*s+b.x*t, p.y+a.y*s+b.y*t, p.z+a.z*s+b.z*t); C.setXYZW(at++, c.r, c.g, c.b, alpha); } },
    run(dt, each) { q.live = q.live.filter(o => (o.t -= dt) > 0); for (const o of q.live) each(o, o.t/o.T); m.visible = at > 0; g.setDrawRange(0, at*1.5); P.needsUpdate = C.needsUpdate = true; at = 0; } };
  return q;
};
const NEAR = { polygonOffset: true, polygonOffsetUnits: -40000, toneMapped: false };   // 深度往鏡頭拉約 1.5 公尺,貼地的光和煙才不會被路面切出硬邊
const DRIFT = [0xffb648, BOOST.small, BOOST.big].map(c => new THREE.Color(c)), SOOT = new THREE.Color(0x0b0810), HAZE = DRIFT.map((c, i) => new THREE.Color(0xe4dde6).lerp(c, i*.35));   // 火花顏色 = 放開後的噴射顏色
const smoke = quads(64, { map: softTex([[32, 32, 26, .5], [20, 26, 16, .5], [43, 24, 15, .45], [26, 43, 15, .45], [42, 41, 17, .5]]), ...NEAR }), skid = quads(84, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
const fire = quads(130, { map: softTex([[32, 32, 32, .7], [32, 32, 14, 1]]), blending: THREE.AdditiveBlending, fog: false, ...NEAR }); fire.m.renderOrder = 1;
const drift = { tier: 0, flash: 0, last: [] }, vA = new THREE.Vector3(), vB = new THREE.Vector3(), eyeX = new THREE.Vector3(), eyeY = new THREE.Vector3(), eyeZ = new THREE.Vector3();
function driftFx(k, v, dt, now) {                      // 煙和火花的位置是相對車子的,才不會一放出來就衝到鏡頭前
  const on = playing && k.drift, tier = on ? driftTier(k.charge) : 0, c = DRIFT[tier], s = Math.sin(k.h), co = Math.cos(k.h), up = tier > drift.tier, jit = a => (Math.random()-.5)*a, some = rate => rate*dt + Math.random() | 0;
  if (up) sound('charge', tier);
  drift.flash = up ? 1 : Math.max(0, drift.flash-3*dt); drift.tier = tier;
  smoke.m.position.copy(v.o.position); fire.m.position.copy(v.o.position); camera.matrixWorld.extractBasis(eyeX, eyeY, eyeZ);
  const vel = (back, out, y) => new THREE.Vector3(-s*back - co*out*k.drift, y, -co*back + s*out*k.drift);        // 往後、往彎外甩
  if (on) {
    v.o.updateMatrix(); const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
    [-.74, .74].forEach((x, i) => {
      const w = new THREE.Vector3(x*cy - .95*sy, .04, -x*sy - .95*cy).applyMatrix4(v.o.matrix), p = drift.last[i], far = p ? p.distanceTo(w) : 0;
      if (far > .5 && far < 5) { const b = w.clone().sub(p).multiplyScalar(.5); skid.add({ p: p.clone().add(w).multiplyScalar(.5), b, a: new THREE.Vector3(b.z, 0, -b.x).setLength(.13), t: 1 }); }
      if (!p || far > .5) drift.last[i] = w;
      const hub = w.clone().sub(v.o.position);
      for (let n = some(24); n--;) smoke.add({ p: hub.clone().add(vA.set(jit(.3), .2, jit(.3))), v: vel(5+Math.random()*4, 2+jit(2), .7+Math.random()), c: HAZE[tier], spin: Math.random()*TAU, size: .8+Math.random()*.5, t: .5 });
      for (let n = some([30, 55, 85][tier]) + (up ? 18 : 0); n--;) fire.add({ p: hub.clone(), v: vel(4+Math.random()*9, 3+jit(up ? 14 : 7), 1+Math.random()*(up ? 6 : 4)), c, t: .2+Math.random()*.2 });
      const g = .42+.14*tier + .07*Math.sin(now*37+i) + drift.flash*.6;
      fire.put(vB.copy(hub).setY(hub.y+.15), eyeX.clone().multiplyScalar(g), eyeY.clone().multiplyScalar(g), c, .3+.15*tier+.4*drift.flash);
    });
    if (tier) fire.put(vB.set(0, .06, 0), vA.setFromMatrixColumn(v.o.matrix, 0).multiplyScalar(1.9), eyeX.setFromMatrixColumn(v.o.matrix, 2).multiplyScalar(2.3), c, .1+.1*tier+.3*drift.flash);    // 車底光
  } else drift.last.length = 0;
  camera.matrixWorld.extractBasis(eyeX, eyeY, eyeZ);
  skid.run(dt, (o, l) => skid.put(o.p, o.a, o.b, SOOT, Math.min(1, l*2)*.55));
  smoke.run(dt, (o, l) => { o.p.addScaledVector(o.v, dt); const z = o.size*(1.35-l), a = Math.cos(o.spin)*z, b = Math.sin(o.spin)*z; vA.copy(eyeX).multiplyScalar(a).addScaledVector(eyeY, b); vB.copy(eyeX).multiplyScalar(-b).addScaledVector(eyeY, a); smoke.put(o.p, vA, vB, o.c, l*.6); });
  fire.run(dt, (o, l) => { o.p.addScaledVector(o.v, dt); o.v.y -= 16*dt; if (o.p.y < .04) o.v.y = Math.abs(o.v.y)*.4; fire.put(o.p, vA.copy(o.v).multiplyScalar(.03), vB.crossVectors(o.v, eyeZ).setLength(.075), o.c, Math.min(1, l*2)); });
}

// ---------- 道具特效:光、光圈、濺汁、星星;所有車共用四次繪製 ----------
const V3 = THREE.Vector3, tint = c => new THREE.Color(c), any = Math.random;
const glow = quads(500, { map: fire.m.material.map, blending: THREE.AdditiveBlending, fog: false, ...NEAR });
const wave = quads(32, { map: canvasTex(128, 128, c => { const g = c.createRadialGradient(64, 64, 34, 64, 64, 63); g.addColorStop(0, '#fff0'); g.addColorStop(.72, '#ffffff70'); g.addColorStop(.86, '#fff'); g.addColorStop(1, '#fff0'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); }), blending: THREE.AdditiveBlending, fog: false, ...NEAR });
const goo = quads(260, { map: canvasTex(64, 64, c => { const g = c.createRadialGradient(24, 22, 2, 32, 32, 30); g.addColorStop(0, '#fff'); g.addColorStop(.3, '#f0f0f0'); g.addColorStop(1, '#cfcfcf'); c.fillStyle = g; c.beginPath(); c.arc(32, 32, 30, 0, TAU); c.fill(); }), ...NEAR });
const star = quads(80, { map: canvasTex(64, 64, c => { c.beginPath(); for (let i = 0; i < 10; i++) { const a = i*Math.PI/5-Math.PI/2, q = i % 2 ? 13 : 28; c.lineTo(32+Math.cos(a)*q, 33+Math.sin(a)*q); } c.closePath(); c.lineJoin = 'round'; c.lineWidth = 5; c.strokeStyle = '#c8641a'; c.stroke(); c.fillStyle = '#fff'; c.fill(); }), fog: false, ...NEAR });
goo.m.renderOrder = 1; wave.m.renderOrder = glow.m.renderOrder = 2; star.m.renderOrder = 3;
const HUE = { gold: tint(0xffb038), lamp: tint(0xff8a24), red: tint(0xff3a10), steel: tint(0x8fdcff), white: tint(0xfff2d8), tea: tint(0xf3cfa0), brew: tint(0xb8642a), pearl: tint(0x3a1c14), mango: tint(0xff9a0c), pulp: tint(0xffd23c), star: tint(0xffdc4a) };
const UPX = new V3(1, 0, 0), UPZ = new V3(0, 0, 1), vC = new V3();
// on:跟著哪台車跑(位置相對於車);y:地面高度,濺汁落地後留在路上
function fling(q, n, c, out, up, { p = [0, .8, 0], on, y = .05, size = .2, t = .6, g = 14 } = {}) {
  while (n--) { const a = any()*TAU, w = .35+any()*.65; q.add({ p: new V3(...p), v: new V3(Math.sin(a)*out*w, up*(.3+any()*.7), Math.cos(a)*out*w), c, on, y, g, size: size*(.6+any()*.8), t: t*(.6+any()*.4), spin: any()*TAU }); }
}
const hoop = (c, size, { p = [0, .12, 0], on, flat = true, t = .45 } = {}) => wave.add({ p: new V3(...p), c, on, flat, size, t });
const domeMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: HUE.steel }, a: { value: 1 }, t: { value: 0 } },
  vertexShader: 'varying vec3 n, e, q; void main(){ vec4 m = modelViewMatrix*vec4(position,1.); n = normalMatrix*normal; e = -m.xyz; q = position; gl_Position = projectionMatrix*m; }',
  fragmentShader: 'uniform vec3 c; uniform float a, t; varying vec3 n, e, q; void main(){ float r = pow(1.-abs(dot(normalize(n), normalize(e))), 2.6), s = smoothstep(.93, 1., sin(q.y*5.-t*4.)); gl_FragColor = vec4(c, (r*.95+s*.16+.03)*a); }' });
const domeGeo = new THREE.SphereGeometry(1, 28, 12, 0, TAU, 0, Math.PI/2);
const DOMES = RACERS.map(() => new THREE.Mesh(domeGeo, domeMat.clone()));             // 每個位置一顆,換場重複使用
function useFx(k, it) {
  const on = views[k.id].o;
  if (it === 'box') { hoop(HUE.gold, 3, { on }); hoop(HUE.gold, 1.7, { on, flat: false, p: [0, 1.2, 0], t: .25 }); fling(glow, 22, HUE.gold, 5, 7, { on, size: .13, t: .7 }); fling(glow, 8, HUE.lamp, 2.5, 3, { on, size: .5, t: .35, g: 0 }); }
  if (it === 'chili') { hoop(HUE.red, 4, { on }); fling(glow, 26, HUE.red, 5, 6, { on, size: .5, t: .5, g: -4 }); fling(glow, 20, HUE.gold, 7, 8, { on, size: .12, t: .7 }); }
  if (it === 'pearl') { const p = [Math.sin(k.h)*2, .8, Math.cos(k.h)*2]; hoop(HUE.tea, 1.7, { on, p, flat: false, t: .3 }); fling(goo, 12, HUE.tea, 3.5, 4, { on, p, size: .13 }); }
  if (it === 'puddle') { const p = [-Math.sin(k.h)*2, .5, -Math.cos(k.h)*2]; fling(goo, 18, HUE.mango, 3.5, 5, { on, p, size: .16, t: .8 }); }
  if (it === 'lid') { hoop(HUE.steel, 3.4, { on }); fling(glow, 16, HUE.steel, 3, 6, { on, size: .13, t: .7, g: 4 }); }
  if (it === 'hit') { hoop(HUE.white, 2.1, { on, flat: false, p: [0, 1, 0], t: .22 }); fling(star, 9, HUE.star, 5, 8, { on, size: .32, t: .9 }); }
  if (it === 'break') { hoop(HUE.steel, 4.2, { on }); hoop(HUE.white, 2.2, { on, flat: false, p: [0, 1.2, 0], t: .22 }); fling(glow, 34, HUE.steel, 9, 7, { on, p: [0, 1.4, 0], size: .13, t: .6 }); fling(glow, 14, HUE.gold, 7, 8, { on, p: [0, 1.4, 0], size: .1, t: .7 }); }
}
function splash(s, pearl) {                            // 打中時跟著被打中的車,玩家才看得到
  sound('splat', 0, near(s));
  const k = R.karts.find(k => (k.x-s.x)**2+(k.z-s.z)**2 < 12), on = k && views[k.id].o, p = k ? [s.x-k.x, .5, s.z-k.z] : [s.x, s.y+.5, s.z], o = { on, p, y: k ? .05 : s.y+.08, t: 1.1 };
  hoop(pearl ? HUE.tea : HUE.mango, 3, { on, p: [p[0], p[1]-.35, p[2]] });
  fling(goo, 26, pearl ? HUE.tea : HUE.mango, 6, 8, { ...o, size: .22 }); fling(goo, 12, pearl ? HUE.pearl : HUE.pulp, 5, 9, { ...o, size: .17 });
}
function shieldFx(k, v, dt, now) {
  const up = k.shield > 0, u = v.dome.material.uniforms;
  if (v.shield > .3 && !up) useFx(k, 'break');         // 被打掉或撞掉;時間到則只是淡出
  v.shield = k.shield; v.pop = up ? v.pop + (1-v.pop)*Math.min(1, 9*dt) : 0;
  v.dome.visible = up; if (!up) return;
  const end = k.shield < 1.6 ? .55+.45*Math.sin(now*13) : 1, z = v.pop*(1+.02*Math.sin(now*5));     // 快到期時明暗閃動
  v.dome.scale.set(1.9*z, 2.5*z, 2.2*z); u.a.value = end*v.pop; u.t.value = now; v.lid.scale.setScalar(v.pop);
  for (let i = 0; i < 3; i++) { const a = now*2.6+i*TAU/3; glow.put(vC.set(Math.sin(a)*1.95, .9+.35*Math.sin(now*3+i*2), Math.cos(a)*2.1).add(v.o.position), vA.copy(eyeX).multiplyScalar(.26), vB.copy(eyeY).multiplyScalar(.26), HUE.white, .8*end); }
}
function itemFx(dt, now) {
  camera.matrixWorld.extractBasis(eyeX, eyeY, eyeZ);
  const face = (q, p, z, c, a) => q.put(p, vA.copy(eyeX).multiplyScalar(z), vB.copy(eyeY).multiplyScalar(z), c, a), flat = (q, p, z, c, a) => q.put(p, vA.copy(UPX).multiplyScalar(z), vB.copy(UPZ).multiplyScalar(z), c, a);
  const turned = (q, p, z, c, a, r) => { const s = Math.sin(r)*z, k = Math.cos(r)*z; q.put(p, vA.copy(eyeX).multiplyScalar(k).addScaledVector(eyeY, s), vB.copy(eyeX).multiplyScalar(-s).addScaledVector(eyeY, k), c, a); };
  R.karts.forEach((k, i) => {
    const v = views[i], at = v.o.position; shieldFx(k, v, dt, now);
    if (k.spin) for (let j = 0; j < 5; j++) { const a = now*6+j*TAU/5; turned(star, vC.set(Math.sin(a)*1.15, 2.5+.12*Math.sin(a*2), Math.cos(a)*1.15).add(at), .3, HUE.star, Math.min(1, k.spin*4), Math.sin(now*5+j)*.4); }
    if (k.boost && v.fx.hot && any() < 45*dt) fling(glow, 1, any() < .5 ? HUE.red : HUE.lamp, 1.6, 3, { on: v.o, p: [(any()-.5)*1.4-Math.sin(k.h), .5, (any()-.5)*1.4-Math.cos(k.h)], size: .4, t: .4, g: -6 });
  });
  R.boxes.forEach((b, i) => {
    const o = boxViews[i], z = o.userData.z = b.t ? 0 : (o.userData.z ?? 1) + (1-(o.userData.z ?? 1))*Math.min(1, 8*dt); o.scale.setScalar(Math.max(.01, z)); if (b.t) return;
    const p = .85+.15*Math.sin(now*3+i); face(glow, o.position, 1.7*z*p, HUE.lamp, .3); flat(glow, vC.set(b.x, b.y+.08, b.z), 1.5*z*p, HUE.gold, .3);
  });
  for (const [s, o] of shotViews) {
    if ('owner' in s) {
      const q = o.userData.last ?? o.position; face(glow, o.position, 1.3, HUE.brew, .7);
      for (let j = 0; j < 4; j++) glow.add({ p: new V3().lerpVectors(q, o.position, j/4), v: new V3(), g: 0, y: -99, c: HUE.brew, dim: .4, size: .55, t: .3 });
      if (any() < 40*dt) fling(goo, 1, any() < .3 ? HUE.pearl : HUE.tea, 1.5, 3, { p: o.position.toArray(), y: s.y+.08, size: .13, t: .7 });
      o.userData.last = o.position.clone();
    } else {
      const z = o.userData.z = (o.userData.z ?? .1) + (1-(o.userData.z ?? .1))*Math.min(1, 9*dt), u = (now*.8+s.x) % 1; o.scale.setScalar(Math.max(.01, z*Math.min(1, s.life)));
      flat(wave, vC.set(s.x, s.y+.1, s.z), .8+u*1.1, HUE.mango, (1-u)*1.4*Math.min(1, s.life));
      if (any() < 5*dt) fling(goo, 1, HUE.pulp, .7, 3.2, { p: [s.x, s.y+.15, s.z], y: s.y+.08, size: .11, t: .6 });
    }
  }
  const place = o => o.on ? vC.copy(o.p).add(o.on.position) : vC.copy(o.p), move = o => { o.v.y -= o.g*dt; o.p.addScaledVector(o.v, dt); if (o.p.y > o.y) return; o.p.y = o.y; if (o.v.y < 0) o.v.y *= -.4; };
  glow.run(dt, (o, l) => { move(o); face(glow, place(o), o.size*(.4+.6*l), o.c, Math.min(1, l*1.6)*(o.dim ?? 1)); });
  wave.run(dt, (o, l) => { const z = o.size*(1-l*l*.85); (o.flat ? flat : face)(wave, place(o), z, o.c, l); });
  star.run(dt, (o, l) => { move(o); turned(star, place(o), o.size, o.c, Math.min(1, l*3), o.spin+now*7); });
  goo.run(dt, (o, l) => {
    if (!o.down) { o.v.y -= o.g*dt; o.p.addScaledVector(o.v, dt); if (o.p.y <= o.y) { o.p.y = o.y; if (o.on) o.p.add(o.on.position); o.on = null; o.down = 1; } }
    (o.down ? flat : face)(goo, place(o), o.size*(o.down ? 1.5 : 1), o.c, Math.min(1, l*3));
  });
}

const KARTS = RACERS.map(r => { const g = M['kart_'+r.id]; return { g, bones: rig(g, r.id) }; });      // 每位車手一台,換場重複使用
const blobGeo = new THREE.PlaneGeometry(2.5, 3.5).rotateX(-Math.PI/2), blobMat = new THREE.MeshBasicMaterial({ color: 0x05020f, transparent: true, opacity: .62, depthWrite: false, map: canvasTex(64, 64, c => { c.filter = 'blur(7px)'; c.fillStyle = '#fff'; c.beginPath(); c.roundRect(14, 13, 36, 38, 9); c.fill(); }), polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
const trash = [];                                      // 頒獎台專用的貼圖和模型,離開時釋放
function newRace() {
  clearTimeout(endTimer); endTimer = 0; for (const x of trash.splice(0)) x.dispose();
  if (dyn) scene.remove(dyn);
  dyn = new THREE.Group(); scene.add(dyn); sparks.length = 0; sparkPool.length = 0; itemPressed = false;
  for (const q of [smoke, fire, skid, glow, wave, goo, star]) q.live.length = 0;
  R = createRace(W.level, W.track, chosen); me = R.karts.find(k => k.player); camH = me.h; msgT = 0;
  views = R.karts.map(k => {
    const { g: body, bones } = KARTS[k.racer], o = new THREE.Group(), blob = new THREE.Mesh(blobGeo, blobMat); body.rotation.set(0, 0, 0); body.position.y = 0; blob.position.y = .03; blob.renderOrder = -1; o.add(body, blob);
    const lid = M.lid.clone(); lid.position.y = 2.9; const dome = DOMES[k.id]; dome.visible = false; o.add(lid, dome); dyn.add(o);
    const fx = FX[k.racer]; fx.glow = fx.burst = 0; body.add(fx.flame); o.add(fx.ring); dyn.add(fx.trail);
    return { o, body, bones, blob, act: 0, lid, dome, shield: 0, pop: 0, fx, yaw: 0, wheels: body.children.filter(c => c.name.startsWith('wheel_')) };
  });
  boxViews = R.boxes.map(b => {                        // 道具箱:竹籠燈
    const o = M.itembox.clone(), c = M.chili.clone();
    c.scale.setScalar(.95); c.position.set(0, .22, -.2); o.add(c); o.position.set(b.x, b.y+1.3, b.z); dyn.add(o); return o;
  });
  shotViews = new Map(); podium = null; W.world.userData.sign.visible = true;
}

// ---------- 盃賽 ----------
let cupMode = false, cup = null, podium = null;        // cup: { i 第幾站, table };podium: 頒獎時的動畫
const cupLevel = i => LEVELS.findIndex(l => l.id === CUP[i]);
const podiumTex = (i, H) => canvasTex(512, Math.round(512*(H+.4)/4.2), c => {   // 棚布垂邊 + 燈籠號碼;台子下緣 .4 埋在地裡
  const h = 512*H/4.2, y = h*.56, R = h*.36; c.fillStyle = MEDAL[i]; c.fillRect(0, 0, 512, 512);
  c.fillStyle = '#00000018'; for (let x = 0; x < 512; x += 64) c.fillRect(x, 0, 3, 512);
  for (let k = 0; k < 16; k++) { c.fillStyle = k % 2 ? '#fff6e8' : '#e8402f'; c.fillRect(k*32, 0, 32, 14); c.beginPath(); c.arc(k*32+16, 14, 16, 0, TAU); c.fill(); }
  const q = c.createRadialGradient(256, y, 0, 256, y, R*1.2); q.addColorStop(0, '#ff8a3c'); q.addColorStop(.7, '#e0341f'); q.addColorStop(1, '#a81d10'); c.fillStyle = q; c.beginPath(); c.ellipse(256, y, R*1.15, R, 0, 0, TAU); c.fill();
  c.fillStyle = '#ffe09a'; for (const e of [-1, 1]) c.fillRect(256-R*.5, y+e*R-R*.09, R, R*.18);
  c.fillStyle = '#fff3cf'; c.font = `900 ${R*1.45}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(i+1, 256, y+R*.06);
});
function showPodium() {
  const order = cupOrder(cup.table), mine = order.findIndex(r => r.racer === chosen);
  setLevel(cupLevel(0)); newRace();                    // 回到燈籠海島、起跑線前頒獎
  W.world.userData.sign.visible = false;               // 直式畫面鏡頭退得遠,招牌會擋在標題後面
  const spot = N-12, g = W.track.at(spot), f = [Math.sin(g.h), Math.cos(g.h)], put = (lat, fwd) => [g.x+f[1]*lat+f[0]*fwd, g.z-f[0]*lat+f[1]*fwd];
  order.forEach((r, i) => {
    const k = R.karts.find(k => k.racer === r.racer), H = [2.4, 1.6, 1, 0][i], [x, z] = put([0, 4.4, -4.4, -8.6][i], i === 3 ? 1.5 : 0);
    Object.assign(k, { x, z, y: g.y+H, h: g.h, idx: spot, place: i+1 });
    if (!H) return;
    const side = new THREE.MeshStandardMaterial({ color: MEDAL[i], roughness: .5 });
    const map = podiumTex(i, H), face = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .4 });   // 正面背光,補一點自發光
    const b = new THREE.Mesh(new THREE.BoxGeometry(4.2, H+.4, 4.6), [side, side, side, side, face, side]);
    b.position.set(x, g.y+H/2-.2, z); b.rotation.y = g.h; b.castShadow = b.receiveShadow = true; dyn.add(b); trash.push(side, map, face, b.geometry);
  });
  const n = 160, bits = new THREE.InstancedMesh(new THREE.PlaneGeometry(.22, .34), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), n), d = new THREE.Object3D(), c = new THREE.Color();
  const seed = Array.from({ length: n }, (_, i) => { bits.setColorAt(i, c.set(['#ff4a2e', '#ffd166', '#35e0c8', '#ff4fa0', '#fff6e8'][i%5])); return [Math.random()*22-13, Math.random()*12, Math.random()*9-3, Math.random()*6]; });
  bits.frustumCulled = false; dyn.add(bits); trash.push(bits, bits.geometry, bits.material);
  const [cx, cz] = put(-1.9, 0);
  podium = now => {
    seed.forEach(([l, y, w, p], i) => { const [x, z] = put(l+Math.sin(now+p)*.6, w); d.position.set(x, g.y+12-(now*1.8+y)%12, z); d.rotation.set(now*2+p, now*1.3+p, p); d.updateMatrix(); bits.setMatrixAt(i, d.matrix); });
    bits.instanceMatrix.needsUpdate = true;
    const low = innerHeight < 560, D = Math.max(low ? 20 : 15, 9.5/(.466*camera.aspect)), a = Math.sin(now*.3)*2.5, [x, z] = put(-1.9+a, D);
    camera.position.set(x, g.y+3.4+Math.min(1.8, D*.12), z); camera.lookAt(cx, g.y+(low ? .7 : 2.1), cz);   // 橫放手機:退遠、抬高,不被成績卡擋住
  };
  showResults(mine === 0 ? '盃賽冠軍！' : `盃賽第 ${mine+1} 名`, '夜市盃　四站總積分', order.map(r => [r.racer, `${r.pts} 分`]));
  elEnd.classList.add('podium'); $('again').textContent = '回選單'; $('quit').hidden = true; cup = null; $('again').focus(); playMusic(PODIUM_MUSIC);
}
function spark(k, side, mat, up, size, follow) {   // follow:跟著車速往前帶的比例
  let m = sparkPool.pop();
  if (!m) { m = new THREE.Mesh(sparkGeo, mat); dyn.add(m); }
  else { m.material = mat; m.visible = true; }
  const s = Math.sin(k.h), c = Math.cos(k.h);
  m.position.set(k.x - s*1.1 + c*side*.8, k.y+.2, k.z - c*1.1 - s*side*.8);
  m.userData.size = size; m.userData.life = .35; m.userData.vx = (Math.random()-.5)*5 - s*(3-k.v*follow); m.userData.vy = Math.random()*up+1; m.userData.vz = (Math.random()-.5)*5 - c*(3-k.v*follow);
  sparks.push(m);
}
const elMsg = $('msg');
const say = (t, d = 1) => { elMsg.replaceChildren(html('span', t > 0 ? 'lan' : '', t)); msgT = d; };   // 倒數數字放進燈籠
const fmt = t => `${Math.floor(t/60)}:${(t%60).toFixed(2).padStart(5, '0')}`;
let shownLap = 1, count = 0;

const jolt = a => { if (!CALM) shake = Math.max(shake, a); };                            // 鏡頭震動,系統設為減少動態時不做
function tick() {
  const input = { gas: touch || on('ArrowUp','KeyW'), brake: on('ArrowDown','KeyS'), steer: on('ArrowLeft','KeyA') - on('ArrowRight','KeyD') || touchSteer || (touch ? tiltVal : 0), drift: !!on('Space'), item: itemPressed };
  itemPressed = false; const ready = me.start;
  const c = Math.ceil(-R.t); if (R.t < 0 && c !== count && c <= 3 && c > 0) { count = c; say(c); sound('count'); }
  step(R, input, DT);
  if (me.start !== ready && R.t < 0) sound(me.start > 0 ? 'charge' : 'stall', me.start);          // 倒數時按了甩尾:馬上聽得出成功還是熄火
  danger = me.finish === null && !me.shield ? threat(R, me) : Infinity;          // 越近響得越急
  if ((warnT -= DT) <= 0 && danger < 30) { sound('warn'); warnT = .12+danger*.012; }
  wrongT = R.t > 0 && me.finish === null && wrongWay(R, me) ? wrongT+DT : 0;      // 反方向滿 0.7 秒才提醒,甩過頭馬上拉回來不算
  if (wrongT > .7 && (wrongT-.7) % 1.2 < DT) sound('warn');
  for (const [e, k, it, other] of R.events) {
    if (e === 'wall' || e === 'bump') { if (k === me || other === me) { const f = Math.min(1, it/16); sound(e, 0, .35+.65*f); jolt(.15+.4*f); } continue; }
    if (e === 'go') { say('衝！'); sound('go'); }
    if (e === 'rocket') ignite(k, it === 2 ? BOOST.big : BOOST.small); if (e === 'slip') ignite(k, BOOST.slip);
    if (e === 'pad') ignite(k, BOOST.pad); if (e === 'turbo') ignite(k, FX[k.racer].tier === 2 ? BOOST.big : BOOST.small); if (e === 'use' && it === 'chili') ignite(k, BOOST.chili);
    if (e === 'use') { useFx(k, it); views[R.karts.indexOf(k)].act = 1; } if (e === 'box' || e === 'hit') useFx(k, e);
    if (k !== me) { if (e === 'use' || e === 'hit' || e === 'block') sound(e === 'use' ? it : e, 0, .4*near(k)); continue; }
    if (e === 'rocket') { sound('turbo', it === 2); say(it === 2 ? '完美起跑！' : '起跑加速！', 1.2); jolt(.25); }
    if (e === 'stall') say('熄火了！', 1.2);
    if (e === 'lesson') { sound('lap'); say(it === LESSONS.length ? '練習完成！' : '學會了！', 1.2); }
    if (e === 'slip') { sound('turbo'); say('尾流加速！', .7); jolt(.25); }
    if (e === 'box') sound('box');
    if (e === 'use') sound(it);
    if (e === 'pad') sound('pad'); if (e === 'turbo') sound('turbo', FX[k.racer].tier === 2);
    if (e === 'hit') jolt(.8); if (e === 'wet' || e === 'block') jolt(.4); if (e === 'pad' || e === 'turbo' || e === 'use' && it === 'chili') jolt(.25);
    if (e === 'hit') { sound('hit'); say('打滑！', .8); }
    if (e === 'wet') { sound('wet'); say('泡水了！', .8); }
    if (e === 'block') { sound('block'); say('擋住！', .8); }
    if (e === 'finish') { sound('finish'); say('完賽！', 2); clearTimeout(endTimer); endTimer = setTimeout(results, 2200); }
  }
  const l = lapOf(me); if (l > shownLap && !W.level.practice) { shownLap = l; if (l === LAPS && musicSrc) musicSrc.playbackRate.setTargetAtTime(1.08, ac.currentTime, .25); say(l === LAPS ? '最後一圈！' : `第 ${l} 圈`, 1.4); sound(l === LAPS ? 'last' : 'lap'); }
  for (const k of R.karts) {
    if (k.drift) FX[k.racer].tier = driftTier(k.charge);
    if (k.boost) spark(k, Math.random() < .5 ? .45 : -.45, FX[k.racer].ember, 2.5, .55, .55);
  }
  for (let i = sparks.length; i--;) {
    const s = sparks[i], u = s.userData; u.life -= DT; u.vy -= 12*DT;
    s.position.x += u.vx*DT; s.position.y += u.vy*DT; s.position.z += u.vz*DT; s.scale.setScalar(u.life*3*u.size);
    if (u.life <= 0) { s.visible = false; sparkPool.push(s); sparks.splice(i, 1); }
  }
  if (msgT > 0 && (msgT -= DT) <= 0) elMsg.textContent = '';
}

function draw(dt, now) {
  const { track, level } = W, pts = track.pts, L = level.look;
  for (const f of W.anim) f(now);
  R.karts.forEach((k, i) => {
    const v = views[i], ahead = pts[(k.idx+2)%N].y, behind = pts[(k.idx-2+N)%N].y;
    v.o.position.set(k.x, k.y + .03, k.z); v.o.rotation.set(-Math.atan2(ahead-behind, track.step*4)*Math.cos(wrap(pts[k.idx].h-k.h)), k.h, 0, 'YXZ');
    v.yaw += (k.drift*.42 - v.yaw) * Math.min(1, 9*dt);
    v.body.rotation.y = v.yaw + (k.spin ? k.spin/spinTime(k)*Math.PI*4 : 0);
    v.body.rotation.z = k.steer*.085*Math.min(1, Math.abs(k.v)/20);
    v.body.rotation.x += ((k.boost ? -.045 : 0) - v.body.rotation.x) * Math.min(1, 8*dt);
    v.body.position.y = Math.abs(k.lat) > track.half+.6 && Math.abs(k.v) > 3 ? Math.random()*.1 : 0;
    v.blob.rotation.y = v.body.rotation.y; v.act = Math.max(0, v.act-2.6*dt);
    const place = podium ? k.place : !playing && !elEnd.hidden || k.finish !== null ? k.rank : 0;               // 完賽或頒獎:前三名慶祝,第四名低頭
    pose(v.bones, { v: Math.min(1, Math.abs(k.v)/35), steer: k.steer*Math.min(1, Math.abs(k.v)/8), drift: k.drift, boost: k.boost > 0, spin: k.spin > 0, idle: playing ? 0 : 1, act: Math.min(1, v.act*1.6), cheer: place === 1 ? 1 : 0, wave: place === 2 || place === 3 ? 1 : 0, sad: place === 4 ? 1 : 0 }, now, dt, k.racer);
    v.lid.visible = k.shield > 0; v.lid.rotation.y = now*3; boostFx(k, v.fx, dt, now); if (k === me) driftFx(k, v, dt, now);
    for (const w of v.wheels) { w.rotation.order = 'YXZ'; w.rotation.x += k.v*dt/.32; if (w.name.startsWith('wheel_F')) w.rotation.y = k.steer*.4; }
  });
  R.boxes.forEach((b, i) => { const o = boxViews[i]; o.visible = !b.t; o.rotation.y = now*1.6+i; o.position.y = b.y+1.3+Math.sin(now*2+i)*.15; });
  if (R.shots.length || R.puddles.length || shotViews.size) {
    liveShots.clear();
    for (const s of R.shots) liveShots.add(s);
    for (const p of R.puddles) liveShots.add(p);
    for (const s of liveShots) {
      let o = shotViews.get(s);
      if (!o) { o = M['owner' in s ? 'pearl' : 'puddle'].clone(); dyn.add(o); shotViews.set(s, o); }
      o.position.set(s.x, s.y + ('owner' in s ? .6 : .06), s.z); if ('owner' in s) { o.rotation.order = 'YXZ'; o.rotation.y = s.h; o.rotation.x += 14*dt; }
    }
    for (const [s, o] of shotViews) if (!liveShots.has(s)) { if (s.life === 0) splash(s, 'owner' in s); dyn.remove(o); shotViews.delete(s); }
  }

  itemFx(dt, now);
  const rush = playing && !CALM ? me.boost ? .5 : me.tow/TOW.need*.35 : 0; lines.material.opacity += (rush - lines.material.opacity) * Math.min(1, 7*dt); lines.visible = lines.material.opacity > .01; lines.position.z = now*46 % 12;

  let nextFov = 50;
  if (playing) {
    camH = wrap(camH + wrap(me.h - camH) * Math.min(1, 5.5*dt));
    camera.position.set(me.x - Math.sin(camH)*7.6, me.y+3.9, me.z - Math.cos(camH)*7.6);
    camera.lookAt(me.x + Math.sin(camH)*5, me.y+1.4, me.z + Math.cos(camH)*5);
    if (shake > .01) { camera.translateX(Math.sin(now*61)*shake*.16); camera.translateY(Math.sin(now*47+1)*shake*.2); camera.rotateZ(Math.sin(now*39)*shake*.012); shake *= Math.exp(-7*dt); }
    nextFov = camera.fov + ((me.boost ? 78 : 64) + (camera.aspect < 1 ? 16 : 0) - camera.fov) * Math.min(1, 5*dt);
  } else if (podium) podium(now);
  else {                                               // 選單:繞著選中的車轉
    const a = now*.35; camera.position.set(me.x+Math.sin(a)*6.5, me.y+2.6, me.z+Math.cos(a)*6.5); camera.lookAt(me.x, me.y+.6, me.z);
  }
  if (Math.abs(nextFov - camera.fov) > 1e-4) { camera.fov = nextFov; camera.updateProjectionMatrix(); }
  const f = fogAt(level, me.idx);
  scene.fog.near += (L.near + (8-L.near)*f - scene.fog.near) * Math.min(1, 3*dt); scene.fog.far += (L.far + (62-L.far)*f - scene.fog.far) * Math.min(1, 3*dt);
  W.sky.material.opacity += (1-f - W.sky.material.opacity) * Math.min(1, 3*dt);
  sun.position.set(me.x+L.sunPos[0], me.y+L.sunPos[1], me.z+L.sunPos[2]); sun.target.position.set(me.x, me.y, me.z);
}

const elLapN = $('lapN'), elTime = $('time'), elRankN = $('rankN'), elRankOf = $('rankOf'), elSpdN = $('spdN'), elItem = $('item'), elWind = $('wind'), elWarn = $('warn'), elPause = $('pause');
// 練習場的提示:鍵盤 / 觸控兩種說法
const TIPS = {
  steer: ['按 ← → 左右各轉幾下，試試手感', '左右各轉幾下，試試手感'],
  drift: ['轉彎時按住空白鍵甩尾，火花變色後放開', '轉彎時按住「甩尾」，火花變色後放開'],
  box: ['開過去撞竹籠燈，拿一個道具', '開過去撞竹籠燈，拿一個道具'],
  item: ['按 E 使用道具', '按「道具」使用道具'],
  pad: ['壓過路中央的發光箭頭加速', '壓過路中央的發光箭頭加速'],
  end: ['全部學會了！可以繼續跑，或按 Esc 回選單', '全部學會了！可以繼續跑，或按 ⏸ 回選單'],
};
const elTip = $('tip'); let lastTip = '';
const elHud = $('hud'), elMenu = $('menu'), elEnd = $('end'), mapCtx = $('map').getContext('2d'); mapCtx.scale(2, 2);
let lastLap = -1, lastRank = -1, lastSpd = -1, lastItem, lastTime = '', lastWind = '', lastWarn = '';
function hud() {
  const solo = W.level.practice, all = solo ? LESSONS.length : LAPS, l = solo ? Math.min(R.lesson+1, all) : lapOf(me), lit = solo ? R.lesson : l, spd = Math.round(Math.abs(me.v)*3.2), tm = fmt(Math.max(0, me.finish ?? R.t));
  if (lit !== lastLap) { lastLap = lit; elLapN.textContent = solo ? `練習 ${l} / ${all}` : `第 ${l} / ${all} 圈`; $('pips').replaceChildren(...Array.from({ length: all }, (_, i) => html('i', i < lit ? 'on' : ''))); elRankN.parentNode.hidden = !!solo; }
  const wrong = wrongT > .7, tip = solo && !wrong ? TIPS[LESSONS[R.lesson]?.id ?? 'end'][+touch] : ''; if (tip !== lastTip) { lastTip = tip; elTip.textContent = tip; elTip.hidden = !tip; }
  if (tm !== lastTime) { lastTime = tm; elTime.textContent = tm; }
  if (me.rank !== lastRank) { lastRank = me.rank; elRankN.replaceChildren(html('i', '', me.rank)); elRankN.style.setProperty('--m', MEDAL[me.rank-1]); elRankOf.textContent = ` / ${R.karts.length}`; }
  if (spd !== lastSpd) { lastSpd = spd; elSpdN.textContent = spd; elSpdN.parentNode.style.setProperty('--v', Math.min(1, spd/150)); }   // 加速時極速約 150
  if (me.item !== lastItem) { lastItem = me.item; elItem.replaceChildren(...(me.item ? [icon(me.item), html('b', '', ITEM_LABEL[me.item]), html('kbd', '', 'E')] : [])); elHud.classList.toggle('has', !!me.item); elItem.setAttribute('aria-label', ITEM_LABEL[me.item] ?? ''); }
  elHud.classList.toggle('boost', me.boost > 0);
  const wn = wrong ? '↩ 方向相反！請掉頭' : danger < 30 ? me.item === 'lid' ? '⚠ 珍珠彈！快開鍋蓋' : '⚠ 珍珠彈來襲' : ''; if (wn !== lastWarn) { lastWarn = wn; elWarn.textContent = wn; elWarn.hidden = !wn; }
  const wz = windZone(W.level, me.idx) || windZone(W.level, (me.idx+12) % N);     // 進風區前就先提示方向
  let wv = null; if (W.level.waves) for (const f of [0, 14, 28]) if ((wv = waveAt(W.level, (me.idx+f) % N, R.t))?.warn) break; else wv = null;
  elWind.hidden = !wz && !wv; elWind.classList.toggle('wave', !!wv);
  const wt = wv ? (wv.side > 0 ? '海浪！靠右 ▶▶' : '◀◀ 靠左！海浪') : wz ? (wz > 0 ? '◀◀ 側風' : '側風 ▶▶') : '';
  if (wt !== lastWind) { lastWind = wt; elWind.textContent = wt; }
  if (wv) elWind.style.opacity = 1;
  else if (wz) elWind.style.opacity = .45+.55*Math.abs(windAt(W.level, me.idx, R.t));
  mapCtx.clearRect(0, 0, 190, 190); mapCtx.drawImage(W.map.bg, 0, 0, 190, 190);
  for (const z of W.map.zones) { const hot = z.hot(R.t); if (hot) { mapCtx.globalAlpha = hot; mapCtx.lineWidth = 6; mapCtx.strokeStyle = z.on; mapCtx.stroke(z.path); mapCtx.globalAlpha = 1; } }
  mapCtx.lineWidth = 2; mapCtx.strokeStyle = '#1b1440';
  for (const k of R.karts) if (k !== me) { mapCtx.beginPath(); mapCtx.arc(W.map.x(k.x), W.map.z(k.z), 5.5, 0, TAU); mapCtx.fillStyle = CARD[RACERS[k.racer].id]; mapCtx.fill(); mapCtx.stroke(); }
  mapCtx.save(); mapCtx.translate(W.map.x(me.x), W.map.z(me.z)); mapCtx.rotate(-me.h);                                // 自己:指向車頭方向的箭頭
  mapCtx.beginPath(); mapCtx.moveTo(0, -11); mapCtx.lineTo(8, 8); mapCtx.lineTo(0, 4); mapCtx.lineTo(-8, 8); mapCtx.closePath(); mapCtx.fillStyle = '#ff4a2e'; mapCtx.strokeStyle = '#fff6e8'; mapCtx.fill(); mapCtx.stroke(); mapCtx.restore();
  sfx?.drive(me.v, me.boost > 0, me.drift && !me.spin);
  const A = W.level.air; let surge = 0; for (const f of [-15, 0, 15, 30]) surge = Math.max(surge, waveAt(W.level, (me.idx+f+N) % N, R.t)?.reach ?? 0);
  sfx?.ambience(A.wind + Math.abs(windAt(W.level, me.idx, R.t))*.8 + me.tow/TOW.need*.6, A.rain ?? 0, (A.sea ?? 0) + surge*.9);
}

// 完賽、盃賽積分、頒獎共用:燈籠標題 + 成績卡。rows = [車手編號, 成績, 這站得分?],依名次排列
const MEDAL = ['#ffc93c', '#c9d3e6', '#d9894f', '#9a86cf'];
function showResults(title, sub, rows) {
  $('endT').setAttribute('aria-label', title); $('endT').replaceChildren(...[...title.replace(/\s/g, '')].map(c => html('span', '', c))); $('sub').textContent = sub;
  $('res').replaceChildren(...rows.map(([racer, value, plus], i) => {
    const r = RACERS[racer], [who, car] = r.name.split('・'), li = html('li', racer === chosen ? 'me' : ''), n = html('b', '', who), v = html('span', 'v', value);
    li.style.cssText = `--c:${CARD[r.id]};--m:${MEDAL[i]};--i:${i}`;
    if (racer === chosen) n.append(html('i', '', '你')); n.append(html('small', '', car)); if (plus) v.append(html('small', '', plus));
    li.append(html('span', 'no', i+1), Object.assign(new Image(), { src: SHOT[r.id], alt: '' }), n, v); return li;
  }));
}
// 最佳紀錄只存在這台裝置:每關完賽秒數、盃賽最高分 cup、奪冠次數 wins
let best = {}; try { const b = JSON.parse(localStorage.nmdBest); for (const k in b) if (b[k] > 0) best[k] = b[k]; } catch {}
function badge(id, pre, text, post = '') { const c = id === 'cup' ? $('cup') : $('c_'+id); let b = c.querySelector('.best'); if (!b) c.append(b = html('i', 'best')); b.replaceChildren(html('s', '', pre), text, html('s', '', post)); }   // 窄畫面只留中間的數字
function showBest() { for (const l of LEVELS) if (best[l.id]) badge(l.id, '最佳 ', fmt(best[l.id])); if (best.cup) badge('cup', '最高 ', `${best.cup} 分`, best.wins ? `・冠軍 ${best.wins} 次` : ''); }
function record(id, v, better) { if (best[id] && !better(v, best[id])) return false; best[id] = v; return true; }
function saveBest() { try { localStorage.nmdBest = JSON.stringify(best); } catch {} showBest(); }

// 暫停:Esc 或 ⏸。完賽後的滑行不能暫停
function pause(on) {
  if (!playing || on === paused || on && me.finish !== null) return;
  paused = on; elPause.hidden = !on; keys.clear(); touchSteer = 0; musicGain?.gain.setTargetAtTime(on ? .15 : .5, ac.currentTime, .08);
  if (on) { sfx?.stop(); $('pRetry').hidden = !!cup; $('pQuit').textContent = cup ? '退出盃賽' : '回選單'; $('pGo').focus(); } else document.activeElement?.blur();
}
function results() {
  if (!playing) return;
  const fresh = record(W.level.id, me.finish, (a, b) => a < b), mark = `　${fresh ? '🎉 新紀錄' : '最佳'} ${fmt(best[W.level.id])}`;
  playing = false; stopMusic(); sfx?.stop(); keys.clear(); touchSteer = 0; elHud.hidden = true; elEnd.hidden = false;
  if (cup) {
    scoreCup(cup.table, R.karts); const last = cup.i === CUP.length-1;
    if (last) { record('cup', cup.table[chosen].pts, (a, b) => a > b); if (cupOrder(cup.table)[0].racer === chosen) best.wins = (best.wins ?? 0)+1; }
    showResults(`第 ${me.rank} 名`, `夜市盃第 ${cup.i+1} 站・${W.level.name}${mark}　目前總積分`, cupOrder(cup.table).map(r => [r.racer, `共 ${r.pts} 分`, `+${POINTS[r.ranks.at(-1)-1]}`]));
    $('again').textContent = last ? '看頒獎' : `下一站：${LEVELS[cupLevel(cup.i+1)].name}`; $('quit').hidden = last;
  } else showResults(me.rank === 1 ? '冠軍！' : `第 ${me.rank} 名`, W.level.name+mark, [...R.karts].sort((a, b) => a.rank-b.rank).map(k => [k.racer, k.finish ? fmt(k.finish) : '尚未完賽']));
  saveBest(); $('again').focus();
}
function start() { tiltAsk(); pause(false); elMsg.textContent = ''; if (cupMode && !cup) { cup = { i: 0, table: newCup() }; setLevel(cupLevel(0)); } audioOn(); newRace(); shownLap = 1; count = 0; acc = 0; lastLap = lastRank = lastSpd = -1; lastItem = undefined; lastTime = lastWind = lastWarn = ''; elWarn.hidden = true; shake = wrongT = 0; danger = Infinity; keys.clear(); playing = true; playMusic(W.level.music); elMenu.hidden = elEnd.hidden = true; elHud.hidden = false; document.activeElement?.blur(); }

const html = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? '', textContent: text ?? '' });
const card = (id, art, name, ...rest) => { const b = document.createElement('button'), n = html('b', '', name); b.id = 'c_'+id; b.style.setProperty('--c', CARD[id]); b.append(art, n, ...rest); return b; };
const drawing = inner => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 54 50" aria-hidden="true">${inner}</svg>`; return t.content.firstChild; };
RACERS.forEach((r, i) => {
  const bars = html('span', 'bars'); bars.setAttribute('aria-hidden', true);
  for (const [k, t] of [['top', '極速'], ['acc', '加速'], ['turn', '過彎']]) {   // 四台車之間的相對高低,最低 35%
    const all = RACERS.map(q => q[k]), lo = Math.min(...all), bar = html('i'); bar.style.setProperty('--v', `${35+65*(r[k]-lo)/(Math.max(...all)-lo)}%`); bars.append(t, bar);
  }
  const [who, car] = r.name.split('・'), b = card(r.id, Object.assign(new Image(), { src: SHOT[r.id], alt: '' }), who, html('small', 'car', car), bars);
  b.children[1].append(html('small', '', r.tag));
  b.onclick = () => { chosen = i; $('skill').textContent = `${who}・${r.skill}`; [...$('pick').children].forEach((x, j) => x.setAttribute('aria-pressed', j === i)); newRace(); };
  $('pick').append(b);
});
LEVELS.forEach((l, i) => {                             // 路線圖,方向與比賽小地圖相同
  const P = buildTrack(l.ctrl, l.half).pts.filter((_, j) => j % 8 === 0), xs = P.map(p => -p.x), zs = P.map(p => -p.z), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs)-x0, h = Math.max(...zs)-z0, k = Math.min(48/w, 44/h);
  const q = xs.map((x, j) => [27+(x-x0-w/2)*k, 25+(zs[j]-z0-h/2)*k].map(v => v.toFixed(1))), d = `d="M${q.join('L')}Z"`;
  const b = card(l.id, drawing(`<path ${d} stroke="#120b30" stroke-width="7"/><path ${d} stroke="#fff6e8" stroke-width="3.4"/><circle cx="${q[0][0]}" cy="${q[0][1]}" r="4" fill="#ff4a2e" stroke="#fff6e8" stroke-width="1.5"/>`), l.name, html('small', '', l.tag));
  b.onclick = () => { [...$('levels').children].forEach((x, j) => x.setAttribute('aria-pressed', j === i)); cupMode = false; $('start').textContent = l.practice ? '開始練習' : '開賽'; setLevel(i); newRace(); };
  $('levels').append(b);
});
{
  const b = card('cup', drawing('<path d="M15 9H6c0 10 4 15 11 16M39 9h9c0 10-4 15-11 16" stroke="#ffd166" stroke-width="3.5"/><path d="M14 5h26c0 17-4 25-13 27C18 30 14 22 14 5Z" fill="#ffd166"/><path d="M19 9c0 8 1 13 4 16" stroke="#fff3cf" stroke-width="2.5"/><path d="M27 32v8M18 44h18" stroke="#e0a63a" stroke-width="5"/>'), '夜市盃', html('small', '', '四關連賽・積分')); b.id = 'cup'; b.setAttribute('aria-pressed', false);
  b.onclick = () => { [...$('levels').children].forEach(x => x.setAttribute('aria-pressed', x === b)); cupMode = true; $('start').textContent = '開始盃賽'; setLevel(cupLevel(0)); newRace(); };
  $('levels').append(b);
}
setLevel(0); $('levels').children[0].setAttribute('aria-pressed', true);
$('pick').children[0].click();
$('start').textContent = '開賽'; $('start').disabled = false; $('start').onclick = start;
function toMenu() { pause(false); playing = false; sfx?.stop(); elHud.hidden = true; cup = null; elEnd.hidden = true; elEnd.classList.remove('podium'); $('again').textContent = '再來一場'; $('quit').hidden = true; elMenu.hidden = false; if (cupMode) setLevel(cupLevel(0)); newRace(); playMusic(MENU_MUSIC); }
$('again').onclick = () => {
  if (!cup) return toMenu();
  if (cup.i === CUP.length-1) return showPodium();
  setLevel(cupLevel(++cup.i)); start();
};
$('quit').onclick = $('pQuit').onclick = toMenu; $('pGo').onclick = () => pause(false); $('pRetry').onclick = start; showBest();
// 瀏覽器規定要先有操作才能出聲:第一次點按或按鍵時開始選單音樂
for (const t of ['click', 'keydown']) addEventListener(t, () => { if (ac || elMenu.hidden) return; audioOn(); playMusic(MENU_MUSIC); });
addEventListener('click', e => { if (e.target.closest?.('#menu button, #end button, #pause button, #update button')) sound('ui'); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); if (ac) document.hidden ? ac.suspend() : ac.resume(); });   // 切到別的分頁就安靜

let last = performance.now(), clock = 0;
const FRAME = 1000/60; let due = 0;                    // 預設 60 fps:更新率更高的螢幕跳過多的格
renderer.setAnimationLoop(now => {
  if (now < due-2) return; due = Math.min(Math.max(due+FRAME, now), now+FRAME);
  const dt = paused ? 0 : Math.min(.1, (now-last)/1000); last = now; clock += dt;
  if (playing) for (acc += dt; acc >= DT; acc -= DT) tick();
  draw(dt, clock); if (playing && !paused) hud();
  renderer.render(scene, camera);
});
if (location.hostname === 'localhost') window.dbg = { get sfx() { return sfx; }, get music() { return { ac, master, src: musicSrc, gain: musicGain, buf: musicSrc?.buffer }; }, get R() { return R; }, get me() { return me; }, get paused() { return paused; }, get shake() { return shake; }, get views() { return views; }, results, showPodium, toMenu, renderer, keys, tick, draw, hud, camera, scene };
