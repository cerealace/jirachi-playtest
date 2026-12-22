// All sound is synthesised: wind, a generative music box, footsteps and effects.
export class Sound {
  constructor() { this.ctx = null; this.muted = false; this.musicOn = true; this.vol = 1; this._pan = null; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : .7 * this.vol; this.master.connect(c.destination);
    // reverb from a generated impulse response
    const len = c.sampleRate * 2.6, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    this.verb = c.createConvolver(); this.verb.buffer = ir; this.verbGain = c.createGain(); this.verbGain.gain.value = .5;
    this.verb.connect(this.verbGain); this.verbGain.connect(this.master);
    this.fx = c.createGain(); this.fx.gain.value = .9; this.fx.connect(this.master); this.fx.connect(this.verb);
    this.musicBase = .42; this.music = c.createGain(); this.music.gain.value = this.musicBase; this.music.connect(this.master); this.music.connect(this.verb);
    // wind: looping filtered noise with slow gusts
    const nb = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), nd = nb.getChannelData(0);
    let last = 0; for (let i = 0; i < nd.length; i++) { last = last * .985 + (Math.random() * 2 - 1) * .015; nd[i] = last * 6; }
    const ns = c.createBufferSource(); ns.buffer = nb; ns.loop = true;
    this.windF = c.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 500; this.windF.Q.value = .6;
    this.windG = c.createGain(); this.windG.gain.value = .04; // ambience kept well under the music
    ns.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.master); ns.start();
    this.noiseBuf = (() => { const b = c.createBuffer(1, c.sampleRate * .5, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; })();
    this.nextNote = c.currentTime + .5; this.step = 0;
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : .7 * this.vol, this.ctx.currentTime, .05); }
  setVolume(v) { this.vol = Math.max(0, Math.min(1, v)); this.setMuted(this.muted); }
  setMusic(on) { this.musicOn = on; if (this.music) this.music.gain.setTargetAtTime(on ? this.musicBase * (1 - .75 * (this.chaseI || 0)) : 0, this.ctx.currentTime, .1); }
  // ---- chase score: a horror-style layer that swells as a hunter closes in. i = 0 (far / none) .. 1 (right behind you).
  // A low detuned drone and a high tremolo string rise in volume and pitch, and a heartbeat-like pulse speeds up from
  // 60 to 180 bpm; past halfway a ticking hi-hat joins on the off-beats, and near the end a dissonant stab every bar.
  // The normal music ducks down while it plays.
  chase(i, dt) {
    const c = this.ctx; if (!c) return;
    i = Math.max(0, Math.min(1, i));
    if (!this.chaseBus) {
      this.chaseBus = c.createGain(); this.chaseBus.gain.value = 0; this.chaseBus.connect(this.master);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.connect(this.chaseBus); this.chaseLP = lp;
      this.drones = [55, 55 * 1.006, 82.4].map((f, k) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = c.createGain(); g.gain.value = k === 2 ? .35 : .5; o.connect(g); g.connect(lp); o.start(); return o; });
      const hi = c.createOscillator(); hi.type = 'triangle'; hi.frequency.value = 880; const trem = c.createOscillator(); trem.frequency.value = 9; const tg = c.createGain(); tg.gain.value = .5;
      const hg = c.createGain(); hg.gain.value = 0; trem.connect(tg); tg.connect(hg.gain); hi.connect(hg); const hf = c.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 1400; hf.Q.value = 2; hg.connect(hf); hf.connect(this.chaseBus); hi.start(); trem.start();
      this.hiOsc = hi; this.hiG = hg; this.beatPh = 0; this.beatN = 0;
    }
    const t = c.currentTime, s = i * i;
    this.chaseI = i;
    this.chaseBus.gain.setTargetAtTime(this.muted ? 0 : s * .34, t, .25);
    this.chaseLP.frequency.setTargetAtTime(220 + s * 1400, t, .3);
    this.drones.forEach((o, k) => o.frequency.setTargetAtTime([55, 55.33, 82.4][k] * (1 + s * .12), t, .5));
    this.hiG.gain.setTargetAtTime(i > .35 ? (i - .35) * .12 : 0, t, .3); this.hiOsc.frequency.setTargetAtTime(880 + s * 380, t, .5);
    if (this.music && this.musicOn) this.music.gain.setTargetAtTime(this.musicBase * (1 - .75 * s), t, .4);
    if (i < .05) { this.beatPh = 0; return; }
    const bpm = 60 + 120 * Math.pow(i, 1.2);
    this.beatPh += dt * bpm / 60;
    while (this.beatPh >= 1) {
      this.beatPh -= 1; this.beatN++;
      const v = .15 + i * .3;
      this.tone(52, .2, { type: 'sine', vol: v, slide: .55 }); this.tone(48, .16, { type: 'sine', vol: v * .7, slide: .6, when: .14 }); // lub-dub
      if (i > .5) this.noise(.03, { vol: .05 + (i - .5) * .12, f: 7000, type: 'highpass', q: .7, when: 30 / bpm });   // tick on the off-beat
      if (i > .75 && this.beatN % 4 === 0) [233.1, 246.9, 349.2].forEach((f, k) => this.tone(f, .5, { type: 'sawtooth', vol: .025, when: k * .01 })); // dissonant stab
    }
  }
  // play sounds from a direction: pan -1 (left) .. 1 (right); behind = 0..1 muffles sounds coming from behind you
  at(pan, behind, fn) { this._pan = { pan: Math.max(-1, Math.min(1, pan)), behind: behind || 0 }; try { fn(); } finally { this._pan = null; } }
  out(dest) {
    if (dest || !this._pan || !this.ctx) return dest || this.fx;
    const c = this.ctx, p = c.createStereoPanner ? c.createStereoPanner() : null;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 18000 - this._pan.behind * 15000;
    if (p) { p.pan.value = this._pan.pan; lp.connect(p); p.connect(this.fx); } else lp.connect(this.fx);
    setTimeout(() => { try { lp.disconnect(); p && p.disconnect(); } catch (e) { } }, 3000);
    return lp;
  }
  tone(f, dur, { type = 'sine', vol = .2, when = 0, dest, attack = .01, slide = 0 } = {}) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + when;
    const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out(dest)); o.start(t); o.stop(t + dur + .05);
  }
  noise(dur, { vol = .3, f = 1200, q = 1, type = 'lowpass', when = 0 } = {}) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + when;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(this.out()); s.start(t); s.stop(t + dur + .02);
  }
  m(n) { return 440 * Math.pow(2, (n - 69) / 12); }
  // generative music box: pentatonic melody over a slow I–vi–IV–V progression in D
  tick(intensity = 0) {
    const c = this.ctx; if (!c || !this.musicOn) return;
    const chords = [[50, 54, 57], [47, 50, 54], [43, 47, 50], [45, 49, 52]];
    const scale = [62, 64, 66, 69, 71, 74, 76, 78, 81];
    while (this.nextNote < c.currentTime + .3) {
      const when = this.nextNote - c.currentTime, bar = Math.floor(this.step / 8) % 4, beat = this.step % 8;
      if (beat === 0) chords[bar].forEach((n, i) => { this.tone(this.m(n), 3.4, { type: 'sine', vol: .05, when: when + i * .02, dest: this.music, attack: .4 }); this.tone(this.m(n + 12) * 1.003, 3.2, { type: 'triangle', vol: .015, when, dest: this.music, attack: .6 }); });
      const p = beat % 2 === 0 ? .7 : .35 + intensity * .3;
      if (Math.random() < p) {
        const ch = chords[bar], pool = scale.filter(n => ch.some(cn => (n - cn) % 12 === 0) || Math.random() < .35);
        const n = pool[Math.floor(Math.random() * pool.length)];
        this.tone(this.m(n), 1.4, { type: 'sine', vol: .07, when, dest: this.music });
        this.tone(this.m(n + 12), .5, { type: 'sine', vol: .018, when, dest: this.music });
      }
      this.nextNote += .32; this.step++;
    }
  }
  wind(level) { if (this.windG) { this.windG.gain.setTargetAtTime(.025 + level * .07, this.ctx.currentTime, .3); this.windF.frequency.setTargetAtTime(380 + level * 700, this.ctx.currentTime, .3); } }
  step_(surface) { this.noise(.09, { vol: surface === 'snow' ? .12 : .08, f: surface === 'snow' ? 900 : 2400, q: .8, type: surface === 'snow' ? 'lowpass' : 'bandpass' }); }
  jump() { this.tone(330, .14, { type: 'triangle', vol: .08, slide: 1.6 }); }
  land() { this.noise(.16, { vol: .2, f: 700 }); }
  glide() { this.noise(.4, { vol: .05, f: 2000, type: 'bandpass', q: .5 }); }
  breakBlock(h) { this.noise(.18, { vol: .3, f: 600 + h * 500, q: 1.5, type: 'bandpass' }); this.tone(140 + h * 60, .1, { type: 'square', vol: .03, slide: .5 }); }
  place() { this.noise(.08, { vol: .22, f: 1600, type: 'bandpass' }); this.tone(220, .07, { type: 'triangle', vol: .06 }); }
  star(n) { const base = 74 + (n % 5) * 2; [0, 4, 7, 12, 16, 19].forEach((s, i) => this.tone(this.m(base + s), 1.2, { type: 'triangle', vol: .09, when: i * .06 })); this.tone(this.m(base + 24), 2, { type: 'sine', vol: .05, when: .36 }); }
  befriend() { [0, 7, 12, 16].forEach((s, i) => this.tone(this.m(79 + s), .3, { type: 'sine', vol: .08, when: i * .07, slide: 1.02 })); }
  chirp(k) { const f = k === 'frostfox' ? 900 : k === 'glowmoth' ? 2200 : 1300; this.tone(f, .12, { type: 'sine', vol: .05, slide: 1.4 }); this.tone(f * 1.3, .1, { type: 'sine', vol: .04, when: .1, slide: .8 }); }
  fail() { this.tone(300, .2, { type: 'triangle', vol: .06, slide: .6 }); }
  roar() { const c = this.ctx; if (!c) return; this.tone(70, 2.2, { type: 'sawtooth', vol: .12, slide: .6, attack: .3 }); this.tone(104, 2, { type: 'sawtooth', vol: .07, slide: .7, attack: .4 }); this.noise(2.2, { vol: .25, f: 380, q: .7 }); }
  finale() { [0, 4, 7, 11, 14, 19, 23, 26].forEach((s, i) => this.tone(this.m(62 + s), 3, { type: 'triangle', vol: .08, when: i * .12 })); }
  hunter(type) {
    if (type === 'yeti') { this.tone(90, 1.2, { type: 'sawtooth', vol: .1, slide: .7, attack: .1 }); this.noise(1, { vol: .2, f: 500 }); }
    else if (type === 'claus') { [0, .28, .56].forEach((w, i) => this.tone(130 - i * 8, .3, { type: 'square', vol: .06, when: w, slide: .9 })); }
    else if (type === 'krampus') { for (let i = 0; i < 6; i++) this.noise(.12, { vol: .18, f: 4200, type: 'bandpass', q: 6, when: i * .09 }); }
    else { this.tone(880, 1.6, { type: 'sine', vol: .06, slide: .5, attack: .3 }); this.tone(1320, 1.4, { type: 'sine', vol: .03, slide: .45, attack: .4 }); }
  }
  heart(d) { this.tone(55, .16, { type: 'sine', vol: (.12 + d * .15) * 1.6 }); this.tone(52, .14, { type: 'sine', vol: (.1 + d * .12) * 1.6, when: .17 }); }
  // hunter footsteps, louder the closer they are (v = 0..1)
  hunterStep(type, v) {
    if (!this.ctx || v <= .02) return; const k = 1.6 * v;
    if (type === 'yeti') { this.tone(48, .22, { type: 'sine', vol: .26 * k, slide: .6 }); this.noise(.16, { vol: .3 * k, f: 260, q: .8 }); }
    else if (type === 'claus') { this.noise(.12, { vol: .26 * k, f: 700, q: .9 }); this.tone(70, .12, { type: 'sine', vol: .14 * k, slide: .7 }); }
    else if (type === 'krampus') { this.noise(.06, { vol: .28 * k, f: 2600, type: 'bandpass', q: 3 }); this.tone(95, .08, { type: 'square', vol: .05 * k, slide: .6 }); }
    else { this.noise(.35, { vol: .12 * k, f: 3200, type: 'bandpass', q: 1.5 }); }
  }
  caught(type) { this.hunter(type); [0, -3, -6, -12].forEach((s, i) => this.tone(this.m(60 + s), .5, { type: 'triangle', vol: .09, when: .3 + i * .18 })); }
  ui() { this.tone(880, .06, { type: 'sine', vol: .05 }); }
  grappleFire() { this.noise(.22, { vol: .18, f: 2400, type: 'bandpass', q: 1.2 }); this.tone(900, .18, { type: 'triangle', vol: .05, slide: .4 }); }
  grappleHit() { this.tone(180, .12, { type: 'square', vol: .1, slide: .6 }); this.noise(.08, { vol: .2, f: 3200, type: 'highpass', q: .7 }); }
  grappleRelease() { this.noise(.45, { vol: .14, f: 900, type: 'bandpass', q: .8 }); this.tone(520, .25, { type: 'sine', vol: .05, slide: 1.6 }); }
  windup(type) { if (type === 'krampus') { for (let i = 0; i < 4; i++) this.noise(.1, { vol: .12, f: 3800, type: 'bandpass', q: 5, when: i * .12 }); } else this.tone(type === 'yeti' ? 80 : 140, .7, { type: 'sawtooth', vol: .07, slide: 1.4, attack: .3 }); }
  stomp() { this.tone(50, .8, { type: 'sine', vol: .35, slide: .5 }); this.noise(.7, { vol: .35, f: 300, q: .7 }); }
  lightCharge() { [0, 4, 7, 12].forEach((s, i) => this.tone(this.m(67 + s), .7 - i * .1, { type: 'sine', vol: .05, when: i * .12, slide: 1.5, attack: .15 })); this.noise(.75, { vol: .08, f: 2600, type: 'bandpass', q: 1.5 }); }
  lightBurst() { this.noise(1.2, { vol: .4, f: 5200, type: 'highpass', q: .5 }); this.tone(60, .9, { type: 'sine', vol: .25, slide: .5 }); [0, 4, 7, 11, 14].forEach((s, i) => this.tone(this.m(72 + s), 1.6, { type: 'triangle', vol: .07, when: .02 * i })); }
}
