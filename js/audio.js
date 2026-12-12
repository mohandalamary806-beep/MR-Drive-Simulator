// Engine = real recording (assets/audio/engine_bank.*) played through a WebAudio "loop bank",
// everything else (idle, wind, road, tyres, horn, crashes, radio) is synthesised.
// If the recording cannot be loaded the original fully-synthesised engine is used instead.
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

// Output level of the recorded loops (they are RMS-normalised to 0.1 in the bank).
const REC_ON = 3.0;   // loaded (throttle) loops
const REC_OFF = 1.3;  // coasting / engine-braking loops
// The recording has sharp pops/burbles (crest factor ~5), so the loaded loops go through a tanh soft-clipper:
// bus gain is scaled by SHAPE_IN and the WaveShaper curve is tanh(u / SHAPE_IN), i.e. tanh(x) overall.
const SHAPE_IN = 0.5;

// Equal-power crossfade weights between loops sorted by ridge frequency R (log-spaced).
export function loopWeights(loops, R) {
  const n = loops.length, w = new Array(n).fill(0);
  if (!n) return w;
  if (R <= loops[0].R) { w[0] = 1; return w; }
  if (R >= loops[n - 1].R) { w[n - 1] = 1; return w; }
  let i = 0; while (i < n - 2 && R >= loops[i + 1].R) i++;
  const f = Math.log(R / loops[i].R) / Math.log(loops[i + 1].R / loops[i].R);
  w[i] = Math.cos(f * Math.PI / 2); w[i + 1] = Math.sin(f * Math.PI / 2);
  return w;
}

// Pure function: engine rpm + throttle -> playback rate / gain of every loop.
// `R` is the pitch of the recording's dominant engine order that this rpm corresponds to
// (rpm = R * rpmPerHz / pitch); each loop is resampled by R / loop.R so the pitch follows the revs.
export function mixEngine(bank, rpm, load, pitch = 1) {
  const R = (rpm * pitch) / bank.rpmPerHz;
  const hi = smooth01((R - 175) / 85);                    // ~3000 rpm -> ~4400 rpm: coast loops hand over to the filtered load loops
  const wOn = loopWeights(bank.on, R), wOff = loopWeights(bank.off, R);
  const gOn = Math.max(load, 0.22 * hi), gOff = (1 - load) * (1 - hi);
  return {
    R,
    on: bank.on.map((l, i) => ({ rate: clamp(R / l.R, 0.35, 2), gain: wOn[i] * gOn })),
    off: bank.off.map((l, i) => ({ rate: clamp(R / l.R, 0.35, 2), gain: wOff[i] * gOff })),
    lp: 1100 + 13000 * Math.pow(clamp(load, 0, 1), 0.6),   // off-throttle = duller
    blend: smooth01((rpm - 1300) / 1100),                  // 0 = synth only (idle) ... 1 = recording only
  };
}

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.vol = { master: 0.8, engine: 0.8, music: 0.35, sfx: 0.8 };
    this.interior = true;
    this.engineOn = false;
    this.musicOn = true;
    this.hornOn = false;
    this.bank = null;   // recorded engine loops (set by loadBank)
    this.loadS = 0;     // smoothed throttle for the recorded engine
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.cabin = c.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 3000;
    this.cabin.connect(this.master); this.master.connect(c.destination);
    this.engineBus = c.createGain(); this.sfxBus = c.createGain(); this.musicBus = c.createGain();
    this.engineBus.connect(this.cabin); this.sfxBus.connect(this.cabin);
    this.musicBus.connect(this.master); // music is not muffled by the cabin
    this.noise = this.makeNoise(2);
    this.buildEngine(); this.buildAmbience();
    this.loadBank();
    this.applyVolumes();
    this.startMusic();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.05);
    this.engineBus.gain.setTargetAtTime(this.vol.engine, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.vol.sfx, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.musicOn ? this.vol.music : 0, t, 0.2);
  }
  setVolumes(v) { Object.assign(this.vol, v); this.applyVolumes(); }
  toggleMusic() { this.musicOn = !this.musicOn; this.applyVolumes(); return this.musicOn; }

  makeNoise(sec) {
    const c = this.ctx, len = c.sampleRate * sec, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  noiseSrc() { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.start(); return s; }

  buildEngine() {
    const c = this.ctx;
    const N = 24, re = new Float32Array(N), im = new Float32Array(N);
    for (let n = 1; n < N; n++) { im[n] = (1 / n) * (n % 2 ? 1 : 0.7); }
    const wave = c.createPeriodicWave(re, im);
    const mk = (type, wv) => { const o = c.createOscillator(); if (wv) o.setPeriodicWave(wv); else o.type = type; o.start(); return o; };
    this.eo = [mk('sawtooth', wave), mk('sawtooth', wave), mk('square'), mk('triangle')];
    this.eg = this.eo.map(() => c.createGain());
    this.eFilter = c.createBiquadFilter(); this.eFilter.type = 'lowpass'; this.eFilter.Q.value = 1.4;
    this.shaper = c.createWaveShaper();
    const k = 2.5, curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 512) - 1; curve[i] = Math.tanh(x * k); }
    this.shaper.curve = curve;
    this.eOut = c.createGain(); this.eOut.gain.value = 0;
    this.eo.forEach((o, i) => { o.connect(this.eg[i]); this.eg[i].connect(this.eFilter); });
    this.eFilter.connect(this.shaper); this.shaper.connect(this.eOut); this.eOut.connect(this.engineBus);
    // intake / exhaust air
    this.inSrc = this.noiseSrc(); this.inF = c.createBiquadFilter(); this.inF.type = 'bandpass'; this.inF.Q.value = 0.8;
    this.inG = c.createGain(); this.inG.gain.value = 0;
    this.inSrc.connect(this.inF); this.inF.connect(this.inG); this.inG.connect(this.engineBus);
    // turbo whistle + blow-off
    this.turbo = c.createOscillator(); this.turbo.type = 'sine'; this.turbo.start();
    this.turboG = c.createGain(); this.turboG.gain.value = 0; this.turbo.connect(this.turboG); this.turboG.connect(this.engineBus);
    this.boost = 0;
    this.lastThr = 0;
    // horn
    this.horn = [c.createOscillator(), c.createOscillator()];
    this.hornG = c.createGain(); this.hornG.gain.value = 0;
    this.horn.forEach((o, i) => { o.type = 'square'; o.frequency.value = i ? 415 : 349; o.connect(this.hornG); o.start(); });
    const hf = c.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 1800;
    this.hornG.connect(hf); hf.connect(this.sfxBus);
  }

  /** Loads assets/audio/engine_bank.{json,wav} and builds one looping source per loop (silent until update() drives it). */
  async loadBank() {
    const c = this.ctx;
    try {
      const base = new URL('../assets/audio/', import.meta.url).href;
      const man = await (await fetch(base + 'engine_bank.json')).json();
      const buf = await c.decodeAudioData(await (await fetch(base + 'engine_bank.wav')).arrayBuffer());
      this.sOnBus = c.createGain(); this.sOnBus.gain.value = 0;
      this.sOffBus = c.createGain(); this.sOffBus.gain.value = 0;
      this.sShaper = c.createWaveShaper();
      const cv = new Float32Array(2048); for (let i = 0; i < cv.length; i++) cv[i] = Math.tanh(((i / (cv.length - 1)) * 2 - 1) / SHAPE_IN);
      this.sShaper.curve = cv;
      this.sLP = c.createBiquadFilter(); this.sLP.type = 'lowpass'; this.sLP.Q.value = 0.6; this.sLP.frequency.value = 12000;
      this.sOnBus.connect(this.sShaper); this.sShaper.connect(this.sLP); this.sLP.connect(this.engineBus); this.sOffBus.connect(this.engineBus);
      const on = [], off = [];
      for (const l of man.loops) {
        const src = c.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = l.loopStart; src.loopEnd = l.loopEnd;
        const g = c.createGain(); g.gain.value = 0;
        src.connect(g); g.connect(l.kind === 'on' ? this.sOnBus : this.sOffBus);
        src.start(0, l.loopStart + Math.random() * (l.loopEnd - l.loopStart));
        (l.kind === 'on' ? on : off).push({ R: l.R, src, g });
      }
      on.sort((a, b) => a.R - b.R); off.sort((a, b) => a.R - b.R);
      this.bank = { rpmPerHz: man.rpmPerHz, on, off };
    } catch (e) { console.warn('Engine recording unavailable, using synthesised engine:', e); this.bank = null; }
  }

  buildAmbience() {
    const c = this.ctx;
    this.windSrc = this.noiseSrc(); this.windF = c.createBiquadFilter(); this.windF.type = 'lowpass'; this.windF.frequency.value = 700;
    this.windG = c.createGain(); this.windG.gain.value = 0;
    this.windSrc.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.sfxBus);
    this.roadSrc = this.noiseSrc(); this.roadF = c.createBiquadFilter(); this.roadF.type = 'lowpass'; this.roadF.frequency.value = 260;
    this.roadG = c.createGain(); this.roadG.gain.value = 0;
    this.roadSrc.connect(this.roadF); this.roadF.connect(this.roadG); this.roadG.connect(this.sfxBus);
    this.tireSrc = this.noiseSrc(); this.tireF = c.createBiquadFilter(); this.tireF.type = 'bandpass'; this.tireF.Q.value = 5; this.tireF.frequency.value = 1500;
    this.tireG = c.createGain(); this.tireG.gain.value = 0;
    this.tireSrc.connect(this.tireF); this.tireF.connect(this.tireG); this.tireG.connect(this.sfxBus);
  }

  setInterior(b) { this.interior = b; if (this.ctx) this.cabin.frequency.setTargetAtTime(b ? 2600 : 9000, this.ctx.currentTime, 0.15); }
  startEngine() { this.engineOn = true; }
  stopEngine() {
    this.engineOn = false;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [this.eOut, this.inG, this.turboG, this.windG, this.roadG, this.tireG, this.sOnBus, this.sOffBus].forEach((n) => n && n.gain.setTargetAtTime(0, t, 0.1));
  }

  /** Called every frame while driving. */
  update(dt, st) {
    if (!this.ctx || !this.engineOn) return;
    const c = this.ctx, t = c.currentTime, sp = st.sound || { pitch: 1, rough: 1 };
    const rpm = st.rpm, thr = st.throttle;
    const f = (rpm / 60) * (st.cylinders / 2) * sp.pitch; // firing frequency
    const load = clamp(thr, 0, 1);
    const set = (p, v, tc = 0.03) => p.setTargetAtTime(v, t, tc);
    set(this.eo[0].frequency, f); set(this.eo[1].frequency, f * 1.006); set(this.eo[2].frequency, f * 2.01); set(this.eo[3].frequency, f * 0.5);
    const rough = sp.rough;
    set(this.eg[0].gain, 0.5); set(this.eg[1].gain, 0.35); set(this.eg[2].gain, 0.05 * rough * (0.4 + load)); set(this.eg[3].gain, 0.45);
    set(this.eFilter.frequency, 350 + rpm * 0.55 + load * 1400 + (this.interior ? 0 : 900));
    const lim = st.limiter ? (Math.sin(t * 90) > 0 ? 0.2 : 1) : 1;
    // recorded engine: pitch follows rpm, loops crossfade by rpm, throttle blends loaded <-> coasting
    let yw = 1; // weight of the synthesised engine (1 = only synth, e.g. at idle or if the recording is missing)
    if (this.bank && sp.rec !== 0) {
      this.loadS += (load - this.loadS) * clamp(dt * 14, 0, 1);
      const m = mixEngine(this.bank, rpm, this.loadS, sp.rec || 1);
      const sw = Math.sin(smooth01((rpm - 1300) / 1100) * Math.PI / 2); yw = Math.sqrt(Math.max(0, 1 - sw * sw));
      this.bank.on.forEach((l, i) => { set(l.src.playbackRate, m.on[i].rate, 0.025); set(l.g.gain, m.on[i].gain, 0.03); });
      this.bank.off.forEach((l, i) => { set(l.src.playbackRate, m.off[i].rate, 0.025); set(l.g.gain, m.off[i].gain, 0.03); });
      set(this.sOnBus.gain, REC_ON * SHAPE_IN * (0.75 + 0.25 * clamp(rpm / 7000, 0, 1)) * lim * sw, 0.02);
      set(this.sOffBus.gain, REC_OFF * lim * sw, 0.02);
      set(this.sLP.frequency, m.lp + (this.interior ? 0 : 3000), 0.05);
    }
    set(this.eOut.gain, (0.16 + 0.22 * load + 0.06 * (rpm / 7000)) * lim * yw, 0.02);
    set(this.inF.frequency, 500 + rpm * 0.4); set(this.inG.gain, (0.03 + load * 0.1 * (rpm / 6000)) * (0.3 + 0.7 * yw));
    // turbo
    this.boost += (load * clamp((rpm - 2200) / 3500, 0, 1) - this.boost) * clamp(dt * 3, 0, 1);
    set(this.turbo.frequency, 1800 + rpm * 1.1); set(this.turboG.gain, this.boost * 0.012);
    if (this.lastThr > 0.7 && thr < 0.2 && rpm > 3000 && this.boost > 0.4) this.blowOff();
    this.lastThr = thr;
    // wind / road / tyres
    const v = st.speed; // m/s
    set(this.windG.gain, clamp((v / 60) * (v / 60), 0, 1) * (this.interior ? 0.16 : 0.34));
    set(this.windF.frequency, 400 + v * 14);
    set(this.roadG.gain, clamp(v / 50, 0, 1) * 0.35); set(this.roadF.frequency, 160 + v * 4);
    const sq = clamp((st.slip - 0.55) * 1.6, 0, 1) * clamp(v / 6, 0, 1);
    set(this.tireG.gain, sq * 0.4, 0.05); set(this.tireF.frequency, 1100 + v * 6 + sq * 500);
    set(this.hornG.gain, this.hornOn ? 0.09 : 0, 0.01);
  }

  blowOff() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 2500;
    g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    const s = c.createBufferSource(); s.buffer = this.noise; s.connect(f); f.connect(g); g.connect(this.engineBus); s.start(t, Math.random()); s.stop(t + 0.5);
  }

  burst(freq, dur, vol, type = 'lowpass') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, g = c.createGain(), f = c.createBiquadFilter();
    f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const s = c.createBufferSource(); s.buffer = this.noise; s.connect(f); f.connect(g); g.connect(this.sfxBus); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  crash(power) { const p = clamp(power / 14, 0.1, 1); this.burst(900, 0.5, 0.9 * p); this.burst(180, 0.7, 1.0 * p); this.tone(70, 0.35, 0.6 * p, 'sine'); }
  shift() { this.burst(1400, 0.07, 0.12, 'bandpass'); }
  click() { this.tone(900, 0.05, 0.12, 'triangle'); }
  tone(freq, dur, vol, type = 'sine') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + dur + 0.02);
  }

  // ---------- relaxed generative radio ----------
  startMusic() {
    if (this.musicTimer) return;
    const c = this.ctx;
    this.reverb = c.createConvolver();
    const len = c.sampleRate * 2.8, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    this.reverb.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.5; this.reverb.connect(wet); wet.connect(this.musicBus);
    this.dry = c.createGain(); this.dry.gain.value = 0.9; this.dry.connect(this.musicBus); this.dry.connect(this.reverb);
    const chords = [[0, 4, 7, 11, 14], [-3, 0, 4, 7, 11], [-7, -3, 0, 4, 9], [-5, -1, 2, 5, 9]]; // Cmaj9, Am9-ish, Fmaj, G7-ish
    const scale = [0, 2, 4, 7, 9, 12, 14, 16];
    const base = 55 * Math.pow(2, 3 / 12); // C3 root
    const hz = (n) => base * Math.pow(2, n / 12);
    this.beat = 0;
    const tempo = 0.62; // seconds per beat
    let next = c.currentTime + 0.1;
    const play = (n, t0, dur, vol, type, lp) => {
      const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      o.type = type; o.frequency.value = hz(n); f.type = 'lowpass'; f.frequency.value = lp;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.4, dur * 0.3)); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(f); f.connect(g); g.connect(this.dry); o.start(t0); o.stop(t0 + dur + 0.05);
    };
    this.musicTimer = setInterval(() => {
      while (next < c.currentTime + 0.6) {
        const bar = Math.floor(this.beat / 4), beat = this.beat % 4, ch = chords[bar % 4];
        if (beat === 0) ch.forEach((n, i) => { play(n - 12, next, tempo * 4.2, 0.035, 'triangle', 900); if (i < 3) play(n, next + 0.02 * i, tempo * 4, 0.02, 'sine', 1400); });
        if (beat === 0 || beat === 2) { this.kick(next); }
        if (beat % 2 === 1) this.hat(next);
        if (Math.random() < 0.55) play(ch[Math.floor(Math.random() * ch.length)] + 12 + (Math.random() < 0.3 ? 12 : 0), next + (Math.random() < 0.5 ? 0 : tempo / 2), 1.1, 0.03, 'sine', 3200);
        if (this.beat % 8 === 0 && Math.random() < 0.6) play(scale[Math.floor(Math.random() * scale.length)] + 12, next, 1.6, 0.025, 'triangle', 2400);
        this.beat++; next += tempo;
      }
    }, 150);
  }
  kick(t0) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(110, t0); o.frequency.exponentialRampToValueAtTime(38, t0 + 0.18);
    g.gain.setValueAtTime(0.25, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
    o.connect(g); g.connect(this.musicBus); o.start(t0); o.stop(t0 + 0.3);
  }
  hat(t0) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = 'highpass'; f.frequency.value = 7000;
    g.gain.setValueAtTime(0.05, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.06);
    s.connect(f); f.connect(g); g.connect(this.musicBus); s.start(t0, Math.random()); s.stop(t0 + 0.08);
  }
}
