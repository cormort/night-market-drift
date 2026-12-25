// node sim.test.js
import assert from 'node:assert';
import { createRace, step, threat, TOW, RACERS, buildTrack, fogAt, windZone, gust, windAt, waveAt, waveFront, newCup, scoreCup, cupOrder, N, HALF, WALL, LAPS, wrap, lapOf, LESSONS, tiltSteer, wrongWay } from './sim.js';
import { LEVELS, CUP } from './levels.js';
const dt = 1/60, idle = { gas: 0, brake: 0, steer: 0, drift: false, item: false };
let seed = 1; const rnd = () => (seed = seed*16807 % 2147483647) / 2147483647;

for (const level of LEVELS) {
const track = buildTrack(level.ctrl, level.half), { at, wall: WALL, half: HALF } = track;
for (const [a, b] of level.fog) { assert(fogAt(level, (a+b)>>1) === 1 && a > 20 && b < N-20); }
assert(fogAt(level, 0) === 0);
// 賽道:路面不自我重疊、彎道半徑大於半路寬
for (let i = 0; i < N; i++) {
  const r = track.step / Math.abs(wrap(at(i+1).h - at(i).h) || 1e-9);
  assert(r > WALL+2, `${level.id} 彎太急 @${i}: ${r}`);
  for (let j = i+60; j < N && i+N-j > 60; j++)
    assert(Math.hypot(at(i).x-at(j).x, at(i).z-at(j).z) > WALL*2+2, `${level.id} 路段太近 ${i}/${j}`);
}
if (level.practice) continue;                          // 沒有對手,另外測
// 倒數期間不能動;AI 會跑完全程,且不會一直出界
let R = createRace(level, track, 1, rnd), off = 0, n = 0;
for (let i = 0; i < 60*3; i++) step(R, { ...idle, gas: 1 }, dt);
assert(R.karts.every(k => k.v === 0));
const kinds = new Set();
while (R.karts.filter(k => !k.player).some(k => k.finish === null)) {
  step(R, idle, dt); R.events.forEach(e => kinds.add(e[0]));
  R.karts.forEach(k => { assert(Number.isFinite(k.x+k.z+k.v+k.h)); assert(Math.abs(k.lat) <= WALL+1e-6); if (!k.player) { n++; off += Math.abs(k.lat) > HALF+.6; } });
  assert(R.t < 240, 'AI 未完賽');
}
console.log(level.id, track.len.toFixed(0)+'m AI 完賽', R.karts.map(k => k.finish?.toFixed(1)), '出界率', (off/n).toFixed(3), [...kinds].join());
assert(off/n < .08);
assert.equal(R.karts.find(k => k.player).rank, 4);

}

// 倒車過線不能賺圈數
const L0 = LEVELS[0], T0 = buildTrack(L0.ctrl);
let R = createRace(L0, T0, 0, rnd); R.t = 0; const me = R.karts.at(-1);
R.karts.forEach(k => { if (!k.player) { k.x += 9999; k.finish = 1; } });
R.karts = [me];
for (let i = 0; i < 60*15; i++) step(R, { ...idle, brake: 1 }, dt);
assert(me.dist < 0 && lapOf(me) === 1);

// 甩尾集氣 → 放開得到加速;被珍珠打到會打滑、鍋蓋可擋
R = createRace(L0, T0, 0, rnd); R.t = 0; let k = R.karts.at(-1); R.karts = [k]; k.v = 30;
k.charge = 0; k.drift = 1; k.charge = 2;
step(R, { ...idle, gas: 1 }, dt); assert(k.boost > 1);
k.shield = 5; R.puddles.push({ x: k.x+.5, z: k.z, y: 0, life: 9 }); step(R, idle, dt); assert(!k.spin && !k.shield);
R.puddles.push({ x: k.x+.5, z: k.z, y: 0, life: 9 }); step(R, idle, dt); assert(k.spin > 0);

// 衝出路外或太慢時放開甩尾,不能拿到噴射
for (const [lat, v] of [[HALF+2, 30], [0, 11]]) {
  R = createRace(L0, T0, 0, rnd); R.t = 0; const c = R.karts.at(-1), g = T0.at(60, lat); R.karts = [c];
  Object.assign(c, { x: g.x, z: g.z, h: g.h, idx: 60, lat, v, drift: 1, charge: 2 }); step(R, { ...idle, gas: 1 }, dt);
  assert(!c.boost && !c.drift && !R.events.some(e => e[0] === 'turbo'));
}
// 起跑:倒數最後按最好、太早按會熄火、只看第一下、按住不放和沒按都是普通起跑
{
  const go = press => { const Q = createRace(L0, T0, 0, rnd), c = Q.karts.at(-1); Q.karts = [c]; let e = ''; while (Q.t < 1) { step(Q, { ...idle, gas: 1, drift: press.some(p => Q.t > p && Q.t < p+.1) }, dt); for (const q of Q.events) if (q[1] === c && /rocket|stall/.test(q[0])) e = q[0]+q[2]; } return [e, c.dist, c.v]; };
  const none = go([]), good = go([-.8]), best = go([-.3]), bad = go([-1.8]);
  assert.deepEqual([none[0], good[0], best[0], bad[0], go([-1.8, -.3])[0]], ['', 'rocket1', 'rocket2', 'stall-1', 'stall-1']); assert(best[2] > good[2] && good[2] > none[2] && none[2] > bad[2]);
  const Q = createRace(L0, T0, 0, rnd); while (Q.t < 0) step(Q, { ...idle, drift: true }, dt); assert.equal(Q.karts.at(-1).start, null);
}
// 尾流:跟在正後方才有,蓄滿發一次事件;藍鵲比較快、並排沒有
{
  const run = (racer, lat) => { const Q = createRace(L0, T0, racer, rnd), o = Q.karts[0], c = Q.karts.at(-1); Q.karts = [o, c]; Q.t = 1; let t = 0;
    for (; t < 3; t += dt) { const a = T0.at(66), b = T0.at(60, lat); Object.assign(o, a, { idx: 66, lat: 0, v: 30 }); Object.assign(c, b, { idx: 60, lat, v: 30 }); step(Q, { ...idle, gas: 1 }, dt); if (Q.events.some(e => e[0] === 'slip' && e[1] === c)) return t; } return Infinity; };
  const cat = run(1, 0), bird = run(2, 0); assert(Math.abs(cat-TOW.need) < .1 && bird < cat*.6 && run(1, 5) === Infinity);
}
// 車手特長:黑熊撞車退得少、穿山甲打滑短
{
  const Q = createRace(L0, T0, 0, rnd), bear = Q.karts.at(-1), o = Q.karts[0], g = T0.at(60); Q.karts = [o, bear]; Q.t = 1; for (const k of Q.karts) Object.assign(k, g, { idx: 60, lat: 0 }); o.x += g.tz ?? .5; o.x += .5; const x0 = [o.x, bear.x]; step(Q, idle, dt);
  assert(Math.abs(o.x-x0[0]) > Math.abs(bear.x-x0[1])*1.5);
  const spin = r => { const Q = createRace(L0, T0, r, rnd), c = Q.karts.at(-1); Q.karts = [c]; Q.t = 1; Q.puddles.push({ x: c.x, z: c.z, y: 0, life: 9 }); step(Q, idle, dt); return c.spin; }; assert(spin(3) < spin(0)*.7);
  assert(RACERS.every(r => r.skill));
}
// 電腦車手手上沒道具時會對準道具箱
{
  const Q = createRace(L0, T0, 0, rnd), c = Q.karts[0], i = L0.boxes[0]-24; Q.karts = [c]; Q.t = 1; Object.assign(c, T0.at(i, -3.6), { idx: i, lat: -3.6, v: 28, lane: 5, laneT: 9 });
  for (let n = 0; n < 60*3 && !c.item; n++) step(Q, idle, dt); assert(c.item, '電腦車手沒撿到道具');
}
// 撞護欄、撞車會發事件,貼著磨不會每格都響;珍珠彈只警告被追的那台
{
  const Q = createRace(L0, T0, 0, rnd), [c, d] = Q.karts, g = T0.at(60, WALL-.1); Q.karts = [c]; Q.t = 1; let n = 0;
  Object.assign(c, { player: true, x: g.x, z: g.z, h: g.h+.6, idx: 60, lat: WALL-.1, v: 30 });
  for (let i = 0; i < 20; i++) { step(Q, idle, dt); n += Q.events.filter(e => e[0] === 'wall').length; } assert.equal(n, 1);
  Q.karts = [c, d]; d.player = true; const p = T0.at(60); Object.assign(c, { x: p.x, z: p.z, h: p.h, idx: 60, lat: 0, v: 30 }); Object.assign(d, { x: p.x+1, z: p.z, h: p.h, idx: 60, lat: 0, v: 10 });
  step(Q, idle, dt); assert(Q.events.some(e => e[0] === 'bump'));
  const near = T0.at(66), far = T0.at(70), s = T0.at(60), owner = {}; Object.assign(c, near, { idx: 66 }); Object.assign(d, far, { idx: 70 }); Q.shots = [{ ...s, idx: 60, owner }];
  assert(threat(Q, c) < 15 && threat(Q, d) === Infinity); Q.shots[0].owner = c; assert(threat(Q, c) === Infinity && threat(Q, d) < 25);
}

// 初始 lat 應與起跑格位置一致
R = createRace(L0, T0, 0, rnd);
assert.deepEqual(R.karts.map(k => k.lat), [3, -3, 3, -3]);

// 護盾撞上已經在打滑的車不應白白消耗護盾
R = createRace(L0, T0, 0, rnd); R.t = 0;
const [a, b] = R.karts; R.karts = [a, b];
a.x = b.x; a.z = b.z + 1; a.y = b.y; a.v = 20; b.v = 20; a.shield = 5; b.spin = 0.8;
step(R, idle, dt);
assert(a.shield > 4, '撞到打滑中的車不應消耗護盾');

// 側風:只在風區內作用、方向正確、停著不動、陣風有停歇;順手修正就能留在路上
{
  const L = LEVELS.find(l => l.wind), T = buildTrack(L.ctrl, L.half);
  assert.equal(windZone(L, 0), 0); assert(LEVELS[0].wind === undefined && windAt(LEVELS[0], 60, 1) === 0);
  let calm = 0; for (let t = 0; t < 6; t += .1) calm += gust(t) === 0; assert(calm > 15 && calm < 35);
  for (const z of L.wind) {
    assert(z.from > 20 && z.to < N-20);
    const run = (steer, v) => {
      const Q = createRace(L, T, 0, rnd), c = Q.karts.at(-1), i = (z.from+z.to) >> 1, g = T.at(i); Q.karts = [c]; Q.t = 1;
      Object.assign(c, { x: g.x, z: g.z, h: g.h, idx: i, v, lat: 0 });
      for (let n = 0; n < 60; n++) step(Q, { ...idle, gas: v ? 1 : 0, steer: steer(c, T) }, dt); return c.lat;
    };
    const follow = (c, T) => Math.max(-1, Math.min(1, wrap(T.at(c.idx+1).h - c.h)*4));         // 只對齊路向,不修正風
    const hold = (c, T) => { const t = T.at(c.idx+9); return Math.max(-1, Math.min(1, wrap(Math.atan2(t.x-c.x, t.z-c.z) - c.h)*3)); };
    assert(run(follow, 30)*z.dir > 2, `風沒把車推向 ${z.dir}`); assert(Math.abs(run(follow, 0)) < .01); assert(Math.abs(run(hold, 30)) < 2.5);
  }
}

// 海浪:沖上來前必有 2 秒警示、乾的那側不會濕、泡到會變慢並被推離海側、看到警示半秒後才反應也躲得掉
{
  const L = LEVELS.find(l => l.waves), T = buildTrack(L.ctrl, L.half);
  assert.equal(waveAt(L, 0, 1), null); assert.equal(waveAt(LEVELS[0], 30, 1), null);
  for (const z of L.waves) {
    const i = (z.from+z.to) >> 1; let lead = 0, hits = 0, t0 = 0;
    for (let t = 0; t < 30; t += dt) {
      const w = waveAt(L, i, t); if (w.reach > 0) { if (!hits) assert(t < 2 || lead > 1.95, `警示只有 ${lead}`); hits++; lead = 0; } else { hits = 0; lead = w.warn ? lead+dt : 0; }
      assert(waveFront(T, w) > -1);
      if (!t0 && t > 1 && lead > 0 && lead < .02) t0 = t;                                     // 警示剛亮
    }
    const run = (lat, start, steer) => {
      const Q = createRace(L, T, 0, rnd), c = Q.karts.at(-1), j = z.from+9, g = T.at(j, lat); Q.karts = [c]; Q.t = start; let wet = 0, slow = 99;
      Object.assign(c, { x: g.x, z: g.z, h: g.h, idx: j, v: 0, lat });
      for (let n = 0; Q.t < t0+4; n++) {                                                       // 原地繞著同一點:每步拉回起點索引,只看橫向
        step(Q, { ...idle, gas: 0 }, dt); if (steer && Q.t > t0+.5 && c.lat*z.side > -3.4) { const q = T.at(c.idx, c.lat - z.side*7*dt); c.x = q.x; c.z = q.z; }
        wet += !!c.wet; slow = Math.min(slow, c.v);
      }
      return { wet, lat: c.lat };
    };
    assert.equal(run(-z.side*3.4, t0).wet, 0); assert(run(z.side*5, t0).wet > 20); assert(run(z.side*5, t0).lat*z.side < 1); assert.equal(run(z.side*5, t0, true).wet, 0);
    const Q = createRace(L, T, 0, rnd), c = Q.karts.at(-1), g = T.at(i-12, z.side*4); Q.karts = [c]; Q.t = t0+2.5; Object.assign(c, { x: g.x, z: g.z, h: g.h, idx: i-12, v: 33, lat: z.side*4 });
    for (let n = 0; n < 40; n++) step(Q, { ...idle, gas: 1 }, dt); assert(c.v < 28, `泡水沒變慢 ${c.v}`);
  }
}

// 練習場:只有自己、照步驟開就能全部學會、跑再多圈也不會完賽
{
  const L = LEVELS.find(l => l.practice), T = buildTrack(L.ctrl, L.half), Q = createRace(L, T, 0, rnd), c = Q.karts[0], got = []; assert(Q.karts.length === 1 && c.player);
  for (const p of L.pads) for (const b of L.boxes) assert(Math.abs(p-b) > 15);
  while (Q.t < 150) {
    const id = LESSONS[Q.lesson]?.id, lat = id === 'box' ? 1.8 : id === 'steer' ? 6*Math.sin(Q.t*2) : 0, g = T.at(c.idx+10, lat), steer = Math.max(-1, Math.min(1, wrap(Math.atan2(g.x-c.x, g.z-c.z)-c.h)*3));
    step(Q, { gas: 1, brake: 0, steer, drift: id === 'drift' && (c.drift ? c.charge < 1 : Math.abs(steer) > .3), item: id === 'item' }, dt);
    for (const e of Q.events) { if (e[0] === 'lesson') got.push(Q.t.toFixed(0)); assert(e[0] !== 'finish'); }
  }
  console.log('練習場', T.len.toFixed(0)+'m 各步驟完成於', got.join(), '秒'); assert.equal(got.length, LESSONS.length); assert(c.dist > N*LAPS && c.finish === null);
}
// 傾斜轉向:三種拿法(直拿、兩種橫拿),平放或立起來,右邊壓低都是右轉(負);水平不轉
{
  const near = (a, b) => assert(Math.abs(a-b) < 1e-6, `${a} ≠ ${b}`);
  for (const [b, g, a] of [[0, 0, 0], [60, 0, 0], [0, -40, 90], [0, 40, 270], [0, -89, 90], [1, 1, 0]]) near(tiltSteer(b, g, a), 0);
  near(tiltSteer(0, 22, 0), -1); near(tiltSteer(0, -22, 0), 1); near(tiltSteer(22, -0, 90), -1); near(tiltSteer(-22, 0, 90), 1); near(tiltSteer(-22, 0, 270), -1); near(tiltSteer(22, 0, -90), 1);
  near(tiltSteer(22, -60, 90), -1); near(tiltSteer(12.25, 0, 90), -.5); assert(tiltSteer(80, 0, 90) === -1);
}

// 反方向:每關每一處,順向、橫向和正著倒車都不提醒,掉頭才提醒
for (const L of LEVELS) {
  const T = buildTrack(L.ctrl, L.half), Q = { track: T };
  for (let i = 0; i < N; i++) for (const [d, want] of [[0, false], [1.5, false], [-1.5, false], [2.2, true], [Math.PI, true], [Math.PI*3, true]]) assert.equal(wrongWay(Q, { idx: i, h: T.at(i).h+d, v: -9 }), want);
}

// 盃賽:四關各一次、積分 10/7/5/3、同分比冠軍數、再同比最後一站
{
  assert.deepEqual([...CUP].sort(), LEVELS.filter(l => !l.practice).map(l => l.id).sort());
  const cup = races => { const t = newCup(); for (const r of races) scoreCup(t, r.map((rank, racer) => ({ racer, rank }))); return t; };
  const a = cup([[1,2,3,4],[1,2,3,4],[2,1,3,4],[1,2,4,3]]);
  assert.deepEqual(a.map(r => r.pts), [37, 31, 18, 14]); assert.deepEqual(cupOrder(a).map(r => r.racer), [0, 1, 2, 3]);
  const b = cup([[1,2,3,4],[4,2,1,3],[3,2,1,4],[2,1,4,3]]);                    // 0:25 1:31 2:28 3:16
  assert.deepEqual(cupOrder(b).map(r => r.racer), [1, 2, 0, 3]);
  const tie = cup([[1,2,3,4],[2,1,3,4]]); assert.equal(tie[0].pts, tie[1].pts); assert.equal(cupOrder(tie)[0].racer, 1);
  const wins = [{ racer: 0, pts: 20, ranks: [2,2,3,4] }, { racer: 1, pts: 20, ranks: [1,3,4,4] }]; assert.equal(cupOrder(wins)[0].racer, 1);
}

console.log('OK', LEVELS.length, '關');
