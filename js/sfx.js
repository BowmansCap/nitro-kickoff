// Small synthesised sound effects (no audio files). Starts on the first tap, as browsers require.
export class Sfx {
  constructor() { this.ctx = null; this.muted = localStorage.getItem('rs_mute') === '1'; }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.6; this.master.connect(c.destination);
    const n = c.createBuffer(1, c.sampleRate, c.sampleRate), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = n;
    // engine: two detuned saws through a low-pass
    this.engGain = c.createGain(); this.engGain.gain.value = 0;
    this.engFilt = c.createBiquadFilter(); this.engFilt.type = 'lowpass'; this.engFilt.frequency.value = 400;
    this.eng = [c.createOscillator(), c.createOscillator()];
    this.eng.forEach((o, i) => { o.type = 'sawtooth'; o.frequency.value = 60; o.detune.value = i * 14; o.connect(this.engFilt); o.start(); });
    this.engFilt.connect(this.engGain); this.engGain.connect(this.master);
    // boost: looping filtered noise
    this.bGain = c.createGain(); this.bGain.gain.value = 0;
    const bs = c.createBufferSource(); bs.buffer = n; bs.loop = true;
    const bf = c.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = 900; bf.Q.value = 0.6;
    bs.connect(bf); bf.connect(this.bGain); this.bGain.connect(this.master); bs.start();
    // tyre skid: looping noise through a narrow high band
    this.kGain = c.createGain(); this.kGain.gain.value = 0;
    const ks = c.createBufferSource(); ks.buffer = n; ks.loop = true;
    const kf = c.createBiquadFilter(); kf.type = 'bandpass'; kf.frequency.value = 2300; kf.Q.value = 3;
    ks.connect(kf); kf.connect(this.kGain); this.kGain.connect(this.master); ks.start();
  }

  setMuted(m) {
    this.muted = m; localStorage.setItem('rs_mute', m ? '1' : '0');
    if (this.master) this.master.gain.value = m ? 0 : 0.6;
  }

  drive(speed, boosting, active, skid) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.kGain.gain.setTargetAtTime(active ? Math.min(0.16, (skid || 0) * 0.012) : 0, t, 0.04);
    const f = 55 + speed * 3.2;
    this.eng.forEach((o) => o.frequency.setTargetAtTime(f, t, 0.08));
    this.engFilt.frequency.setTargetAtTime(300 + speed * 22, t, 0.1);
    this.engGain.gain.setTargetAtTime(active ? 0.05 + Math.min(0.06, speed * 0.002) : 0, t, 0.1);
    this.bGain.gain.setTargetAtTime(active && boosting ? 0.22 : 0, t, 0.05);
  }

  tone(freq, dur, type, vol, slide) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(vol || 0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }

  burst(dur, vol, freq) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = freq || 1200;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.02);
  }

  hit(p) { const v = Math.min(0.6, 0.12 + p * 0.012); this.tone(150, 0.16, 'sine', v, 0.4); this.burst(0.08, v * 0.6, 2500); }
  bounce(p) { this.tone(95, 0.12, 'sine', Math.min(0.3, p * 0.012), 0.5); }
  jump() { this.tone(260, 0.12, 'triangle', 0.14, 1.8); }
  pad() { this.tone(660, 0.09, 'square', 0.07, 1.5); }
  beep(hi) { this.tone(hi ? 880 : 440, hi ? 0.35 : 0.14, 'square', 0.1); }
  goal(mine) {
    const notes = mine ? [392, 494, 587, 784] : [392, 330, 262, 196];
    notes.forEach((f, i) => setTimeout(() => this.tone(f, 0.5, 'sawtooth', 0.12), i * 110));
    this.burst(0.9, 0.35, 900);
  }
}
