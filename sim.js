// 純遊戲邏輯,不碰 DOM / three.js,可用 node 直接測試。
export const HALF = 8, WALL = 13, LAPS = 3, N = 600;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const wrap = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };

export function buildTrack(CTRL, half = HALF) {
  const cr = (a, b, c, d, t) => .5 * (2*b + (c-a)*t + (2*a-5*b+4*c-d)*t*t + (3*b-a-3*c+d)*t*t*t);
  let raw = [];
  const n = CTRL.length;
  for (let i = 0; i < n; i++) for (let k = 0; k < 100; k++)
    raw.push([0,1,2].map(j => cr(CTRL[(i+n-1)%n][j], CTRL[i][j], CTRL[(i+1)%n][j], CTRL[(i+2)%n][j], k/100)));
  for (let r = 0; r < 3; r++)                          // 移動平均,磨掉過急的彎
    raw = raw.map((_, i) => [0,1,2].map(j => { let t = 0; for (let k = -20; k <= 20; k++) t += raw[(i+k+raw.length) % raw.length][j]; return t/41; }));
  // 等弧長重新取樣
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i-1], b = raw[i % raw.length];
    cum.push(cum[i-1] + Math.hypot(b[0]-a[0], b[1]-a[1]));
  }
  const len = cum[raw.length], pts = [];
  for (let i = 0, j = 0; i < N; i++) {
    const s = i * len / N;
    while (cum[j+1] <= s) j++;
    const a = raw[j], b = raw[(j+1) % raw.length], t = (s-cum[j]) / (cum[j+1]-cum[j]);
    pts.push({ x: a[0]+(b[0]-a[0])*t, z: a[1]+(b[1]-a[1])*t, y: a[2]+(b[2]-a[2])*t });
  }
  pts.forEach((p, i) => {
    const a = pts[(i+N-1)%N], b = pts[(i+1)%N], L = Math.hypot(b.x-a.x, b.z-a.z);
    p.tx = (b.x-a.x)/L; p.tz = (b.z-a.z)/L; p.h = Math.atan2(p.tx, p.tz);
  });
  // 左側為正:left = up × forward = (tz, -tx)
  const at = (i, lat = 0) => { const p = pts[((i % N) + N) % N]; return { x: p.x + p.tz*lat, z: p.z - p.tx*lat, y: p.y, h: p.h }; };
  return { pts, len, step: len / N, at, half, wall: half + WALL - HALF };
}
// 霧區濃度 0–1,頭尾 12 格漸變;畫面與 AI 共用
export const fogAt = (level, i) => Math.max(0, ...level.fog.map(([a, b]) => clamp(Math.min(i-a, b-i)/12 + 1, 0, 1)));

// 側風:回傳橫向推力 -1…1(正 = 往左)。陣風約 6 秒一輪,吹 3 秒多、停 2 秒多
export const windZone = (level, i) => { for (const z of level.wind ?? []) { const e = clamp(Math.min(i-z.from, z.to-i)/8, 0, 1); if (e) return e*z.dir; } return 0; };
export const gust = t => clamp(Math.sin(t*TAU/6)*1.7 + .35, 0, 1);
export const windAt = (level, i, t) => windZone(level, i) * gust(t);
const WIND = 4.6;                                      // 陣風最強時的橫移速度 m/s

// 海浪:每區 7.5 秒一輪 = 平靜 3.6 → 警示 2 → 沖上路面 1.9。reach 0–1 是淹進來的程度,浪頭最遠剛過路中央,另一側永遠是乾的
export const WAVE = { cycle: 7.5, calm: 3.6, warn: 2 };
export function waveAt(level, i, t) {
  for (const z of level.waves ?? []) {
    const e = clamp(Math.min(i-z.from, z.to-i)/8, 0, 1); if (!e) continue;
    const u = t + z.phase, p = ((u % WAVE.cycle) + WAVE.cycle) % WAVE.cycle, w = p - WAVE.calm - WAVE.warn;
    return { z, side: z.side, n: Math.floor(u/WAVE.cycle), warn: p >= WAVE.calm, reach: w > 0 ? e*Math.sin(Math.PI*w/(WAVE.cycle-WAVE.calm-WAVE.warn)) : 0 };
  }
  return null;
}
export const waveFront = (track, w) => track.wall - w.reach*(track.wall+.5);   // 浪頭位置(往海側為正)

// 在上次索引附近找最近點 → 不會誤跳到隔壁路段,也無法抄捷徑
function locate(track, o, span = 12) {
  const P = track.pts;
  let best = 1e9, bi = o.idx;
  for (let k = -span; k <= span; k++) {
    const i = (o.idx + k + N) % N, d = (P[i].x-o.x)**2 + (P[i].z-o.z)**2;
    if (d < best) { best = d; bi = i; }
  }
  let d = bi - o.idx;
  if (d < -N/2) d += N; else if (d > N/2) d -= N;
  o.idx = bi;
  const p = P[bi], dx = o.x-p.x, dz = o.z-p.z;
  o.lat = dx*p.tz - dz*p.tx;
  const f = clamp((dx*p.tx + dz*p.tz) / track.step, -1, 1), q = P[(bi + (f < 0 ? N-1 : 1)) % N];
  o.y = p.y + (q.y-p.y)*Math.abs(f);
  return d;
}

// 特長:mass 撞車時的份量、chargeRate 甩尾集氣倍率、towRate 尾流蓄力倍率、tough 打滑時間倍率;沒寫的都是 1
export const RACERS = [
  { id: 'bear',     name: '黑熊・蒸籠號',   tag: '極速', top: 35.5, acc: 14, turn: 1.45, mass: 1.8, skill: '重量級：撞車時把對手頂開' },
  { id: 'cat',      name: '石虎・珍奶號',   tag: '均衡', top: 34.7, acc: 17, turn: 1.6, chargeRate: 1.3, skill: '靈巧：甩尾集氣比較快' },
  { id: 'magpie',   name: '藍鵲・鳳梨酥號', tag: '加速', top: 34.3, acc: 22, turn: 1.6, towRate: 2.4, skill: '乘風：尾流蓄力比較快' },
  { id: 'pangolin', name: '穿山甲・芒果冰號', tag: '過彎', top: 34, acc: 17, turn: 1.8, tough: .65, skill: '硬殼：打滑很快就恢復' },
];
export const ITEMS = ['chili', 'pearl', 'puddle', 'lid'];

export function createRace(level, track, playerRacer = 0, rnd = Math.random) {
  const { at } = track;
  const order = [...RACERS.keys()].filter(i => i !== playerRacer);
  const lineup = level.practice ? [playerRacer] : [...order, playerRacer];              // 玩家從最後一格出發;練習場只有自己
  const karts = lineup.map((r, i) => {
    const back = -4 - i*3, lat = i % 2 ? -3 : 3, g = at(back, lat);
    return { ...RACERS[r], id: i, racer: r, player: i === lineup.length-1, x: g.x, z: g.z, y: g.y, h: g.h, v: 0,
      idx: (back+N) % N, lat, dist: back, drift: 0, charge: 0, boost: 0, spin: 0, shield: 0, item: null, itemT: 0,
      lane: 0, laneT: 0, steer: 0, finish: null, rank: i+1, tow: 0, start: null, held: false };
  });
  const boxes = level.boxes.flatMap(i => [-5.4,-1.8,1.8,5.4].map(l => ({ ...at(i, l), idx: i, lat: l, t: 0 })));
  return { level, track, t: -3.5, karts, boxes, shots: [], puddles: [], events: [], rnd, lesson: 0, turned: [0, 0] };
}
export const lapOf = k => clamp(Math.floor(k.dist / N) + 1, 1, LAPS);
export const driftTier = c => c > 1.9 ? 2 : c > .8 ? 1 : 0;

// 練習場的步驟,依序完成;done(R, 玩家, 這一步有沒有發生某事件)。提示文字在 game.js 的 TIPS
export const LESSONS = [
  { id: 'steer', done: R => R.turned.every(t => t > .5) },                             // 左右各轉滿半秒
  { id: 'drift', done: (R, k, did) => did('turbo') },
  { id: 'box', done: (R, k) => !!k.item },
  { id: 'item', done: (R, k, did) => did('use') },
  { id: 'pad', done: (R, k, did) => did('pad') },
];
function learn(R, dt) {
  const k = R.karts[0], now = LESSONS[R.lesson]; if (!now) return;
  if (Math.abs(k.steer) > .3 && k.v > 8) R.turned[k.steer > 0 ? 0 : 1] += dt;
  if (now.done(R, k, e => R.events.some(q => q[0] === e))) R.events.push(['lesson', k, ++R.lesson]);
}
// 傾斜轉向:beta / gamma 是 deviceorientation 的角度,angle 是畫面旋轉角。用重力算畫面右緣比左緣低多少,
// 所以平放側傾、直立當方向盤轉都行。回傳 -1…1,正 = 往左(和 input.steer 相同)
export const TILT = { dead: 2.5, full: 22 };           // 度;full 越小越靈敏
export function tiltSteer(beta, gamma, angle) {
  const d = Math.PI/180, b = beta*d, g = gamma*d, a = angle*d;
  const lean = Math.asin(clamp(-Math.cos(b)*Math.sin(g)*Math.cos(a) - Math.sin(b)*Math.sin(a), -1, 1))/d;
  return Math.sign(lean) * clamp((Math.abs(lean)-TILT.dead)/(TILT.full-TILT.dead), 0, 1);
}

// 起跑:倒數時按一下甩尾鍵。最後 START.best 秒內最好,數到 1 之後都算成功,更早按會熄火;只看第一下
export const START = { good: 1, best: .45 };
const startGrade = t => t > -START.best ? 2 : t > -START.good ? 1 : -1;
function launch(R, k) {
  if (!k.start) return;
  if (k.start > 0) k.boost = k.start === 2 ? .7 : .35; else k.stall = .7;
  R.events.push([k.start > 0 ? 'rocket' : 'stall', k, k.start]);
}
// 尾流:緊跟在別台車正後方約 1 秒就衝出去;離開車尾蓄力會慢慢退掉
export const TOW = { near: 2.5, far: 15, wide: 1.8, need: 1.1, boost: .6 };
function towing(R, k) {
  if (k.v < 20 || k.boost || k.spin || k.drift) return false;
  const s = Math.sin(k.h), c = Math.cos(k.h);
  return R.karts.some(o => { const dx = o.x-k.x, dz = o.z-k.z, f = dx*s+dz*c; return o !== k && f > TOW.near && f < TOW.far && Math.abs(dx*c-dz*s) < TOW.wide && o.v > 15 && Math.abs(o.y-k.y) < 3; });
}

export const spinTime = k => 1.1*(k.tough ?? 1);      // 打滑秒數;畫面用同一個值算轉角,頭尾才會對準
function hit(R, k) {
  if (k.spin > 0) return;
  if (k.shield > 0) { k.shield = 0; R.events.push(['block', k]); return; }
  k.spin = spinTime(k); k.boost = 0; k.drift = 0; k.charge = 0;
  R.events.push(['hit', k]);
}
// 碰撞只發事件給畫面和音效用,不影響規則;貼著磨的時候 0.4 秒內不重複
function knock(R, kind, k, force, other) {
  const key = kind+(other?.id ?? ''), at = k.knock ??= {};
  if (force > 3 && R.t-(at[key] ?? -9) > .4) R.events.push([kind, k, force, other]);
  if (force > 3 || kind === 'bump') at[key] = R.t;
}
function useItem(R, k) {
  const it = k.item; k.item = null;
  if (it === 'chili') k.boost = Math.max(k.boost, 1.7);
  if (it === 'lid') k.shield = 8;
  if (it === 'pearl') R.shots.push({ x: k.x+Math.sin(k.h)*3, z: k.z+Math.cos(k.h)*3, y: k.y, idx: k.idx, lat: k.lat, h: k.h, owner: k, life: 7 });
  if (it === 'puddle') R.puddles.push({ x: k.x-Math.sin(k.h)*3.2, z: k.z-Math.cos(k.h)*3.2, y: k.y, life: 30 });
  R.events.push(['use', k, it]);
}
function pickItem(R, k) {                              // 落後者較容易拿到加速,領先者偏防守
  const w = k.rank === 1 ? [1, 1, 4, 3] : k.rank === R.karts.length ? [5, 3, 1, 1] : [2, 3, 2, 2];
  let r = R.rnd() * w.reduce((a, b) => a+b);
  return ITEMS[w.findIndex(x => (r -= x) < 0)] ?? 'chili';
}
// 電腦車手的目標路線:手上沒道具就對準前方的道具箱(各挑離自己最近的一個),再來是加速板
function target(R, k) {
  if (!k.item) {
    let best = null, d = 1e9;
    for (const b of R.boxes) { const f = (b.idx-k.idx+N) % N; if (b.t || f < 2 || f > 26) continue; const q = f + Math.abs(b.lat-k.lat)*2.5; if (q < d) { d = q; best = b.lat; } }
    if (best !== null) return best;
  }
  return R.level.pads.some(p => { const f = (p-k.idx+N) % N; return f > 1 && f < 22; }) ? clamp(k.lane, -2.5, 2.5) : null;
}
function aiInput(R, k, dt) {
  if ((k.laneT -= dt) < 0) { k.laneT = 1.5 + R.rnd()*2.5; k.lane = (R.rnd()*2-1) * 5; }
  let lane = k.lane;
  const goal = target(R, k); if (goal !== null) lane = goal;
  if (R.level.waves) for (const f of [0, 14, 28]) {    // 看到警示就靠乾的那側;每人每四輪會恍神一次
    const w = waveAt(R.level, (k.idx+f) % N, R.t); if (w?.warn && (k.id + w.n) % 4) { lane = -w.side*3.6; break; }
  }
  const tgt = R.track.at(k.idx + Math.round(5 + k.v*.22), lane);
  let a = wrap(Math.atan2(tgt.x-k.x, tgt.z-k.z) - k.h);
  for (const p of R.puddles) {                         // 閃避前方地上的芒果醬
    const dx = p.x-k.x, dz = p.z-k.z, f = dx*Math.sin(k.h)+dz*Math.cos(k.h), l = dx*Math.cos(k.h)-dz*Math.sin(k.h);
    if (f > 0 && f < 18 && Math.abs(l) < 2) a += l > 0 ? -.25 : .25;
  }
  const me = R.karts.find(o => o.player);
  k.rubber = me ? clamp(1 + (me.dist - k.dist) * .0012, .92, 1.05) : 1; // 橡皮筋:差距越大修正越多
  return { gas: 1, brake: 0, steer: clamp(a*3, -1, 1), drift: false, item: k.item && k.itemT > 1.5 + (k.id % 3) };
}

export function step(R, input, dt) {
  const { track, level } = R, P = track.pts, HALF = track.half, WALL = track.wall;
  R.events.length = 0;
  const before = R.t; R.t += dt;
  if (R.t < 0) {
    for (const k of R.karts) {
      if (k.player) { if (input.drift && !k.held && k.start === null && R.t > -3) k.start = startGrade(R.t); k.held = input.drift; }
      else k.start ??= [0, 0, 0, 1, 1, 2][Math.floor(R.rnd()*6)];                     // 電腦車手:一半普通起跑,不會熄火
    }
    return;
  }
  if (before < 0) { R.events.push(['go']); for (const k of R.karts) launch(R, k); }
  for (const k of R.karts) {
    const auto = !k.player || k.finish !== null;       // 玩家完賽後由 AI 接手滑行
    const c = auto ? aiInput(R, k, dt) : input;
    for (const f of ['boost', 'spin', 'shield', 'stall']) k[f] = Math.max(0, (k[f] ?? 0)-dt);
    k.itemT += dt;
    k.tow = clamp(k.tow + dt*(towing(R, k) ? k.towRate ?? 1 : -1.5), 0, TOW.need);
    if (k.tow === TOW.need) { k.tow = 0; k.boost = TOW.boost; R.events.push(['slip', k]); }
    if (c.item && k.item && !k.spin) useItem(R, k);

    const off = Math.abs(k.lat) > HALF + .6;
    let top = k.top * (auto ? .94 * (k.rubber ?? 1) * (1 - .04*fogAt(level, k.idx)) : 1);
    if (off && !k.boost) top *= .5;
    if (k.boost) top *= 1.32;
    if (k.spin) k.v -= k.v * 2.4 * dt;
    else if (k.boost) k.v += (top-k.v) * 5 * dt;
    else if (k.v > top) k.v -= Math.min(k.v-top, 26*dt);
    else if (c.brake) k.v = Math.max(-9, k.v - (k.v > 0 ? 42 : 14)*dt);
    else if (c.gas) k.v = Math.min(top, k.v + k.acc * (1.15 - .85*Math.max(0, k.v)/top) * (k.stall > 0 ? .25 : 1) * dt);
    else k.v -= clamp(k.v, -12*dt, 12*dt);

    // 甩尾:按住+轉向進入,方向鎖定;放開時依集氣給加速
    k.steer += (c.steer - k.steer) * Math.min(1, 10*dt);
    if (c.drift && !k.drift && Math.abs(c.steer) > .3 && k.v > 16 && !k.spin && !off) { k.drift = Math.sign(c.steer); k.charge = 0; }
    if (k.drift && (!c.drift || k.v < 12 || k.spin || off)) {
      const tier = driftTier(k.charge);
      if (!c.drift && tier && !k.spin && !off && k.v >= 12) { k.boost = Math.max(k.boost, tier === 2 ? 1.3 : .65); R.events.push(['turbo', k]); }
      k.drift = 0; k.charge = 0;
    }
    if (!k.spin) {
      let w = k.steer * k.turn * clamp(Math.abs(k.v)/12, 0, 1) * Math.sign(k.v || 1);
      if (k.drift) { w = k.drift * k.turn * (.8 + .55*k.steer*k.drift); k.charge += dt * (k.chargeRate ?? 1) * (.75 + .5*Math.max(0, k.steer*k.drift)); }
      k.h = wrap(k.h + w*dt);
    }
    k.x += Math.sin(k.h)*k.v*dt; k.z += Math.cos(k.h)*k.v*dt;
    if (level.wind) {                                  // 車速越快受風越明顯;停著不會被吹走
      const w = windAt(level, k.idx, R.t) * WIND * clamp(Math.abs(k.v)/20, 0, 1) * dt, g = P[k.idx];
      k.x += g.tz*w; k.z -= g.tx*w;
    }
    if (level.waves) {                                 // 泡到浪:減速並被推往乾的那側;鍋蓋可擋
      const w = waveAt(level, k.idx, R.t), g = P[k.idx], wet = !!w && w.reach > .1 && k.lat*w.side > waveFront(track, w) && !k.shield;
      if (wet) { if (k.v > 15) k.v -= (k.v-15) * 2.6 * dt; const q = -w.side*6*dt; k.x += g.tz*q; k.z -= g.tx*q; if (!k.wet) R.events.push(['wet', k]); }
      k.wet = wet;
    }
    k.dist += locate(track, k);
    if (Math.abs(k.lat) > WALL) {                      // 護欄:推回並把車頭導向賽道方向
      const g = P[k.idx], push = Math.abs(k.lat)-WALL, s = Math.sign(k.lat);
      knock(R, 'wall', k, Math.abs(k.v*Math.sin(wrap(k.h-g.h))));
      k.x -= g.tz*push*s; k.z += g.tx*push*s; k.lat = WALL*s;
      const e = wrap(g.h - k.h);
      if (Math.abs(e) < Math.PI/2) k.h = wrap(k.h + e*5*dt);
      k.v *= 1 - 1.6*dt;
    }
    if (Math.abs(k.lat) < 4) for (const p of level.pads) {
      const dp = Math.abs(k.idx - p);
      if (Math.min(dp, N - dp) <= 2 && k.boost < .8) { k.boost = 1; R.events.push(['pad', k]); }
    }
    for (const b of R.boxes) if (!b.t && (b.x-k.x)**2+(b.z-k.z)**2 < 4.4) {
      b.t = 4; R.events.push(['box', k]);
      if (!k.item) { k.item = pickItem(R, k); k.itemT = 0; }
    }
    if (k.finish === null && !level.practice && k.dist >= N*LAPS) { k.finish = R.t; R.events.push(['finish', k]); }
  }
  // 車與車互推
  for (const a of R.karts) for (const b of R.karts) if (a.id < b.id) {
    const dx = b.x-a.x, dz = b.z-a.z, d = Math.hypot(dx, dz) || .01;
    if (d < 2 && Math.abs(a.y-b.y) < 3) {
      knock(R, 'bump', a, Math.hypot(Math.sin(a.h)*a.v-Math.sin(b.h)*b.v, Math.cos(a.h)*a.v-Math.cos(b.h)*b.v), b);
      const p = (2-d)/d, A = a.mass ?? 1, B = b.mass ?? 1, pa = p*B/(A+B), pb = p*A/(A+B); a.x -= dx*pa; a.z -= dz*pa; b.x += dx*pb; b.z += dz*pb;   // 重的那台退得少
      if ((a.shield > 0) !== (b.shield > 0) && a.v+b.v > 30) {
        const victim = a.shield > 0 ? b : a;
        if (victim.spin <= 0) { hit(R, victim); a.shield = b.shield = 0; }
      }
    }
  }
  for (const b of R.boxes) b.t = Math.max(0, b.t-dt);
  // 珍珠:沿賽道滾動,接近前車時追蹤
  for (const s of R.shots) {
    s.life -= dt;
    let prey = null, bestD = 30 * 30;
    for (const k of R.karts) {
      if (k === s.owner || ((k.idx - s.idx + N) % N) >= 40) continue;
      const d = (k.x - s.x) ** 2 + (k.z - s.z) ** 2;
      if (d < bestD) { bestD = d; prey = k; }
    }
    const g = prey ?? track.at(s.idx+6, clamp(s.lat, -6, 6));
    s.h = wrap(s.h + clamp(wrap(Math.atan2(g.x-s.x, g.z-s.z)-s.h), -4*dt, 4*dt));
    s.x += Math.sin(s.h)*56*dt; s.z += Math.cos(s.h)*56*dt;
    locate(track, s);
    if (Math.abs(s.lat) > WALL) s.life = 0;
    for (const k of R.karts) if (k !== s.owner && s.life > 0 && (k.x-s.x)**2+(k.z-s.z)**2 < 3.6) { hit(R, k); s.life = 0; }
  }
  for (const p of R.puddles) {
    p.life -= dt;
    for (const k of R.karts) if (p.life > 0 && (k.x-p.x)**2+(k.z-p.z)**2 < 3.2) { hit(R, k); p.life = 0; }
  }
  R.shots = R.shots.filter(s => s.life > 0); R.puddles = R.puddles.filter(s => s.life > 0);
  [...R.karts].sort((a, b) => (a.finish ?? 1e9) - (b.finish ?? 1e9) || b.dist-a.dist).forEach((k, i) => k.rank = i+1);
  if (level.practice) learn(R, dt);
}

// 車頭朝著賽道反方向(只看車頭,正著倒車不算)
export const wrongWay = (R, k) => Math.cos(k.h - R.track.pts[k.idx].h) < -.3;

// 追著 k 來的珍珠彈有多近(公尺);和 step 裡的追蹤規則一致:只算前方最近的那台
export function threat(R, k) {
  let near = Infinity;
  for (const s of R.shots) {
    if (s.owner === k) continue;
    const far = o => o === s.owner || (o.idx-s.idx+N) % N >= 40 ? Infinity : Math.hypot(o.x-s.x, o.z-s.z), d = far(k);
    if (d < 30 && d < near && R.karts.every(o => o === k || far(o) >= d)) near = d;
  }
  return near;
}

// ---------- 盃賽積分 ----------
export const POINTS = [10, 7, 5, 3];
export const newCup = () => RACERS.map((_, racer) => ({ racer, pts: 0, ranks: [] }));
export const scoreCup = (table, karts) => { for (const k of karts) { const r = table[k.racer]; r.pts += POINTS[k.rank-1]; r.ranks.push(k.rank); } };
// 同分先比冠軍數,再比亞軍數……全同則最後一站名次較前者勝
export const cupOrder = table => [...table].sort((a, b) => {
  const n = (r, q) => r.ranks.filter(x => x === q).length;
  return b.pts-a.pts || n(b, 1)-n(a, 1) || n(b, 2)-n(a, 2) || n(b, 3)-n(a, 3) || a.ranks.at(-1)-b.ranks.at(-1);
});
