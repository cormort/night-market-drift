// 音效全部即時合成,不用音檔。ac 可以是 OfflineAudioContext,方便錄下來量音量
const NOTE = n => 440*2**((n-69)/12);                  // MIDI 音高
export function makeSfx(ac, out = ac.destination) {
  const bus = ac.createGain(), wet = ac.createGain(), room = ac.createConvolver(), lim = ac.createDynamicsCompressor();
  const buf = (sec, f, ch = 1) => { const b = ac.createBuffer(ch, sec*ac.sampleRate, ac.sampleRate); for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = f(i/d.length); } return b; };
  const hiss = buf(1.5, () => Math.random()*2-1); room.buffer = buf(.9, x => (Math.random()*2-1)*(1-x)**4, 2);   // 短短的街道回音
  lim.threshold.value = -14; lim.ratio.value = 6; lim.attack.value = .002; lim.release.value = .12;
  bus.gain.value = 1.35; wet.gain.value = .22; bus.connect(lim); bus.connect(wet).connect(room).connect(lim); lim.connect(out);

  let loud = 1;                                        // 這次播放的音量倍率(別台車的聲音隨距離變小)
  const env = (at, t, vol, a) => { const g = ac.createGain(), n = ac.currentTime+at; g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(vol*loud, n+a); g.gain.exponentialRampToValueAtTime(vol*loud*.003, n+t); g.connect(bus); return [g, n]; };
  const slide = (p, n, t, from, to) => { p.setValueAtTime(from, n); if (to) p.exponentialRampToValueAtTime(to, n+t); };
  function tone(f, { to, at = 0, t = .2, vol = .2, type = 'sine', a = .004, vib = 0 } = {}) {
    const [g, n] = env(at, t, vol, a), o = ac.createOscillator(); o.type = type; slide(o.frequency, n, t, f, to); o.connect(g); o.start(n); o.stop(n+t);
    if (vib) { const l = ac.createOscillator(), d = ac.createGain(); l.frequency.value = 13; d.gain.value = vib; l.connect(d).connect(o.frequency); l.start(n); l.stop(n+t); }
  }
  function air(f, { to, at = 0, t = .3, vol = .2, q = 1, type = 'bandpass', a = .01 } = {}) {
    const [g, n] = env(at, t, vol, a), s = ac.createBufferSource(), b = ac.createBiquadFilter(); s.buffer = hiss; s.loop = true; b.type = type; b.Q.value = q; slide(b.frequency, n, t, f, to); s.connect(b).connect(g); s.start(n, Math.random()); s.stop(n+t);
  }
  const wood = (m, at = 0, vol = .3) => { const f = NOTE(m); tone(f, { at, t: .32, vol, a: .002 }); tone(f*3.93, { at, t: .07, vol: vol*.35, a: .001 }); };              // 木琴
  const bell = (m, at = 0, vol = .15, t = .7) => { const f = NOTE(m); tone(f, { at, t, vol }); tone(f*2, { at, t: t*.6, vol: vol*.3 }); tone(f*3.01, { at, t: t*.3, vol: vol*.2 }); };   // 鐵琴
  const clang = (f, vol, t) => { for (const [r, v, d] of [[1, 1, 1], [1.51, .7, .8], [2.27, .6, .6], [3.36, .4, .4], [5.13, .25, .22]]) tone(f*r, { t: t*d, vol: vol*v, a: .001 }); air(5200, { t: .05, vol: vol*1.2, a: .001 }); };   // 鍋蓋
  const whoosh = (vol, t) => { air(350, { to: 3400, t, vol, q: .9, a: t*.25 }); tone(70, { to: 190, t: t*.8, vol: vol*.7, type: 'triangle', a: .03 }); };
  const S = {
    ui() { wood(84, 0, .14); },
    count() { wood(67, 0, .34); wood(55, 0, .2); },
    go() { [67, 72, 76, 79].forEach((m, i) => wood(m, i*.03, .24)); bell(84, .1, .14, .9); air(7000, { t: .5, vol: .07, type: 'highpass' }); },
    box() { [79, 81, 84, 86, 91].forEach((m, i) => bell(m, i*.05, .13, .4)); air(6500, { t: .25, vol: .04, type: 'highpass' }); },
    chili() { whoosh(.34, .75); tone(95, { to: 230, t: .6, vol: .12, type: 'sawtooth', a: .04 }); for (let i = 0; i < 7; i++) air(2600+Math.random()*3000, { at: .1+i*.07+Math.random()*.04, t: .04, vol: .16, q: 3, a: .002 }); },   // 點火加劈啪聲
    pearl() { tone(230, { to: 880, t: .13, vol: .36 }); tone(150, { to: 60, t: .14, vol: .3 }); air(1300, { to: 500, t: .16, vol: .14, at: .03 }); },
    puddle() { tone(420, { to: 120, t: .2, vol: .3 }); tone(190, { to: 420, at: .13, t: .12, vol: .22 }); air(900, { to: 260, t: .28, vol: .3, q: 2.5 }); },
    lid() { clang(620, .13, 1); [76, 83].forEach((m, i) => bell(m, .06+i*.07, .09, .7)); },
    pad() { whoosh(.28, .5); wood(76, 0, .2); wood(83, .07, .2); },
    turbo(big) { whoosh(big ? .36 : .26, big ? .75 : .5); (big ? [76, 81, 86, 88] : [76, 81]).forEach((m, i) => bell(m, i*.055, .12, .45)); },
    charge(tier) { bell(tier === 2 ? 88 : 81, 0, .13, .3); bell(tier === 2 ? 93 : 86, .05, .11, .35); },
    hit() { tone(760, { to: 130, t: .7, vol: .2, type: 'triangle', vib: 34 }); air(1900, { to: 700, t: .45, vol: .16, q: 5 }); [88, 91, 86].forEach((m, i) => bell(m, .28+i*.13, .07, .3)); },
    splat() { air(1500, { to: 280, t: .24, vol: .42, q: 1.2, a: .002 }); tone(210, { to: 70, t: .16, vol: .3 }); },
    block() { clang(880, .17, .8); tone(170, { to: 80, t: .15, vol: .26 }); },
    wall() { air(420, { to: 130, t: .22, vol: .5, q: .8, a: .002 }); tone(120, { to: 48, t: .2, vol: .4 }); air(3200, { to: 1500, t: .2, vol: .1, q: 3 }); },
    bump() { tone(190, { to: 85, t: .13, vol: .4, type: 'triangle' }); air(800, { to: 300, t: .1, vol: .3, a: .002 }); wood(62, .01, .12); },
    stall() { for (const [at, f] of [[0, 120], [.13, 95], [.27, 70]]) { tone(f, { to: f*.6, at, t: .1, vol: .34, type: 'sawtooth' }); air(500, { to: 200, at, t: .1, vol: .25 }); } },
    warn() { tone(1175, { t: .09, vol: .14, type: 'triangle' }); tone(1568, { at: .07, t: .1, vol: .14, type: 'triangle' }); },
    wet() { air(500, { to: 1700, t: .7, vol: .36, q: .6, a: .05 }); for (let i = 0; i < 5; i++) { const f = 350+Math.random()*500; tone(f, { to: f*1.9, at: .15+i*.08, t: .08, vol: .13 }); } },
    lap() { [72, 76, 79].forEach((m, i) => wood(m, i*.09, .28)); bell(84, .27, .14, .6); },
    last() { [72, 76, 79, 76, 79, 84].forEach((m, i) => wood(m, i*.08, .28)); bell(88, .5, .16, .9); bell(91, .5, .11, .9); },
    finish() { [[67, 0], [72, .12], [76, .24], [79, .36], [84, .54]].forEach(([m, at]) => { wood(m, at, .28); bell(m, at, .1, .6); }); [72, 76, 79].forEach(m => bell(m, .54, .11, 1.4)); air(6500, { at: .54, t: .9, vol: .06, type: 'highpass' }); },
  };
  // 各音效的音量倍率,以離線錄音量過:比配樂略突出、彼此一致
  const TRIM = { wall: 1.4, bump: 1.7, warn: 1.9, ui: 1.2, charge: 1.3, count: 1.4, go: .8, pearl: 2, puddle: 1.5, splat: 2.2, hit: 1.8, wet: 2, block: 1.2, lap: .8, last: .75, finish: .6 };
  // 引擎:兩顆微微走音的鋸齒波加低音,經低通濾掉刺耳的高頻;輪胎聲:窄頻噪音
  const eng = ac.createGain(), low = ac.createBiquadFilter(), osc = [['sawtooth', 1, .5], ['sawtooth', 1.012, .5], ['triangle', .5, .9]].map(([type, r, v]) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; g.gain.value = v; o.connect(g).connect(low); o.start(); return [o, r]; });
  low.Q.value = .5; eng.gain.value = 0; low.connect(eng).connect(lim);
  const tyre = ac.createGain(), src = ac.createBufferSource(), band = ac.createBiquadFilter(); src.buffer = hiss; src.loop = true; band.type = 'bandpass'; band.Q.value = 2.2; tyre.gain.value = 0; src.connect(band).connect(tyre).connect(lim); src.start();
  // 環境音:風、雨、海浪,三條循環噪音,長度錯開才聽不出重複
  const bed = (sec, type, f, Q) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = buf(sec, () => Math.random()*2-1); s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = Q; g.gain.value = 0; s.connect(b).connect(g).connect(lim); s.start(); return { f: b.frequency, g: g.gain }; };
  const wind = bed(3.7, 'bandpass', 380, 1.1), rain = bed(2.9, 'highpass', 2600, .3), sea = bed(4.3, 'lowpass', 600, .4);
  return {
    ambience(w, r, s) {                                // 各 0–1;風越強音調越高,海浪慢慢起伏
      const n = ac.currentTime, sway = .8+.2*Math.sin(n*.9)*Math.sin(n*.37+1);
      wind.g.setTargetAtTime(.4*w*sway, n, .25); wind.f.setTargetAtTime(300+420*w*sway, n, .3); rain.g.setTargetAtTime(.038*r, n, .4);
      sea.g.setTargetAtTime(.34*s*(.6+.4*Math.sin(n*.75)), n, .2);
    },
    play(name, vol = 1, arg) { loud = vol*(TRIM[name] ?? 1); if (vol > .03) S[name](arg); },
    drive(v, boost, drift) {                           // 每格更新;三段變速,升檔時音高會掉一下
      const n = ac.currentTime, s = Math.min(1.3, Math.abs(v)/35), gear = s < .32 ? 0 : s < .66 ? 1 : 2, f = 52 + 58*(s - gear*.17) + (boost ? 14 : 0);
      for (const [o, r] of osc) o.frequency.setTargetAtTime(f*r, n, .06);
      low.frequency.setTargetAtTime(240+420*s+(boost ? 500 : 0), n, .08); eng.gain.setTargetAtTime(.032+.014*s, n, .1);
      tyre.gain.setTargetAtTime(drift ? .1 : 0, n, drift ? .05 : .09); band.frequency.setTargetAtTime(950+350*s, n, .1);
    },
    stop() { for (const g of [eng.gain, tyre.gain, wind.g, rain.g, sea.g]) g.setTargetAtTime(0, ac.currentTime, .08); },
    names: Object.keys(S),
  };
}
