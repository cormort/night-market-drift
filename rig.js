// 車手的骨架:模型裡車手和車是同一個網格,載入後依位置和材質算權重,不必重新匯出模型
import * as THREE from 'three';
const clamp = x => Math.max(0, Math.min(1, x)), ss = (a, b, x) => { const t = clamp((x-a)/(b-a)); return t*t*(3-2*t); };
// 骨頭:[名稱, 上層, 轉軸位置];車頭朝 +z
const BONES = [['root', -1, [0, 0, 0]], ['torso', 0, [0, .72, -.26]], ['head', 1, [0, 1.32, -.18]], ['armL', 1, [.27, 1.16, -.2]], ['armR', 1, [-.27, 1.16, -.2]], ['scarf', 1, [.16, 1.28, -.44]], ['tail', 1, [0, .9, -.52]]];
const BODY = /^(fur_|skin_|scale|claw)/, OWN = /^(fur_|skin_|scale|claw|iris|shine|nose|eye|beak|g_band|blue)/, SHARED = /^(white|black|gold|glass|steel)$/;   // 車體也有用到 SHARED,只取頭部範圍
const TAIL = { cat: /^fur_/, pangolin: /^(skin_|scale)/, magpie: /^(blue|white|black)/ };
const S = new THREE.Vector3(.27, 1.16, -.2), ELBOW = new THREE.Vector3(.39, 1.02, .02), HAND = new THREE.Vector3(.2, 1.02, .19), upper = new THREE.Line3(S, ELBOW), fore = new THREE.Line3(ELBOW, HAND), q = new THREE.Vector3(), near = new THREE.Vector3();

export function weights(id, mat, x, y, z) {            // → [骨頭編號 ×4, 權重 ×4]
  const scarf = /^scarf/.test(mat) && y > 1.15, tail = z < -.52 && y > .75 && TAIL[id]?.test(mat), feather = id === 'magpie' && SHARED.test(mat) && y > .85 && z < -.05;
  if (!(OWN.test(mat) || scarf || tail || feather || SHARED.test(mat) && y > 1.42 && z > -.62)) return [0, 0, 0, 0, 1, 0, 0, 0];
  const body = ss(.75, 1.15, y); let head = scarf ? 0 : ss(1.24, 1.42, y)*ss(-.64, -.56, z), extra = 0, e = 0;
  if (scarf) { extra = 5; e = ss(-.44, -.8, z); }
  else if (tail) { extra = 6; e = ss(id === 'pangolin' ? -.58 : -.52, -.95, z)*(1-head); }
  else if (BODY.test(mat)) {
    q.set(Math.abs(x), y, z); const t = upper.closestPointToPointParameter(q, true), a = upper.at(t, near).distanceTo(q), b = fore.closestPointToPoint(q, true, near).distanceTo(q);
    extra = x > 0 ? 3 : 4; e = (b < a ? 1 : ss(.2, .85, t)) * ss(.24, .17, Math.min(a, b)) * (1-head);
  }
  const up = Math.max(body, e); return [0, 1, 2, extra, 1-up, up*(1-head)*(1-e), up*head, up*(1-head)*e];
}

const mats = new Map();
export function rig(kart, id) {                        // 直接改造 kart,回傳各骨頭
  kart.updateMatrixWorld(true);
  const bones = BONES.map(([name, up, p]) => { const b = new THREE.Bone(), o = up < 0 ? [0, 0, 0] : BONES[up][2]; b.name = name; b.rotation.order = 'ZYX'; b.position.set(p[0]-o[0], p[1]-o[1], p[2]-o[2]); return b; });
  BONES.forEach(([, up], i) => (up < 0 ? kart : bones[up]).add(bones[i])); kart.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const m of [...kart.children]) {
    if (!m.isMesh || m.name.startsWith('wheel_')) continue;
    const P = m.geometry.attributes.position, I = [], V = []; let moving = false;
    for (let i = 0; i < P.count; i++) { const w = weights(id, m.material.name, P.getX(i), P.getY(i), P.getZ(i)); moving ||= w[4] < .999; I.push(...w.slice(0, 4)); V.push(...w.slice(4)); }
    if (!moving) continue;
    const g = m.geometry; g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(V, 4));
    if (!mats.has(m.material)) mats.set(m.material, m.material.clone());                    // 和沒有骨架的網格分開,避免每格切換著色器
    const s = new THREE.SkinnedMesh(g, mats.get(m.material)); s.name = m.name; s.castShadow = m.castShadow;
    s.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 2.4); kart.remove(m); kart.add(s); s.updateMatrixWorld(true); s.bind(skeleton);
  }
  return Object.fromEntries(bones.map(b => [b.name, b]));
}

// 每格擺姿勢。st:{ v 速度 0–1, steer 正=左, drift, boost, spin, cheer 0–1 雙手高舉, wave 0–1 揮手, sad, act 0–1 丟道具, idle }
const soft = (b, x, y, z, k) => { b.rotation.x += (x-b.rotation.x)*k; b.rotation.y += (y-b.rotation.y)*k; b.rotation.z += (z-b.rotation.z)*k; };
export function pose(b, st, now, dt, seed) {
  const k = Math.min(1, 9*dt), t = now+seed*1.7, fast = st.v, buzz = Math.sin(t*31)*.012*fast, sp = st.spin ? 1 : 0;
  const lookY = st.idle*Math.sin(t*.8)*.4 + st.steer*.38 + st.drift*.25, tilt = -(st.steer*.12 + st.drift*.1);
  soft(b.torso, (st.boost ? -.13 : 0) + st.sad*.16 + buzz - st.act*.1, st.drift*.1, tilt + st.cheer*Math.sin(t*7)*.06, k);
  soft(b.head, (st.boost ? -.1 : 0) + st.sad*.42 - st.cheer*.16 + st.idle*Math.sin(t*1.9)*.035 + buzz, sp ? Math.sin(t*15)*.5 : lookY, sp ? Math.sin(t*11)*.38 : tilt*.8 + st.idle*Math.sin(t*.55)*.07 + st.cheer*Math.sin(t*7+1)*.1, sp ? .5 : k);
  const up = Math.max(st.cheer, sp*.75), pump = Math.sin(t*(sp ? 23 : 9))*.16*up, right = Math.max(up, st.wave, st.act), swing = st.wave*Math.sin(t*8)*.3, ka = Math.min(1, 13*dt);
  soft(b.armL, -2.15*up + pump, 0, -.7*up, ka);
  soft(b.armR, -2.15*right + (sp ? -pump : pump), 0, .7*right + swing, ka);
  soft(b.scarf, .16 - fast*.22 + Math.sin(t*(4+fast*16))*(.07+fast*.09), Math.sin(t*(3+fast*11))*(.08+fast*.12) - st.steer*.25, 0, Math.min(1, 25*dt));
  soft(b.tail, Math.sin(t*2.6)*.05 + fast*.07, Math.sin(t*(2.1+st.cheer*7))*(.1+.12*st.cheer) - st.steer*.18 - st.drift*.15, 0, k);
}
